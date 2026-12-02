import { Logger } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import { RAG_DEFAULTS } from '@edumind/shared';
import {
  GenerateTextOptions,
  GenerateTextResult,
  LlmProvider,
  StreamTokenChunk,
} from '../llm-provider.interface';

export class GeminiProvider implements LlmProvider {
  readonly providerName = 'gemini';
  private readonly logger = new Logger(GeminiProvider.name);
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string,
    private readonly defaultChatModel = 'gemini-2.5-flash',
    private readonly defaultEmbedModel = 'text-embedding-004',
  ) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
    const model = options.model ?? this.defaultChatModel;
    const response = await this.client.models.generateContent({
      model,
      contents: options.userPrompt,
      config: {
        systemInstruction: options.systemPrompt,
        temperature: options.temperature ?? 0.2,
        maxOutputTokens: options.maxOutputTokens ?? 1024,
        responseMimeType: options.jsonMode ? 'application/json' : 'text/plain',
      },
    });

    const text = response.text ?? '';
    const inputTokens = response.usageMetadata?.promptTokenCount ?? Math.ceil(options.userPrompt.length / 4);
    const outputTokens = response.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4);

    return { text, model, inputTokens, outputTokens };
  }

  async *streamText(options: GenerateTextOptions): AsyncIterable<StreamTokenChunk> {
    const model = options.model ?? this.defaultChatModel;
    const stream = await this.client.models.generateContentStream({
      model,
      contents: options.userPrompt,
      config: {
        systemInstruction: options.systemPrompt,
        temperature: options.temperature ?? 0.2,
        maxOutputTokens: options.maxOutputTokens ?? 1024,
      },
    });

    let inputTokens = 0;
    let outputTokens = 0;
    for await (const chunk of stream) {
      if (chunk.usageMetadata) {
        inputTokens = chunk.usageMetadata.promptTokenCount ?? inputTokens;
        outputTokens = chunk.usageMetadata.candidatesTokenCount ?? outputTokens;
      }
      if (chunk.text) {
        yield { delta: chunk.text };
      }
    }

    yield { delta: '', done: true, inputTokens, outputTokens };
  }

  async embedBatch(texts: string[], model = this.defaultEmbedModel): Promise<number[][]> {
    if (texts.length === 0) return [];
    const results: number[][] = [];
    // Batch in chunks of 50 to respect API request limits
    const batchSize = 50;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const response = await this.client.models.embedContent({
        model,
        contents: slice,
        config: { outputDimensionality: RAG_DEFAULTS.EMBEDDING_DIMENSIONS },
      });
      const embeddings = response.embeddings ?? [];
      for (const emb of embeddings) {
        results.push(emb.values ?? new Array(RAG_DEFAULTS.EMBEDDING_DIMENSIONS).fill(0));
      }
    }
    this.logger.debug(`Embedded ${results.length} texts with Gemini (${model})`);
    return results;
  }
}
