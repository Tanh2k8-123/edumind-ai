import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { and, asc, desc, eq } from 'drizzle-orm';
import {
  assignments,
  attendanceRecords,
  courses,
  EduMindDb,
  enrollments,
  riskAlerts,
  submissions,
  users,
} from '@edumind/db';
import {
  AiFeature,
  AlertStatus,
  ErrorCode,
  evaluateStudentRisk,
  PROMPT_KEYS,
  QUEUE_NAMES,
  RiskExplanation,
  RiskExplanationSchema,
  RiskLevel,
  RiskScanJobPayload,
  Role,
} from '@edumind/shared';
import { PG_DB } from '../../infra/database/database.module';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { PromptsService } from '../prompts/prompts.service';

@Injectable()
export class EarlyWarningService implements OnApplicationShutdown {
  private readonly logger = new Logger(EarlyWarningService.name);
  private readonly riskQueue: Queue<RiskScanJobPayload> | null;

  constructor(
    @Inject(PG_DB) private readonly db: EduMindDb,
    private readonly llm: LlmGatewayService,
    private readonly prompts: PromptsService,
    config: ConfigService,
  ) {
    const redisUrl = config.get<string>('REDIS_URL', '').trim();
    this.riskQueue = redisUrl
      ? new Queue<RiskScanJobPayload>(QUEUE_NAMES.RISK_SCAN, {
          connection: { url: redisUrl },
        })
      : null;
  }

  async enqueueCourseScan(courseId: string, userId: string) {
    if (!this.riskQueue) {
      return this.scanCourseNow(courseId, userId);
    }
    const job = await this.riskQueue.add('scan-course', {
      courseId,
      triggeredByUserId: userId,
      reason: 'MANUAL',
    });
    return { queued: true, jobId: job.id, courseId };
  }

  /**
   * Runs deterministic risk evaluation for every enrolled student in a course,
   * and invokes Structured JSON LLM explanation ONLY for MEDIUM / HIGH risk students.
   */
  async scanCourseNow(courseId: string, actorUserId: string) {
    const [course] = await this.db
      .select()
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);
    if (!course) {
      throw new NotFoundException(`Course ${courseId} not found`);
    }

    const courseEnrollments = await this.db
      .select()
      .from(enrollments)
      .where(eq(enrollments.courseId, courseId));

    const courseAssignments = await this.db
      .select()
      .from(assignments)
      .where(eq(assignments.courseId, courseId))
      .orderBy(asc(assignments.orderIndex));

    const activePrompt = await this.getActiveExplainerPrompt();

    let scanned = 0;
    let mediumCount = 0;
    let highCount = 0;

    for (const enr of courseEnrollments) {
      const attRows = await this.db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.courseId, courseId),
            eq(attendanceRecords.studentId, enr.studentId),
          ),
        );

      const subRows = await this.db
        .select({
          score: submissions.score,
          isLate: submissions.isLate,
          isMissing: submissions.isMissing,
          orderIndex: assignments.orderIndex,
        })
        .from(submissions)
        .innerJoin(assignments, eq(submissions.assignmentId, assignments.id))
        .where(
          and(
            eq(assignments.courseId, courseId),
            eq(submissions.studentId, enr.studentId),
          ),
        )
        .orderBy(asc(assignments.orderIndex));

      const attendedSessions = attRows.filter((a) => a.present).length;
      const lateOrMissingCount = subRows.filter((s) => s.isLate || s.isMissing).length;
      const assignmentScores = subRows
        .filter((s) => s.score !== null)
        .map((s) => Number(s.score));

      const evalResult = evaluateStudentRisk({
        studentId: enr.studentId,
        courseId,
        totalSessions: attRows.length,
        attendedSessions,
        midtermScore: enr.midtermScore,
        assignmentScores,
        totalAssignments: courseAssignments.length,
        lateOrMissingCount,
      });

      scanned += 1;
      if (evalResult.riskLevel === RiskLevel.LOW) continue;
      if (evalResult.riskLevel === RiskLevel.MEDIUM) mediumCount += 1;
      if (evalResult.riskLevel === RiskLevel.HIGH) highCount += 1;

      let aiExplanation: RiskExplanation | null = null;
      try {
        const userPrompt = this.prompts.renderTemplate(activePrompt.userTemplate, {
          courseTitle: `${course.code} - ${course.title}`,
          riskScore: String(evalResult.riskScore),
          riskLevel: evalResult.riskLevel,
          factorsJson: JSON.stringify(evalResult.factors, null, 2),
        });

        const structured = await this.llm.generateStructured(
          {
            systemPrompt: activePrompt.systemPrompt,
            userPrompt,
            model: activePrompt.modelConfig.model,
            temperature: activePrompt.modelConfig.temperature,
            maxOutputTokens: activePrompt.modelConfig.maxOutputTokens,
          },
          RiskExplanationSchema,
          {
            userId: actorUserId,
            courseId,
            feature: AiFeature.EARLY_WARNING,
            promptKey: PROMPT_KEYS.EARLY_WARNING_EXPLAINER,
            promptVersion: activePrompt.version,
          },
        );
        aiExplanation = structured.data;
      } catch (err) {
        this.logger.warn(
          `LLM explanation failed for student=${enr.studentId}: ${(err as Error).message}`,
        );
      }

      await this.db
        .insert(riskAlerts)
        .values({
          courseId,
          studentId: enr.studentId,
          riskScore: evalResult.riskScore,
          riskLevel: evalResult.riskLevel,
          factors: evalResult.factors,
          aiExplanation,
          promptVersion: activePrompt.version,
          status: AlertStatus.OPEN,
          lastScannedAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [riskAlerts.courseId, riskAlerts.studentId],
          set: {
            riskScore: evalResult.riskScore,
            riskLevel: evalResult.riskLevel,
            factors: evalResult.factors,
            aiExplanation,
            promptVersion: activePrompt.version,
            lastScannedAt: new Date(),
            updatedAt: new Date(),
          },
        });
    }

    return {
      courseId,
      scannedStudents: scanned,
      flaggedMedium: mediumCount,
      flaggedHigh: highCount,
    };
  }

  async listCourseAlerts(courseId: string, level?: RiskLevel, status?: AlertStatus) {
    const conditions = [eq(riskAlerts.courseId, courseId)];
    if (level) conditions.push(eq(riskAlerts.riskLevel, level));
    if (status) conditions.push(eq(riskAlerts.status, status));

    return this.db
      .select({
        id: riskAlerts.id,
        courseId: riskAlerts.courseId,
        studentId: riskAlerts.studentId,
        studentName: users.fullName,
        studentCode: users.studentCode,
        studentEmail: users.email,
        riskScore: riskAlerts.riskScore,
        riskLevel: riskAlerts.riskLevel,
        factors: riskAlerts.factors,
        aiExplanation: riskAlerts.aiExplanation,
        promptVersion: riskAlerts.promptVersion,
        status: riskAlerts.status,
        reviewNote: riskAlerts.reviewNote,
        reviewedAt: riskAlerts.reviewedAt,
        lastScannedAt: riskAlerts.lastScannedAt,
      })
      .from(riskAlerts)
      .innerJoin(users, eq(riskAlerts.studentId, users.id))
      .where(and(...conditions))
      .orderBy(desc(riskAlerts.riskScore));
  }

  async listMyAlerts(studentId: string) {
    return this.db
      .select({
        id: riskAlerts.id,
        courseId: riskAlerts.courseId,
        courseCode: courses.code,
        courseTitle: courses.title,
        riskScore: riskAlerts.riskScore,
        riskLevel: riskAlerts.riskLevel,
        factors: riskAlerts.factors,
        aiExplanation: riskAlerts.aiExplanation,
        status: riskAlerts.status,
        lastScannedAt: riskAlerts.lastScannedAt,
      })
      .from(riskAlerts)
      .innerJoin(courses, eq(riskAlerts.courseId, courses.id))
      .where(eq(riskAlerts.studentId, studentId))
      .orderBy(desc(riskAlerts.riskScore));
  }

  /**
   * RBAC-enforced single-student risk lookup (also invoked by MCP tool `get_student_risk`).
   * Students can ONLY query their own studentId; cross-student access returns 403.
   */
  async getStudentRisk(courseId: string, targetStudentId: string, caller: AuthenticatedUser) {
    if (caller.role === Role.STUDENT && caller.id !== targetStudentId) {
      throw new ForbiddenException({
        code: ErrorCode.RESOURCE_ACCESS_DENIED,
        message: 'Students may only view their own early-warning risk report',
      });
    }

    const [row] = await this.db
      .select({
        id: riskAlerts.id,
        courseId: riskAlerts.courseId,
        studentId: riskAlerts.studentId,
        studentName: users.fullName,
        studentCode: users.studentCode,
        riskScore: riskAlerts.riskScore,
        riskLevel: riskAlerts.riskLevel,
        factors: riskAlerts.factors,
        aiExplanation: riskAlerts.aiExplanation,
        status: riskAlerts.status,
        reviewNote: riskAlerts.reviewNote,
        lastScannedAt: riskAlerts.lastScannedAt,
      })
      .from(riskAlerts)
      .innerJoin(users, eq(riskAlerts.studentId, users.id))
      .where(and(eq(riskAlerts.courseId, courseId), eq(riskAlerts.studentId, targetStudentId)))
      .limit(1);

    if (!row) {
      return {
        courseId,
        studentId: targetStudentId,
        riskScore: 0,
        riskLevel: RiskLevel.LOW,
        factors: [],
        aiExplanation: null,
        status: 'NONE',
      };
    }

    return row;
  }

  async reviewAlert(params: {
    alertId: string;
    status: AlertStatus.ACKNOWLEDGED | AlertStatus.DISMISSED | AlertStatus.RESOLVED;
    reviewNote?: string;
    reviewer: AuthenticatedUser;
  }) {
    const [existing] = await this.db
      .select({
        id: riskAlerts.id,
        courseId: riskAlerts.courseId,
        lecturerId: courses.lecturerId,
      })
      .from(riskAlerts)
      .innerJoin(courses, eq(riskAlerts.courseId, courses.id))
      .where(eq(riskAlerts.id, params.alertId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException(`Risk alert ${params.alertId} not found`);
    }

    if (params.reviewer.role === Role.LECTURER && existing.lecturerId !== params.reviewer.id) {
      throw new ForbiddenException({
        code: ErrorCode.RESOURCE_ACCESS_DENIED,
        message: 'Lecturers can only review alerts for their own courses',
      });
    }

    const [updated] = await this.db
      .update(riskAlerts)
      .set({
        status: params.status,
        reviewNote: params.reviewNote ?? null,
        reviewedBy: params.reviewer.id,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(riskAlerts.id, params.alertId))
      .returning();

    return updated;
  }

  private async getActiveExplainerPrompt() {
    try {
      return await this.prompts.getActivePrompt(PROMPT_KEYS.EARLY_WARNING_EXPLAINER);
    } catch {
      return {
        id: 'fallback-ew',
        key: PROMPT_KEYS.EARLY_WARNING_EXPLAINER,
        version: 1,
        systemPrompt:
          'You are an academic advisor assistant. Output strict JSON with summary, keyDrivers, suggestedActions, urgency (LOW|MEDIUM|HIGH), confidenceNote.',
        userTemplate:
          'Course: {{courseTitle}}\nRisk: {{riskScore}} ({{riskLevel}})\nFactors: {{factorsJson}}',
        modelConfig: { model: 'gemini-2.5-flash', temperature: 0.2, maxOutputTokens: 768 },
      };
    }
  }

  async onApplicationShutdown() {
    if (this.riskQueue) {
      await this.riskQueue.close().catch(() => undefined);
    }
  }
}
