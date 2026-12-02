import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import type { Langfuse } from 'langfuse';
import { AiFeature } from '@edumind/shared';
import { AiCallLog, AiCallLogDocument } from './schemas/ai-call-log.schema';

export interface RecordAiCallInput {
  userId: string;
  courseId?: string;
  feature: AiFeature;
  provider: string;
  model: string;
  promptKey?: string;
  promptVersion?: number;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  estimatedCostUsd: number;
  cached: boolean;
  status: 'SUCCESS' | 'ERROR' | 'BLOCKED';
  errorMessage?: string;
  guardrailFlags?: string[];
  inputPreview?: string;
  outputPreview?: string;
}

@Injectable()
export class TelemetryService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(TelemetryService.name);
  private langfuse: Langfuse | null = null;

  constructor(
    @InjectModel(AiCallLog.name) private readonly logModel: Model<AiCallLogDocument>,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit() {
    const enabled = this.config.get<string>('LANGFUSE_ENABLED', 'false') === 'true';
    const publicKey = this.config.get<string>('LANGFUSE_PUBLIC_KEY');
    const secretKey = this.config.get<string>('LANGFUSE_SECRET_KEY');
    const baseUrl = this.config.get<string>('LANGFUSE_BASE_URL', 'http://localhost:3005');

    if (enabled && publicKey && secretKey) {
      const { Langfuse: LangfuseClient } = await import('langfuse');
      this.langfuse = new LangfuseClient({ publicKey, secretKey, baseUrl });
      this.logger.log(`Langfuse tracing enabled (${baseUrl})`);
    }
  }

  async recordAiCall(entry: RecordAiCallInput): Promise<void> {
    let traceId: string | undefined;

    if (this.langfuse) {
      try {
        const trace = this.langfuse.trace({
          name: entry.feature,
          userId: entry.userId,
          metadata: {
            courseId: entry.courseId,
            promptKey: entry.promptKey,
            promptVersion: entry.promptVersion,
            cached: entry.cached,
            guardrailFlags: entry.guardrailFlags,
          },
        });
        trace.generation({
          name: `${entry.provider}:${entry.model}`,
          model: entry.model,
          input: entry.inputPreview?.slice(0, 1000),
          output: entry.outputPreview?.slice(0, 1000),
          usage: {
            input: entry.inputTokens,
            output: entry.outputTokens,
          },
          level: entry.status === 'SUCCESS' ? 'DEFAULT' : 'ERROR',
          statusMessage: entry.errorMessage,
        });
        traceId = trace.id;
      } catch (err) {
        this.logger.warn(`Langfuse trace skipped: ${(err as Error).message}`);
      }
    }

    try {
      await this.logModel.create({
        ...entry,
        guardrailFlags: entry.guardrailFlags ?? [],
        traceId,
      });
    } catch (err) {
      this.logger.warn(`MongoDB ai_call_logs write failed: ${(err as Error).message}`);
    }
  }

  async getSummary(days = 7) {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const [agg] = await this.logModel.aggregate([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          totalCalls: { $sum: 1 },
          cachedCalls: { $sum: { $cond: ['$cached', 1, 0] } },
          blockedCalls: { $sum: { $cond: [{ $eq: ['$status', 'BLOCKED'] }, 1, 0] } },
          errorCalls: { $sum: { $cond: [{ $eq: ['$status', 'ERROR'] }, 1, 0] } },
          totalInputTokens: { $sum: '$inputTokens' },
          totalOutputTokens: { $sum: '$outputTokens' },
          totalCostUsd: { $sum: '$estimatedCostUsd' },
          avgLatencyMs: { $avg: '$latencyMs' },
        },
      },
    ]);

    const byFeature = await this.logModel.aggregate([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: '$feature',
          calls: { $sum: 1 },
          costUsd: { $sum: '$estimatedCostUsd' },
          avgLatencyMs: { $avg: '$latencyMs' },
        },
      },
    ]);

    const totalCalls = agg?.totalCalls ?? 0;
    return {
      windowDays: days,
      totalCalls,
      cacheHitRate: totalCalls > 0 ? Number(((agg.cachedCalls / totalCalls) * 100).toFixed(2)) : 0,
      blockedCalls: agg?.blockedCalls ?? 0,
      errorCalls: agg?.errorCalls ?? 0,
      totalInputTokens: agg?.totalInputTokens ?? 0,
      totalOutputTokens: agg?.totalOutputTokens ?? 0,
      totalCostUsd: Number((agg?.totalCostUsd ?? 0).toFixed(6)),
      avgLatencyMs: Math.round(agg?.avgLatencyMs ?? 0),
      byFeature,
    };
  }

  async onApplicationShutdown() {
    if (this.langfuse) {
      await this.langfuse.shutdownAsync().catch(() => undefined);
    }
  }
}
