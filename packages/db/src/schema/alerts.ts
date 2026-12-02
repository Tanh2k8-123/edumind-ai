import {
  pgTable,
  uuid,
  varchar,
  integer,
  text,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { RiskFactor, RiskExplanation } from '@edumind/shared';
import { courses } from './lms';
import { users } from './users';

export const riskAlerts = pgTable(
  'risk_alerts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    riskScore: integer('risk_score').notNull(),
    riskLevel: varchar('risk_level', { length: 16 }).notNull(),
    factors: jsonb('factors').$type<RiskFactor[]>().notNull(),
    aiExplanation: jsonb('ai_explanation').$type<RiskExplanation | null>(),
    promptVersion: integer('prompt_version'),
    status: varchar('status', { length: 24 }).notNull().default('OPEN'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewNote: text('review_note'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    lastScannedAt: timestamp('last_scanned_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_risk_alerts_course_student').on(t.courseId, t.studentId),
    index('idx_risk_alerts_course_level').on(t.courseId, t.riskLevel),
    index('idx_risk_alerts_student_id').on(t.studentId),
  ],
);
