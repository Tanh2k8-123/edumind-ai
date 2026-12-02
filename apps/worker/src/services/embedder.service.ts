import { GoogleGenAI } from '@google/genai';
import { RAG_DEFAULTS, RiskExplanation, RiskExplanationSchema, RiskLevel } from '@edumind/shared';

export class WorkerAiClient {
  private readonly gemini: GoogleGenAI | null;
  private readonly chatModel: string;
  private readonly embedModel: string;

  constructor() {
    const mode = (process.env.LLM_PROVIDER ?? 'gemini').toLowerCase();
    const apiKey = process.env.GEMINI_API_KEY ?? '';
    this.chatModel = process.env.GEMINI_CHAT_MODEL ?? 'gemini-2.5-flash';
    this.embedModel = process.env.GEMINI_EMBED_MODEL ?? 'text-embedding-004';

    if (mode === 'gemini' && apiKey && !apiKey.startsWith('your-')) {
      this.gemini = new GoogleGenAI({ apiKey });
    } else {
      this.gemini = null;
    }
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    if (!this.gemini) {
      return texts.map((t) => computeDeterministicEmbedding(t));
    }

    const results: number[][] = [];
    const batchSize = 50;
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const res = await this.gemini.models.embedContent({
        model: this.embedModel,
        contents: slice,
        config: { outputDimensionality: RAG_DEFAULTS.EMBEDDING_DIMENSIONS },
      });
      for (const emb of res.embeddings ?? []) {
        results.push(emb.values ?? new Array(RAG_DEFAULTS.EMBEDDING_DIMENSIONS).fill(0));
      }
    }
    return results;
  }

  async generateRiskExplanation(params: {
    systemPrompt: string;
    userPrompt: string;
    riskLevel: RiskLevel;
  }): Promise<RiskExplanation> {
    if (!this.gemini) {
      return RiskExplanationSchema.parse({
        summary:
          params.riskLevel === RiskLevel.HIGH
            ? 'Sinh viên có nguy cơ cao không hoàn thành môn học do vắng học nhiều và điểm kiểm tra thấp.'
            : 'Sinh viên có dấu hiệu rủi ro trung bình, cần nhắc nhở cải thiện chuyên cần và nộp bài đúng hạn.',
        keyDrivers: [
          'Tỷ lệ tham gia buổi học thấp hơn ngưỡng 80%',
          'Điểm giữa kỳ hoặc số bài tập nộp trễ/thiếu vượt ngưỡng cảnh báo',
        ],
        suggestedActions: [
          'Trao đổi trực tiếp 1-1 với sinh viên để tháo gỡ khó khăn học tập',
          'Định hướng kế hoạch ôn tập trọng tâm trên hệ thống EduMind AI',
        ],
        urgency: params.riskLevel,
        confidenceNote: 'Tổng hợp tự động từ dữ liệu điểm danh và điểm số trong LMS.',
      });
    }

    let prompt = params.userPrompt;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await this.gemini.models.generateContent({
        model: this.chatModel,
        contents: prompt,
        config: {
          systemInstruction: params.systemPrompt,
          temperature: 0.2,
          maxOutputTokens: 768,
          responseMimeType: 'application/json',
        },
      });
      try {
        const cleaned = (res.text ?? '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '');
        return RiskExplanationSchema.parse(JSON.parse(cleaned));
      } catch (err) {
        prompt = `${params.userPrompt}\n\nPrevious JSON failed Zod validation: ${(err as Error).message}. Return valid JSON only.`;
      }
    }

    throw new Error('Failed to generate valid RiskExplanation JSON after retries');
  }
}

function computeDeterministicEmbedding(
  text: string,
  dims: number = RAG_DEFAULTS.EMBEDDING_DIMENSIONS,
): number[] {
  const vec = new Float64Array(dims);
  const normalized = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();

  for (const word of normalized.split(/\s+/).filter(Boolean)) {
    let hash = 2166136261;
    for (let i = 0; i < word.length; i++) {
      hash ^= word.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    vec[Math.abs(hash) % dims] += 1;
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}
