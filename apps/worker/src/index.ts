import 'dotenv/config';
import { Queue, Worker } from 'bullmq';
import pino from 'pino';
import { createDbClient } from '@edumind/db';
import { IngestJobPayload, QUEUE_NAMES, RiskScanJobPayload } from '@edumind/shared';
import { WorkerAiClient } from './services/embedder.service';
import { processDocumentIngest } from './processors/document-ingest.processor';
import { processRiskScan } from './processors/risk-scan.processor';

const logger = pino({ name: 'edumind-worker' });

async function startWorker() {
  const databaseUrl =
    process.env.DATABASE_URL ?? 'postgresql://edumind:edumind_dev_pass@localhost:5432/edumind';
  const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';

  const { db, pool } = createDbClient(databaseUrl);
  const aiClient = new WorkerAiClient();

  const ingestWorker = new Worker<IngestJobPayload>(
    QUEUE_NAMES.DOCUMENT_INGEST,
    async (job) => processDocumentIngest(job, db, aiClient, logger),
    { connection: { url: redisUrl }, concurrency: 2 },
  );

  const riskWorker = new Worker<RiskScanJobPayload>(
    QUEUE_NAMES.RISK_SCAN,
    async (job) => processRiskScan(job, db, aiClient, logger),
    { connection: { url: redisUrl }, concurrency: 1 },
  );

  // Schedule daily early-warning scan at 02:00 AM
  const riskQueue = new Queue<RiskScanJobPayload>(QUEUE_NAMES.RISK_SCAN, {
    connection: { url: redisUrl },
  });
  await riskQueue.upsertJobScheduler(
    'daily-early-warning-scan',
    { pattern: '0 2 * * *' },
    { name: 'daily-scan', data: { reason: 'CRON_DAILY' } },
  );

  logger.info('EduMind Worker started (queues: document-ingest, risk-scan + daily 02:00 cron)');

  const shutdown = async () => {
    logger.info('Shutting down worker gracefully...');
    await ingestWorker.close();
    await riskWorker.close();
    await riskQueue.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startWorker().catch((err) => {
  logger.error({ err }, 'Worker crashed on startup');
  process.exit(1);
});
