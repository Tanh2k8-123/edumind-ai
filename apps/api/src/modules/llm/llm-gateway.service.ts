import { Inject, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import crypto from 'node:crypto';
import { ZodSchema } from 'zod';
import { AiFeature, ErrorCode, estimateLlmCostUsd } from '@edumind/shared';
import { RedisService } from '../../infra/redis/redis.service';
import { TelemetryService } from '../telemetry/telemetry.service';
import {
  GenerateTextOptions,
  GenerateTextResult,
  LLM_PROVIDER,
  LlmProvider,
  StreamTokenChunk,
} from './llm-provider.interface';

export interface LlmCallContext {
  userId: string;
  courseId?: string;
  feature: AiFeature;
  promptKey?: string;
  promptVersion?: number;
  cacheTtlSeconds?: number;
}

@Injectable()
export class LlmGatewayService {
  private readonly logger = new Logger(LlmGatewayService.name);

  constructor(
    @Inject(LLM_PROVIDER) private readonly provider: LlmProvider,
    private readonly redis: RedisService,
    private readonly telemetry: TelemetryService,
  ) {}

  async generateText(
    options: GenerateTextOptions,
    ctx: LlmCallContext,
  ): Promise<GenerateTextResult & { cached: boolean }> {
    const start = Date.now();
    const cacheKey = ctx.cacheTtlSeconds ? this.buildCacheKey('gen', options) : null;

    if (cacheKey) {
      const cachedRaw = await this.redis.get(cacheKey);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as GenerateTextResult;
        await this.telemetry.recordAiCall({
          userId: ctx.userId,
          courseId: ctx.courseId,
          feature: ctx.feature,
          provider: this.provider.providerName,
          model: parsed.model,
          promptKey: ctx.promptKey,
          promptVersion: ctx.promptVersion,
          inputTokens: 0,
          outputTokens: 0,
          latencyMs: Date.now() - start,
          estimatedCostUsd: 0,
          cached: true,
          status: 'SUCCESS',
        });
        return { ...parsed, cached: true };
      }
    }

    try {
      const result = await this.provider.generateText(options);
      const latencyMs = Date.now() - start;
      const estimatedCostUsd = estimateLlmCostUsd(
        result.model,
        result.inputTokens,
        result.outputTokens,
      );

      if (cacheKey && ctx.cacheTtlSeconds) {
        await this.redis.set(cacheKey, JSON.stringify(result), ctx.cacheTtlSeconds);
      }

      await this.telemetry.recordAiCall({
        userId: ctx.userId,
        courseId: ctx.courseId,
        feature: ctx.feature,
        provider: this.provider.providerName,
        model: result.model,
        promptKey: ctx.promptKey,
        promptVersion: ctx.promptVersion,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        latencyMs,
        estimatedCostUsd,
        cached: false,
        status: 'SUCCESS',
        inputPreview: options.userPrompt,
        outputPreview: result.text,
      });

      return { ...result, cached: false };
    } catch (err) {
      await this.telemetry.recordAiCall({
        userId: ctx.userId,
        courseId: ctx.courseId,
        feature: ctx.feature,
        provider: this.provider.providerName,
        model: options.model ?? 'unknown',
        promptKey: ctx.promptKey,
        promptVersion: ctx.promptVersion,
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: Date.now() - start,
        estimatedCostUsd: 0,
        cached: false,
        status: 'ERROR',
        errorMessage: (err as Error).message,
      });
      throw err;
    }
  }

  /**
   * Structured JSON generation with Zod validation & self-repair retry loop.
   * If LLM returns malformed JSON or violates Zod schema, feeds the validation error back
   * up to `maxRetries` times.
   */
  async generateStructured<T>(
    options: GenerateTextOptions,
    schema: ZodSchema<T>,
    ctx: LlmCallContext,
    maxRetries = 2,
  ): Promise<{ data: T; model: string }> {
    let currentPrompt = options.userPrompt;
    let lastError = '';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const res = await this.generateText(
        {
          ...options,
          userPrompt: currentPrompt,
          jsonMode: true,
        },
        { ...ctx, cacheTtlSeconds: attempt === 0 ? ctx.cacheTtlSeconds : undefined },
      );

      try {
        const cleaned = res.text
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '');
        const rawJson = JSON.parse(cleaned);
        const validated = schema.parse(rawJson);
        return { data: validated, model: res.model };
      } catch (err) {
        lastError = (err as Error).message;
        this.logger.warn(
          `Structured output attempt ${attempt + 1}/${maxRetries + 1} failed: ${lastError}`,
        );
        currentPrompt = `${options.userPrompt}\n\n[PREVIOUS OUTPUT INVALID JSON/SCHEMA ERROR]: ${lastError}\nPlease return ONLY valid JSON conforming strictly to the required schema.`;
      }
    }

    throw new InternalServerErrorException({
      code: ErrorCode.LLM_SCHEMA_VALIDATION_FAILED,
      message: `LLM failed to produce valid structured output after ${maxRetries + 1} attempts: ${lastError}`,
    });
  }

  async *streamText(
    options: GenerateTextOptions,
    ctx: LlmCallContext,
  ): AsyncIterable<StreamTokenChunk> {
    const start = Date.now();
    let fullOutput = '';
    let inputTokens = 0;
    let outputTokens = 0;

    try {
      for await (const chunk of this.provider.streamText(options)) {
        if (chunk.delta) fullOutput += chunk.delta;
        if (chunk.inputTokens) inputTokens = chunk.inputTokens;
        if (chunk.outputTokens) outputTokens = chunk.outputTokens;
        yield chunk;
      }

      const model = options.model ?? 'gemini-2.5-flash';
      await this.telemetry.recordAiCall({
        userId: ctx.userId,
        courseId: ctx.courseId,
        feature: ctx.feature,
        provider: this.provider.providerName,
        model,
        promptKey: ctx.promptKey,
        promptVersion: ctx.promptVersion,
        inputTokens,
        outputTokens,
        latencyMs: Date.now() - start,
        estimatedCostUsd: estimateLlmCostUsd(model, inputTokens, outputTokens),
        cached: false,
        status: 'SUCCESS',
        inputPreview: options.userPrompt,
        outputPreview: fullOutput,
      });
    } catch (err) {
      await this.telemetry.recordAiCall({
        userId: ctx.userId,
        courseId: ctx.courseId,
        feature: ctx.feature,
        provider: this.provider.providerName,
        model: options.model ?? 'unknown',
        promptKey: ctx.promptKey,
        promptVersion: ctx.promptVersion,
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: Date.now() - start,
        estimatedCostUsd: 0,
        cached: false,
        status: 'ERROR',
        errorMessage: (err as Error).message,
      });
      throw err;
    }
  }

  async embedQuery(text: string, userId: string, courseId?: string): Promise<number[]> {
    const start = Date.now();
    const cacheKey = `emb:${this.provider.providerName}:${crypto
      .createHash('sha256')
      .update(text)
      .digest('hex')}`;

    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as number[];
    }

    const [vector] = await this.provider.embedBatch([text]);
    await this.redis.set(cacheKey, JSON.stringify(vector), 3600);

    await this.telemetry.recordAiCall({
      userId,
      courseId,
      feature: AiFeature.EMBEDDING,
      provider: this.provider.providerName,
      model: this.provider.providerName === 'gemini' ? 'text-embedding-004' : 'mock-llm',
      inputTokens: Math.ceil(text.length / 4),
      outputTokens: 0,
      latencyMs: Date.now() - start,
      estimatedCostUsd: estimateLlmCostUsd('text-embedding-004', Math.ceil(text.length / 4), 0),
      cached: false,
      status: 'SUCCESS',
    });

    return vector;
  }

  private buildCacheKey(prefix: string, options: GenerateTextOptions): string {
    const hash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          provider: this.provider.providerName,
          model: options.model,
          sys: options.systemPrompt,
          usr: options.userPrompt,
          temp: options.temperature,
          json: options.jsonMode,
        }),
      )
      .digest('hex');
    return `llm:${prefix}:${hash}`;
  }
}
