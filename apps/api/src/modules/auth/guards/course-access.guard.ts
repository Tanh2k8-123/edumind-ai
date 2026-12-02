import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { courses, EduMindDb, enrollments } from '@edumind/db';
import { ErrorCode, Role } from '@edumind/shared';
import { PG_DB } from '../../../infra/database/database.module';
import { AuthenticatedUser } from '../../../common/interfaces/jwt-payload.interface';

/**
 * Resource-level RBAC / Ownership Guard (prevents OWASP API1: BOLA).
 * Executed BEFORE any RAG retrieval, LMS read, or Early-Warning access so the LLM
 * never participates in authorization decisions.
 *
 * Rules:
 * - ADMIN: allowed on all existing courses
 * - LECTURER: allowed only if courses.lecturerId === user.id
 * - STUDENT: allowed only if an enrollment row exists for (courseId, user.id)
 */
@Injectable()
export class CourseAccessGuard implements CanActivate {
  constructor(@Inject(PG_DB) private readonly db: EduMindDb) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser; params?: Record<string, string> }>();
    const user = req.user;
    const courseId = req.params?.courseId;

    if (!user) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Unauthenticated request',
      });
    }
    if (!courseId) return true;

    const [course] = await this.db
      .select({ id: courses.id, lecturerId: courses.lecturerId })
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);

    if (!course) {
      throw new NotFoundException(`Course ${courseId} not found`);
    }

    if (user.role === Role.ADMIN) {
      return true;
    }

    if (user.role === Role.LECTURER) {
      if (course.lecturerId !== user.id) {
        throw new ForbiddenException({
          code: ErrorCode.RESOURCE_ACCESS_DENIED,
          message: 'Lecturers can only access courses they teach',
        });
      }
      return true;
    }

    // STUDENT
    const [enrollment] = await this.db
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(and(eq(enrollments.courseId, courseId), eq(enrollments.studentId, user.id)))
      .limit(1);

    if (!enrollment) {
      throw new ForbiddenException({
        code: ErrorCode.RESOURCE_ACCESS_DENIED,
        message: 'Students can only access courses they are enrolled in',
      });
    }

    return true;
  }
}
