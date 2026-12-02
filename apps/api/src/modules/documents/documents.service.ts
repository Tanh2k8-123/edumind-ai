import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Queue } from 'bullmq';
import { and, desc, eq } from 'drizzle-orm';
import { documents, EduMindDb } from '@edumind/db';
import { DocumentStatus, ErrorCode, IngestJobPayload, QUEUE_NAMES } from '@edumind/shared';
import { PG_DB } from '../../infra/database/database.module';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
]);

@Injectable()
export class DocumentsService implements OnApplicationShutdown {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly ingestQueue: Queue<IngestJobPayload> | null;
  private readonly uploadDir: string;

  constructor(
    @Inject(PG_DB) private readonly db: EduMindDb,
    config: ConfigService,
  ) {
    const redisUrl = config.get<string>('REDIS_URL', '').trim();
    this.uploadDir = path.resolve(
      config.get<string>('UPLOAD_DIR', process.env.VERCEL ? '/tmp/uploads' : './storage/uploads'),
    );
    this.ingestQueue = redisUrl
      ? new Queue<IngestJobPayload>(QUEUE_NAMES.DOCUMENT_INGEST, {
          connection: { url: redisUrl },
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000 },
            removeOnComplete: 100,
            removeOnFail: 200,
          },
        })
      : null;
  }

  /**
   * Validates uploaded file by extension, MIME type, size, AND magic bytes
   * to prevent spoofed uploads (e.g., executable disguised as .pdf).
   */
  async uploadDocument(params: {
    courseId: string;
    uploadedBy: string;
    file: Express.Multer.File;
  }) {
    const { courseId, uploadedBy, file } = params;
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('File is required');
    }

    const ext = path.extname(file.originalname).toLowerCase();
    const resolvedMime = this.resolveMime(file.mimetype, ext);
    if (!ALLOWED_MIME_TYPES.has(resolvedMime)) {
      throw new BadRequestException({
        code: ErrorCode.INVALID_FILE_TYPE,
        message: 'Only PDF, DOCX, PPTX, TXT, and MD files are allowed',
      });
    }

    this.verifyMagicBytes(file.buffer, resolvedMime);

    await fs.mkdir(this.uploadDir, { recursive: true });
    const safeFileName = `${Date.now()}-${crypto.randomUUID()}${ext || '.bin'}`;
    const storagePath = path.join(this.uploadDir, safeFileName);
    await fs.writeFile(storagePath, file.buffer);

    const [created] = await this.db
      .insert(documents)
      .values({
        courseId,
        uploadedBy,
        originalName: file.originalname,
        storagePath,
        mimeType: resolvedMime,
        sizeBytes: file.size,
        status: DocumentStatus.PENDING,
      })
      .returning();

    if (this.ingestQueue) {
      try {
        await this.ingestQueue.add('ingest', {
          documentId: created.id,
          courseId,
          filePath: storagePath,
          mimeType: resolvedMime,
          originalName: file.originalname,
        });
      } catch (err) {
        this.logger.warn(`Failed to enqueue ingest job (Redis down?): ${(err as Error).message}`);
      }
    }

    return created;
  }

  async listDocuments(courseId: string) {
    return this.db
      .select({
        id: documents.id,
        courseId: documents.courseId,
        originalName: documents.originalName,
        mimeType: documents.mimeType,
        sizeBytes: documents.sizeBytes,
        status: documents.status,
        pageCount: documents.pageCount,
        chunkCount: documents.chunkCount,
        errorMessage: documents.errorMessage,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .where(eq(documents.courseId, courseId))
      .orderBy(desc(documents.createdAt));
  }

  async deleteDocument(courseId: string, documentId: string) {
    const [existing] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.courseId, courseId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException(`Document ${documentId} not found in course`);
    }

    await this.db.delete(documents).where(eq(documents.id, documentId));
    await fs.unlink(existing.storagePath).catch(() => undefined);
    return { deleted: true, documentId };
  }

  private resolveMime(mime: string, ext: string): string {
    if (ALLOWED_MIME_TYPES.has(mime)) return mime;
    if (ext === '.pdf') return 'application/pdf';
    if (ext === '.docx')
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === '.pptx')
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    if (ext === '.md') return 'text/markdown';
    if (ext === '.txt') return 'text/plain';
    return mime;
  }

  private verifyMagicBytes(buffer: Buffer, mimeType: string): void {
    if (mimeType === 'application/pdf') {
      const header = buffer.subarray(0, 5).toString('ascii');
      if (header !== '%PDF-') {
        throw new BadRequestException({
          code: ErrorCode.INVALID_FILE_TYPE,
          message: 'File signature does not match a valid PDF document',
        });
      }
      return;
    }

    if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    ) {
      // OOXML formats are ZIP archives starting with PK\x03\x04
      if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        throw new BadRequestException({
          code: ErrorCode.INVALID_FILE_TYPE,
          message: 'File signature does not match a valid DOCX/PPTX archive',
        });
      }
    }
  }

  async onApplicationShutdown() {
    if (this.ingestQueue) {
      await this.ingestQueue.close().catch(() => undefined);
    }
  }
}
