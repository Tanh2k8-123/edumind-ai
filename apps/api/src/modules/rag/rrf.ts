import { RAG_DEFAULTS } from '@edumind/shared';

export interface CandidateChunk {
  chunkId: string;
  documentId: string;
  fileName: string;
  pageNumber: number | null;
  chunkIndex: number;
  heading: string | null;
  content: string;
  vectorSimilarity?: number;
  ftsRank?: number;
}

export interface FusedChunk extends CandidateChunk {
  rrfScore: number;
}

/**
 * Reciprocal Rank Fusion (RRF):
 *   score(d) = sum_{r in rankings} 1 / (k + rank_r(d))
 *
 * Rank-based fusion is insensitive to raw score scale differences between
 * pgvector cosine similarity (0..1) and Postgres ts_rank_cd (unbounded positive floats).
 */
export function fuseWithRrf(
  vectorRanked: CandidateChunk[],
  ftsRanked: CandidateChunk[],
  k: number = RAG_DEFAULTS.RRF_K,
  topK: number = RAG_DEFAULTS.FINAL_TOP_K,
): FusedChunk[] {
  const map = new Map<string, FusedChunk>();

  vectorRanked.forEach((item, idx) => {
    const rank = idx + 1;
    const score = 1 / (k + rank);
    const existing = map.get(item.chunkId);
    if (existing) {
      existing.rrfScore += score;
      existing.vectorSimilarity = item.vectorSimilarity;
    } else {
      map.set(item.chunkId, { ...item, rrfScore: score });
    }
  });

  ftsRanked.forEach((item, idx) => {
    const rank = idx + 1;
    const score = 1 / (k + rank);
    const existing = map.get(item.chunkId);
    if (existing) {
      existing.rrfScore += score;
      existing.ftsRank = item.ftsRank;
    } else {
      map.set(item.chunkId, { ...item, rrfScore: score });
    }
  });

  return Array.from(map.values())
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, topK);
}
