import { z } from 'zod';
import { RiskLevel } from './enums';

export const CitationSchema = z.object({
  documentId: z.string().uuid(),
  fileName: z.string().min(1),
  pageNumber: z.number().int().positive().nullable(),
  chunkIndex: z.number().int().nonnegative(),
  excerpt: z.string().min(1).max(600),
  score: z.number().min(0),
});

export type Citation = z.infer<typeof CitationSchema>;

export const RagAnswerSchema = z.object({
  answer: z.string().min(1),
  refused: z.boolean(),
  refusalReason: z.string().optional(),
  citations: z.array(CitationSchema),
  promptVersion: z.number().int().positive(),
  sessionId: z.string().min(1),
  guardrailFlags: z.array(z.string()).default([]),
});

export type RagAnswer = z.infer<typeof RagAnswerSchema>;

export const RiskFactorSchema = z.object({
  code: z.enum([
    'LOW_ATTENDANCE',
    'LOW_MIDTERM_SCORE',
    'LATE_OR_MISSING_SUBMISSIONS',
    'DECLINING_GRADE_TREND',
  ]),
  label: z.string(),
  observedValue: z.number(),
  threshold: z.number(),
  weight: z.number().min(0).max(100),
  contribution: z.number().min(0).max(100),
});

export type RiskFactor = z.infer<typeof RiskFactorSchema>;

export const RiskExplanationSchema = z.object({
  summary: z.string().min(10).max(600),
  keyDrivers: z.array(z.string().min(3).max(200)).min(1).max(5),
  suggestedActions: z.array(z.string().min(5).max(300)).min(1).max(5),
  urgency: z.nativeEnum(RiskLevel),
  confidenceNote: z.string().min(5).max(300),
});

export type RiskExplanation = z.infer<typeof RiskExplanationSchema>;

export const PromptModelConfigSchema = z.object({
  model: z.string().default('gemini-2.5-flash'),
  temperature: z.number().min(0).max(2).default(0.2),
  maxOutputTokens: z.number().int().positive().max(8192).default(1024),
  topP: z.number().min(0).max(1).optional(),
});

export type PromptModelConfig = z.infer<typeof PromptModelConfigSchema>;

export const IngestJobPayloadSchema = z.object({
  documentId: z.string().uuid(),
  courseId: z.string().uuid(),
  filePath: z.string().min(1),
  mimeType: z.string().min(1),
  originalName: z.string().min(1),
});

export type IngestJobPayload = z.infer<typeof IngestJobPayloadSchema>;

export const RiskScanJobPayloadSchema = z.object({
  courseId: z.string().uuid().optional(),
  triggeredByUserId: z.string().uuid().optional(),
  reason: z.enum(['CRON_DAILY', 'MANUAL']).default('CRON_DAILY'),
});

export type RiskScanJobPayload = z.infer<typeof RiskScanJobPayloadSchema>;
