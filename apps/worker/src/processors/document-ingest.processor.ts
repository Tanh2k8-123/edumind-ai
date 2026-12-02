import { Job } from 'bullmq';
import { eq } from 'drizzle-orm';
import { Logger } from 'pino';
import { documentChunks, documents, EduMindDb } from '@edumind/db';
import { DocumentStatus, IngestJobPayload } from '@edumind/shared';
import { parseDocumentFile } from '../parsers/document-parser';
import { chunkPagesHeadingAware } from '../services/chunker.service';
import { WorkerAiClient } from '../services/embedder.service';

export async function processDocumentIngest(
  job: Job<IngestJobPayload>,
  db: EduMindDb,
  aiClient: WorkerAiClient,
  logger: Logger,
): Promise<{ chunkCount: number; pageCount: number }> {
  const { documentId, courseId, filePath, mimeType, originalName } = job.data;
  logger.info({ documentId, originalName }, 'Starting document ingestion job');

  await db
    .update(documents)
    .set({ status: DocumentStatus.PROCESSING, errorMessage: null, updatedAt: new Date() })
    .where(eq(documents.id, documentId));

  try {
    const parsed = await parseDocumentFile(filePath, mimeType);
    const chunks = chunkPagesHeadingAware(parsed.pages);

    if (chunks.length === 0) {
      throw new Error('No readable text content extracted from document');
    }

    const embeddings = await aiClient.embedBatch(chunks.map((c) => c.content));

    // Transactional & idempotent replacement (safe on BullMQ job retries)
    await db.transaction(async (tx) => {
      await tx.delete(documentChunks).where(eq(documentChunks.documentId, documentId));

      await tx.insert(documentChunks).values(
        chunks.map((chunk, idx) => ({
          documentId,
          courseId,
          chunkIndex: chunk.chunkIndex,
          pageNumber: chunk.pageNumber,
          heading: chunk.heading,
          content: chunk.content,
          tokenCount: chunk.tokenCount,
          embedding: embeddings[idx],
        })),
      );

      await tx
        .update(documents)
        .set({
          status: DocumentStatus.READY,
          pageCount: parsed.pageCount,
          chunkCount: chunks.length,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, documentId));
    });

    logger.info(
      { documentId, pageCount: parsed.pageCount, chunkCount: chunks.length },
      'Document ingestion completed',
    );
    return { chunkCount: chunks.length, pageCount: parsed.pageCount };
  } catch (err) {
    const message = (err as Error).message;
    logger.error({ documentId, err: message }, 'Document ingestion failed');
    await db
      .update(documents)
      .set({ status: DocumentStatus.FAILED, errorMessage: message, updatedAt: new Date() })
      .where(eq(documents.id, documentId));
    throw err;
  }
}
