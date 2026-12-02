export const QUEUE_NAMES = {
  DOCUMENT_INGEST: 'document-ingest',
  RISK_SCAN: 'risk-scan',
} as const;

export const RAG_DEFAULTS = {
  EMBEDDING_DIMENSIONS: 768,
  RRF_K: 60,
  VECTOR_TOP_K: 20,
  FTS_TOP_K: 20,
  FINAL_TOP_K: 5,
  MIN_VECTOR_SIMILARITY: 0.35,
  MIN_RRF_SCORE: 0.008,
  MAX_INPUT_CHARS: 2000,
  CHUNK_TARGET_TOKENS: 450,
  CHUNK_OVERLAP_TOKENS: 75,
} as const;

export const PROMPT_KEYS = {
  RAG_TUTOR: 'rag_tutor',
  EARLY_WARNING_EXPLAINER: 'early_warning_explainer',
} as const;

// Estimated USD per 1M tokens (for internal LLMOps cost telemetry)
export const MODEL_PRICING_PER_1M_USD: Record<string, { input: number; output: number }> = {
  'gemini-2.5-flash': { input: 0.15, output: 0.6 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  'gemini-2.5-pro': { input: 1.25, output: 5.0 },
  'text-embedding-004': { input: 0.02, output: 0.0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'mock-llm': { input: 0.0, output: 0.0 },
};

export function estimateLlmCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const pricing = MODEL_PRICING_PER_1M_USD[model] ?? { input: 0.15, output: 0.6 };
  const cost = (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output;
  return Number(cost.toFixed(6));
}
