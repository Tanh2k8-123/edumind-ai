import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  real,
  boolean,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { users } from './users';

export const courses = pgTable(
  'courses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull().unique(),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull().default(''),
    semester: varchar('semester', { length: 32 }).notNull().default('2026-FALL'),
    lecturerId: uuid('lecturer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_courses_lecturer_id').on(t.lecturerId)],
);

export const enrollments = pgTable(
  'enrollments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    midtermScore: real('midterm_score'),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_enrollments_course_student').on(t.courseId, t.studentId),
    index('idx_enrollments_student_id').on(t.studentId),
  ],
);

export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description').notNull().default(''),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    maxScore: real('max_score').notNull().default(10),
    orderIndex: integer('order_index').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_assignments_course_id').on(t.courseId)],
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    score: real('score'),
    isLate: boolean('is_late').notNull().default(false),
    isMissing: boolean('is_missing').notNull().default(false),
  },
  (t) => [
    uniqueIndex('uq_submissions_assignment_student').on(t.assignmentId, t.studentId),
    index('idx_submissions_student_id').on(t.studentId),
  ],
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionNumber: integer('session_number').notNull(),
    sessionDate: timestamp('session_date', { withTimezone: true }).notNull(),
    present: boolean('present').notNull().default(true),
  },
  (t) => [
    uniqueIndex('uq_attendance_course_student_session').on(
      t.courseId,
      t.studentId,
      t.sessionNumber,
    ),
    index('idx_attendance_course_student').on(t.courseId, t.studentId),
  ],
);
