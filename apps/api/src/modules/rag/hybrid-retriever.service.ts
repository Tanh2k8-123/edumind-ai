import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { RAG_DEFAULTS } from '@edumind/shared';
import { PG_POOL } from '../../infra/database/database.module';
import { CandidateChunk, FusedChunk, fuseWithRrf } from './rrf';

@Injectable()
export class HybridRetrieverService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /**
   * Executes RBAC pre-filtered Hybrid Search inside PostgreSQL:
   *  1. Dense Vector Search (pgvector cosine similarity using HNSW index)
   *  2. Lexical Full-Text Search (ts_rank_cd with immutable_unaccent + GIN index)
   *  3. Reciprocal Rank Fusion (RRF, k=60)
   *
   * SECURITY: Always pre-filters by `dc.course_id = $1` (already authorized by CourseAccessGuard).
   */
  async search(params: {
    courseId: string;
    queryText: string;
    queryEmbedding: number[];
    topK?: number;
  }): Promise<FusedChunk[]> {
    const topK = params.topK ?? RAG_DEFAULTS.FINAL_TOP_K;
    const vectorLiteral = `[${params.queryEmbedding.join(',')}]`;

    const [vectorRes, ftsRes] = await Promise.all([
      this.pool.query<{
        chunk_id: string;
        document_id: string;
        file_name: string;
        page_number: number | null;
        chunk_index: number;
        heading: string | null;
        content: string;
        similarity: number;
      }>(
        `
        SELECT
          dc.id AS chunk_id,
          dc.document_id,
          d.original_name AS file_name,
          dc.page_number,
          dc.chunk_index,
          dc.heading,
          dc.content,
          (1 - (dc.embedding <=> $2::vector))::float AS similarity
        FROM document_chunks dc
        INNER JOIN documents d ON d.id = dc.document_id
        WHERE dc.course_id = $1
          AND d.status = 'READY'
          AND dc.embedding IS NOT NULL
        ORDER BY dc.embedding <=> $2::vector ASC
        LIMIT $3
        `,
        [params.courseId, vectorLiteral, RAG_DEFAULTS.VECTOR_TOP_K],
      ),
      this.pool.query<{
        chunk_id: string;
        document_id: string;
        file_name: string;
        page_number: number | null;
        chunk_index: number;
        heading: string | null;
        content: string;
        fts_rank: number;
      }>(
        `
        SELECT
          dc.id AS chunk_id,
          dc.document_id,
          d.original_name AS file_name,
          dc.page_number,
          dc.chunk_index,
          dc.heading,
          dc.content,
          ts_rank_cd(
            dc.content_tsv,
            plainto_tsquery('simple', immutable_unaccent($2))
          )::float AS fts_rank
        FROM document_chunks dc
        INNER JOIN documents d ON d.id = dc.document_id
        WHERE dc.course_id = $1
          AND d.status = 'READY'
          AND dc.content_tsv @@ plainto_tsquery('simple', immutable_unaccent($2))
        ORDER BY fts_rank DESC
        LIMIT $3
        `,
        [params.courseId, params.queryText, RAG_DEFAULTS.FTS_TOP_K],
      ),
    ]);

    const vectorCandidates: CandidateChunk[] = vectorRes.rows.map((r) => ({
      chunkId: r.chunk_id,
      documentId: r.document_id,
      fileName: r.file_name,
      pageNumber: r.page_number,
      chunkIndex: r.chunk_index,
      heading: r.heading,
      content: r.content,
      vectorSimilarity: r.similarity,
    }));

    const ftsCandidates: CandidateChunk[] = ftsRes.rows.map((r) => ({
      chunkId: r.chunk_id,
      documentId: r.document_id,
      fileName: r.file_name,
      pageNumber: r.page_number,
      chunkIndex: r.chunk_index,
      heading: r.heading,
      content: r.content,
      ftsRank: r.fts_rank,
    }));

    return fuseWithRrf(vectorCandidates, ftsCandidates, RAG_DEFAULTS.RRF_K, topK);
  }
}
