import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { AiFeature } from '@edumind/shared';

export type AiCallLogDocument = HydratedDocument<AiCallLog>;

@Schema({ collection: 'ai_call_logs', timestamps: { createdAt: true, updatedAt: false } })
export class AiCallLog {
  @Prop({ required: true, index: true })
  userId: string;

  @Prop({ index: true })
  courseId?: string;

  @Prop({ required: true, enum: Object.values(AiFeature), index: true })
  feature: AiFeature;

  @Prop({ required: true })
  provider: string;

  @Prop({ required: true })
  model: string;

  @Prop()
  promptKey?: string;

  @Prop()
  promptVersion?: number;

  @Prop({ default: 0 })
  inputTokens: number;

  @Prop({ default: 0 })
  outputTokens: number;

  @Prop({ required: true })
  latencyMs: number;

  @Prop({ default: 0 })
  estimatedCostUsd: number;

  @Prop({ default: false })
  cached: boolean;

  @Prop({ required: true, enum: ['SUCCESS', 'ERROR', 'BLOCKED'] })
  status: 'SUCCESS' | 'ERROR' | 'BLOCKED';

  @Prop()
  errorMessage?: string;

  @Prop({ type: [String], default: [] })
  guardrailFlags: string[];

  @Prop()
  traceId?: string;
}

export const AiCallLogSchema = SchemaFactory.createForClass(AiCallLog);
AiCallLogSchema.index({ createdAt: -1 });
