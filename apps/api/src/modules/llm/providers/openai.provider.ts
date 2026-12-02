import { RAG_DEFAULTS } from '@edumind/shared';
import {
  GenerateTextOptions,
  GenerateTextResult,
  LlmProvider,
  StreamTokenChunk,
} from '../llm-provider.interface';

/**
 * OpenAI-compatible HTTP provider demonstrating clean LLM provider abstraction.
 * Switch via LLM_PROVIDER=openai and OPENAI_API_KEY without changing business logic.
 */
export class OpenAiProvider implements LlmProvider {
  readonly providerName = 'openai';

  constructor(
    private readonly apiKey: string,
    private readonly defaultChatModel = 'gpt-4o-mini',
    private readonly defaultEmbedModel = 'text-embedding-3-small',
  ) {}

  async generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
    const model = options.model ?? this.defaultChatModel;
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxOutputTokens ?? 1024,
        response_format: options.jsonMode ? { type: 'json_object' } : undefined,
        messages: [
          { role: 'system', content: options.systemPrompt },
          { role: 'user', content: options.userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI API error: ${res.status} ${await res.text()}`);
    }

    const data = (await res.json()) as {
      choices: Array<{ message: { content: string } }>;
      usage?: { prompt_tokens: number; completion_tokens: number };
    };

    return {
      text: data.choices[0]?.message?.content ?? '',
      model,
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
    };
  }

  async *streamText(options: GenerateTextOptions): AsyncIterable<StreamTokenChunk> {
    const result = await this.generateText(options);
    const words = result.text.split(' ');
    for (let i = 0; i < words.length; i++) {
      yield { delta: (i === 0 ? '' : ' ') + words[i] };
    }
    yield {
      delta: '',
      done: true,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    };
  }

  async embedBatch(texts: string[], model = this.defaultEmbedModel): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model,
        input: texts,
        dimensions: RAG_DEFAULTS.EMBEDDING_DIMENSIONS,
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI Embedding error: ${res.status} ${await res.text()}`);
    }
    const data = (await res.json()) as { data: Array<{ embedding: number[] }> };
    return data.data.map((d) => d.embedding);
  }
}
