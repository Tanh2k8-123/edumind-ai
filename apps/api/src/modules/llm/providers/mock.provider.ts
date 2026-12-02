import { RAG_DEFAULTS, RiskLevel } from '@edumind/shared';
import {
  GenerateTextOptions,
  GenerateTextResult,
  LlmProvider,
  StreamTokenChunk,
} from '../llm-provider.interface';

/**
 * Deterministic Mock LLM Provider for automated tests, CI, and offline local demos.
 * Uses hashed bag-of-trigrams normalized to unit L2 vectors (768 dims) so cosine similarity
 * meaningfully ranks lexically similar chunks during integration/eval testing without API cost.
 */
export class MockLlmProvider implements LlmProvider {
  readonly providerName = 'mock';

  async generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
    let text: string;

    if (options.jsonMode) {
      const isHigh = options.userPrompt.includes('HIGH');
      text = JSON.stringify({
        summary: isHigh
          ? 'Sinh viên đang có nguy cơ cao không đạt môn học do tỷ lệ vắng học lớn và điểm giữa kỳ dưới ngưỡng.'
          : 'Sinh viên có một số dấu hiệu cảnh báo sớm cần theo dõi thêm về tiến độ nộp bài.',
        keyDrivers: [
          'Tỷ lệ tham gia buổi học thấp hơn ngưỡng 80%',
          'Điểm giữa kỳ và bài tập gần đây có xu hướng giảm',
        ],
        suggestedActions: [
          'Liên hệ sinh viên trao đổi 1-1 trong tuần này để tìm nguyên nhân vắng học',
          'Gợi ý sinh viên ôn lại tài liệu trọng tâm bằng Trợ lý học tập EduMind và lập kế hoạch nộp bài bù',
        ],
        urgency: isHigh ? RiskLevel.HIGH : RiskLevel.MEDIUM,
        confidenceNote: 'Đánh giá dựa trực tiếp trên dữ liệu điểm danh và điểm số thực tế từ LMS.',
      });
    } else {
      // Extract first valid [doc:..., p....] marker from retrieved context if present
      const docMatch = options.userPrompt.match(/\[doc:([a-f0-9-]+),\s*p\.(\d+)\]/i);
      const citationTag = docMatch ? `[doc:${docMatch[1]}, p.${docMatch[2]}]` : '';
      text = citationTag
        ? `Dựa trên tài liệu môn học được cung cấp, nội dung liên quan đã được trình bày rõ trong bài giảng ${citationTag}. Bạn có thể xem chi tiết đoạn trích nguồn bên dưới.`
        : 'Tài liệu môn học hiện không chứa đủ thông tin để trả lời câu hỏi này.';
    }

    return {
      text,
      model: 'mock-llm',
      inputTokens: Math.ceil((options.systemPrompt.length + options.userPrompt.length) / 4),
      outputTokens: Math.ceil(text.length / 4),
    };
  }

  async *streamText(options: GenerateTextOptions): AsyncIterable<StreamTokenChunk> {
    const res = await this.generateText(options);
    const tokens = res.text.split(' ');
    for (let i = 0; i < tokens.length; i++) {
      yield { delta: (i === 0 ? '' : ' ') + tokens[i] };
    }
    yield {
      delta: '',
      done: true,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
    };
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    return texts.map((text) => computeDeterministicEmbedding(text));
  }
}

export function computeDeterministicEmbedding(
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

  const words = normalized.split(/\s+/).filter(Boolean);
  for (const word of words) {
    let hash = 2166136261;
    for (let i = 0; i < word.length; i++) {
      hash ^= word.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vec[idx] += 1;
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;

  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}
