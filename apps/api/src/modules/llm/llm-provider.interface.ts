export interface GenerateTextOptions {
  systemPrompt: string;
  userPrompt: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  jsonMode?: boolean;
}

export interface GenerateTextResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface StreamTokenChunk {
  delta: string;
  done?: boolean;
  inputTokens?: number;
  outputTokens?: number;
}

export interface LlmProvider {
  readonly providerName: string;
  generateText(options: GenerateTextOptions): Promise<GenerateTextResult>;
  streamText(options: GenerateTextOptions): AsyncIterable<StreamTokenChunk>;
  embedBatch(texts: string[], model?: string): Promise<number[][]>;
}

export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
