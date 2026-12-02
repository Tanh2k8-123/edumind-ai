import { Job } from 'bullmq';
import { and, asc, eq } from 'drizzle-orm';
import { Logger } from 'pino';
import {
  assignments,
  attendanceRecords,
  courses,
  EduMindDb,
  enrollments,
  promptVersions,
  riskAlerts,
  submissions,
} from '@edumind/db';
import {
  AlertStatus,
  evaluateStudentRisk,
  PROMPT_KEYS,
  RiskLevel,
  RiskScanJobPayload,
} from '@edumind/shared';
import { WorkerAiClient } from '../services/embedder.service';

export async function processRiskScan(
  job: Job<RiskScanJobPayload>,
  db: EduMindDb,
  aiClient: WorkerAiClient,
  logger: Logger,
): Promise<{ coursesScanned: number; alertsUpserted: number }> {
  logger.info({ jobId: job.id, payload: job.data }, 'Starting student early-warning risk scan');

  const targetCourses = job.data.courseId
    ? await db.select().from(courses).where(eq(courses.id, job.data.courseId))
    : await db.select().from(courses);

  const [activePrompt] = await db
    .select()
    .from(promptVersions)
    .where(
      and(
        eq(promptVersions.key, PROMPT_KEYS.EARLY_WARNING_EXPLAINER),
        eq(promptVersions.isActive, true),
      ),
    )
    .limit(1);

  const systemPrompt =
    activePrompt?.systemPrompt ??
    'You are an academic advisor assistant. Output strict JSON with summary, keyDrivers, suggestedActions, urgency, confidenceNote.';
  const userTemplate =
    activePrompt?.userTemplate ??
    'Course: {{courseTitle}}\nRisk: {{riskScore}} ({{riskLevel}})\nFactors:\n{{factorsJson}}';
  const promptVersion = activePrompt?.version ?? 1;

  let alertsUpserted = 0;

  for (const course of targetCourses) {
    const courseEnrollments = await db
      .select()
      .from(enrollments)
      .where(eq(enrollments.courseId, course.id));

    const courseAssignments = await db
      .select()
      .from(assignments)
      .where(eq(assignments.courseId, course.id))
      .orderBy(asc(assignments.orderIndex));

    for (const enr of courseEnrollments) {
      const attRows = await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.courseId, course.id),
            eq(attendanceRecords.studentId, enr.studentId),
          ),
        );

      const subRows = await db
        .select({
          score: submissions.score,
          isLate: submissions.isLate,
          isMissing: submissions.isMissing,
        })
        .from(submissions)
        .innerJoin(assignments, eq(submissions.assignmentId, assignments.id))
        .where(
          and(
            eq(assignments.courseId, course.id),
            eq(submissions.studentId, enr.studentId),
          ),
        )
        .orderBy(asc(assignments.orderIndex));

      const result = evaluateStudentRisk({
        studentId: enr.studentId,
        courseId: course.id,
        totalSessions: attRows.length,
        attendedSessions: attRows.filter((a) => a.present).length,
        midtermScore: enr.midtermScore,
        assignmentScores: subRows.filter((s) => s.score !== null).map((s) => Number(s.score)),
        totalAssignments: courseAssignments.length,
        lateOrMissingCount: subRows.filter((s) => s.isLate || s.isMissing).length,
      });

      if (result.riskLevel === RiskLevel.LOW) continue;

      const userPrompt = userTemplate
        .replace('{{courseTitle}}', `${course.code} - ${course.title}`)
        .replace('{{riskScore}}', String(result.riskScore))
        .replace('{{riskLevel}}', result.riskLevel)
        .replace('{{factorsJson}}', JSON.stringify(result.factors, null, 2));

      let aiExplanation = null;
      try {
        aiExplanation = await aiClient.generateRiskExplanation({
          systemPrompt,
          userPrompt,
          riskLevel: result.riskLevel,
        });
      } catch (err) {
        logger.warn(
          { studentId: enr.studentId, err: (err as Error).message },
          'Skipped LLM explanation due to error',
        );
      }

      await db
        .insert(riskAlerts)
        .values({
          courseId: course.id,
          studentId: enr.studentId,
          riskScore: result.riskScore,
          riskLevel: result.riskLevel,
          factors: result.factors,
          aiExplanation,
          promptVersion,
          status: AlertStatus.OPEN,
          lastScannedAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [riskAlerts.courseId, riskAlerts.studentId],
          set: {
            riskScore: result.riskScore,
            riskLevel: result.riskLevel,
            factors: result.factors,
            aiExplanation,
            promptVersion,
            lastScannedAt: new Date(),
            updatedAt: new Date(),
          },
        });

      alertsUpserted += 1;
    }
  }

  logger.info(
    { coursesScanned: targetCourses.length, alertsUpserted },
    'Completed early-warning risk scan',
  );
  return { coursesScanned: targetCourses.length, alertsUpserted };
}
