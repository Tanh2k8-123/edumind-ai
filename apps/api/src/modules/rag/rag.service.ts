import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import crypto from 'node:crypto';
import { Model } from 'mongoose';
import {
  AiFeature,
  Citation,
  PROMPT_KEYS,
  RAG_DEFAULTS,
  RagAnswer,
  Role,
} from '@edumind/shared';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';
import { InputGuardService } from '../guardrails/input-guard.service';
import { OutputGuardService } from '../guardrails/output-guard.service';
import { isolateRetrievedContext } from '../guardrails/prompt-isolator';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { PromptsService } from '../prompts/prompts.service';
import { ChatMessage, ChatMessageDocument } from '../telemetry/schemas/chat-message.schema';
import { TelemetryService } from '../telemetry/telemetry.service';
import { HybridRetrieverService } from './hybrid-retriever.service';
import { FusedChunk } from './rrf';

export interface RagStreamEvent {
  type: 'meta' | 'token' | 'citations' | 'done' | 'error';
  data: unknown;
}

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);

  constructor(
    private readonly inputGuard: InputGuardService,
    private readonly outputGuard: OutputGuardService,
    private readonly retriever: HybridRetrieverService,
    private readonly prompts: PromptsService,
    private readonly llm: LlmGatewayService,
    private readonly telemetry: TelemetryService,
    @InjectModel(ChatMessage.name) private readonly chatModel: Model<ChatMessageDocument>,
  ) {}

  async searchDocsOnly(params: {
    courseId: string;
    query: string;
    user: AuthenticatedUser;
    topK?: number;
  }): Promise<{ query: string; results: Citation[] }> {
    const guard = this.inputGuard.inspect(params.query);
    if (!guard.allowed) {
      throw new BadRequestException({ code: guard.blockCode, message: guard.blockReason });
    }

    const queryEmbedding = await this.llm.embedQuery(
      guard.sanitizedText,
      params.user.id,
      params.courseId,
    );
    const chunks = await this.retriever.search({
      courseId: params.courseId,
      queryText: guard.sanitizedText,
      queryEmbedding,
      topK: params.topK ?? RAG_DEFAULTS.FINAL_TOP_K,
    });

    return {
      query: guard.sanitizedText,
      results: chunks.map((c) => this.toCitation(c)),
    };
  }

  async answerQuestion(params: {
    courseId: string;
    question: string;
    sessionId?: string;
    user: AuthenticatedUser;
  }): Promise<RagAnswer> {
    const sessionId = params.sessionId ?? crypto.randomUUID();
    const prep = await this.prepareRagPipeline(params.courseId, params.question, params.user);

    if (prep.blocked) {
      await this.telemetry.recordAiCall({
        userId: params.user.id,
        courseId: params.courseId,
        feature: AiFeature.RAG_CHAT,
        provider: 'guardrail',
        model: 'input-guard',
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: 1,
        estimatedCostUsd: 0,
        cached: false,
        status: 'BLOCKED',
        guardrailFlags: prep.flags,
      });

      return {
        answer: prep.refusalMessage!,
        refused: true,
        refusalReason: prep.blockCode,
        citations: [],
        promptVersion: 0,
        sessionId,
        guardrailFlags: prep.flags,
      };
    }

    if (prep.insufficientContext) {
      await this.persistTurn(sessionId, params.courseId, params.user.id, prep.sanitizedQuestion, {
        answer: prep.refusalMessage!,
        citations: [],
        promptVersion: prep.promptVersion,
        flags: [...prep.flags, 'INSUFFICIENT_CONTEXT_REFUSAL'],
      });
      return {
        answer: prep.refusalMessage!,
        refused: true,
        refusalReason: 'INSUFFICIENT_CONTEXT',
        citations: [],
        promptVersion: prep.promptVersion,
        sessionId,
        guardrailFlags: [...prep.flags, 'INSUFFICIENT_CONTEXT_REFUSAL'],
      };
    }

    const llmRes = await this.llm.generateText(
      {
        systemPrompt: prep.systemPrompt,
        userPrompt: prep.userPrompt,
        model: prep.modelConfig.model,
        temperature: prep.modelConfig.temperature,
        maxOutputTokens: prep.modelConfig.maxOutputTokens,
      },
      {
        userId: params.user.id,
        courseId: params.courseId,
        feature: AiFeature.RAG_CHAT,
        promptKey: PROMPT_KEYS.RAG_TUTOR,
        promptVersion: prep.promptVersion,
        cacheTtlSeconds: 120,
      },
    );

    const outGuard = this.outputGuard.inspectAndSanitize({
      rawAnswer: llmRes.text,
      retrievedCitations: prep.citations,
      allowedStudentCode: params.user.studentCode,
      allowPii: params.user.role === Role.ADMIN,
    });

    const allFlags = Array.from(new Set([...prep.flags, ...outGuard.flags]));
    await this.persistTurn(sessionId, params.courseId, params.user.id, prep.sanitizedQuestion, {
      answer: outGuard.safeAnswer,
      citations: outGuard.verifiedCitations,
      promptVersion: prep.promptVersion,
      flags: allFlags,
    });

    return {
      answer: outGuard.safeAnswer,
      refused: false,
      citations: outGuard.verifiedCitations,
      promptVersion: prep.promptVersion,
      sessionId,
      guardrailFlags: allFlags,
    };
  }

  async *streamAnswer(params: {
    courseId: string;
    question: string;
    sessionId?: string;
    user: AuthenticatedUser;
  }): AsyncIterable<RagStreamEvent> {
    const sessionId = params.sessionId ?? crypto.randomUUID();
    const prep = await this.prepareRagPipeline(params.courseId, params.question, params.user);

    yield {
      type: 'meta',
      data: { sessionId, promptVersion: prep.promptVersion, refused: prep.blocked || prep.insufficientContext },
    };

    if (prep.blocked || prep.insufficientContext) {
      yield { type: 'token', data: { delta: prep.refusalMessage } };
      yield { type: 'citations', data: { citations: [], guardrailFlags: prep.flags } };
      yield { type: 'done', data: { sessionId } };
      return;
    }

    let rawAnswer = '';
    for await (const chunk of this.llm.streamText(
      {
        systemPrompt: prep.systemPrompt,
        userPrompt: prep.userPrompt,
        model: prep.modelConfig.model,
        temperature: prep.modelConfig.temperature,
        maxOutputTokens: prep.modelConfig.maxOutputTokens,
      },
      {
        userId: params.user.id,
        courseId: params.courseId,
        feature: AiFeature.RAG_CHAT,
        promptKey: PROMPT_KEYS.RAG_TUTOR,
        promptVersion: prep.promptVersion,
      },
    )) {
      if (chunk.delta) {
        rawAnswer += chunk.delta;
        yield { type: 'token', data: { delta: chunk.delta } };
      }
    }

    const outGuard = this.outputGuard.inspectAndSanitize({
      rawAnswer,
      retrievedCitations: prep.citations,
      allowedStudentCode: params.user.studentCode,
      allowPii: params.user.role === Role.ADMIN,
    });
    const allFlags = Array.from(new Set([...prep.flags, ...outGuard.flags]));

    await this.persistTurn(sessionId, params.courseId, params.user.id, prep.sanitizedQuestion, {
      answer: outGuard.safeAnswer,
      citations: outGuard.verifiedCitations,
      promptVersion: prep.promptVersion,
      flags: allFlags,
    });

    yield {
      type: 'citations',
      data: {
        citations: outGuard.verifiedCitations,
        safeAnswer: outGuard.safeAnswer,
        guardrailFlags: allFlags,
      },
    };
    yield { type: 'done', data: { sessionId } };
  }

  async getHistory(courseId: string, userId: string, sessionId?: string) {
    const filter: Record<string, string> = { courseId, userId };
    if (sessionId) filter.sessionId = sessionId;
    return this.chatModel.find(filter).sort({ createdAt: 1 }).limit(100).lean();
  }

  private async prepareRagPipeline(
    courseId: string,
    question: string,
    user: AuthenticatedUser,
  ) {
    // Layer 2: Input Guard
    const guard = this.inputGuard.inspect(question);
    if (!guard.allowed) {
      return {
        blocked: true,
        insufficientContext: false,
        blockCode: guard.blockCode,
        refusalMessage: guard.blockReason,
        sanitizedQuestion: guard.sanitizedText,
        flags: guard.flags,
        promptVersion: 0,
        systemPrompt: '',
        userPrompt: '',
        modelConfig: { model: 'gemini-2.5-flash', temperature: 0.15, maxOutputTokens: 1024 },
        citations: [] as Citation[],
      };
    }

    const activePrompt = await this.getActiveRagPromptWithFallback();
    const queryEmbedding = await this.llm.embedQuery(guard.sanitizedText, user.id, courseId);
    const chunks = await this.retriever.search({
      courseId,
      queryText: guard.sanitizedText,
      queryEmbedding,
    });

    // Refusal check: refuse cleanly when no sufficiently relevant chunks exist
    const topChunk = chunks[0];
    const hasRelevantContext =
      Boolean(topChunk) &&
      ((topChunk.vectorSimilarity ?? 0) >= RAG_DEFAULTS.MIN_VECTOR_SIMILARITY ||
        (topChunk.ftsRank ?? 0) > 0.01);

    if (!hasRelevantContext) {
      return {
        blocked: false,
        insufficientContext: true,
        refusalMessage:
          'Xin lỗi, kho tài liệu của môn học hiện không chứa đủ thông tin liên quan để trả lời chính xác câu hỏi này. Bạn hãy thử đặt câu hỏi cụ thể hơn theo nội dung bài giảng hoặc tải thêm tài liệu môn học.',
        sanitizedQuestion: guard.sanitizedText,
        flags: guard.flags,
        promptVersion: activePrompt.version,
        systemPrompt: '',
        userPrompt: '',
        modelConfig: activePrompt.modelConfig,
        citations: [] as Citation[],
      };
    }

    // Layer 3: Structural delimiter isolation against indirect prompt injection
    const isolated = isolateRetrievedContext(chunks);
    const systemPrompt = `${activePrompt.systemPrompt}\n\n${isolated.hardeningNote}`;
    const userPrompt = this.prompts.renderTemplate(activePrompt.userTemplate, {
      question: guard.sanitizedText,
      isolated_context: isolated.isolatedBlock,
    });

    return {
      blocked: false,
      insufficientContext: false,
      sanitizedQuestion: guard.sanitizedText,
      flags: guard.flags,
      promptVersion: activePrompt.version,
      systemPrompt,
      userPrompt,
      modelConfig: activePrompt.modelConfig,
      citations: chunks.map((c) => this.toCitation(c)),
    };
  }

  private async getActiveRagPromptWithFallback() {
    try {
      return await this.prompts.getActivePrompt(PROMPT_KEYS.RAG_TUTOR);
    } catch {
      return {
        id: 'fallback',
        key: PROMPT_KEYS.RAG_TUTOR,
        version: 1,
        systemPrompt:
          'You are EduMind teaching assistant. Answer ONLY from retrieved context with citations [doc:<id>, p.<page>]. Refuse if context is insufficient.',
        userTemplate: 'Question:\n{{question}}\n\nContext:\n{{isolated_context}}',
        modelConfig: { model: 'gemini-2.5-flash', temperature: 0.15, maxOutputTokens: 1024 },
      };
    }
  }

  private toCitation(chunk: FusedChunk): Citation {
    return {
      documentId: chunk.documentId,
      fileName: chunk.fileName,
      pageNumber: chunk.pageNumber,
      chunkIndex: chunk.chunkIndex,
      excerpt: chunk.content.slice(0, 450),
      score: Number(chunk.rrfScore.toFixed(5)),
    };
  }

  private async persistTurn(
    sessionId: string,
    courseId: string,
    userId: string,
    userQuestion: string,
    assistant: { answer: string; citations: Citation[]; promptVersion: number; flags: string[] },
  ) {
    try {
      await this.chatModel.insertMany([
        { sessionId, courseId, userId, role: 'user', content: userQuestion, citations: [] },
        {
          sessionId,
          courseId,
          userId,
          role: 'assistant',
          content: assistant.answer,
          citations: assistant.citations,
          promptVersion: assistant.promptVersion,
          guardrailFlags: assistant.flags,
        },
      ]);
    } catch (err) {
      this.logger.warn(`Chat history save failed: ${(err as Error).message}`);
    }
  }
}
