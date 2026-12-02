import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import {
  assignments,
  courses,
  documents,
  EduMindDb,
  enrollments,
  riskAlerts,
  users,
} from '@edumind/db';
import { Role } from '@edumind/shared';
import { PG_DB } from '../../infra/database/database.module';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';

@Injectable()
export class LmsService {
  constructor(@Inject(PG_DB) private readonly db: EduMindDb) {}

  async listCoursesForUser(user: AuthenticatedUser) {
    if (user.role === Role.ADMIN) {
      return this.db.select().from(courses).orderBy(asc(courses.code));
    }

    if (user.role === Role.LECTURER) {
      return this.db
        .select()
        .from(courses)
        .where(eq(courses.lecturerId, user.id))
        .orderBy(asc(courses.code));
    }

    const rows = await this.db
      .select({
        id: courses.id,
        code: courses.code,
        title: courses.title,
        description: courses.description,
        semester: courses.semester,
        lecturerId: courses.lecturerId,
        createdAt: courses.createdAt,
        midtermScore: enrollments.midtermScore,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.studentId, user.id))
      .orderBy(asc(courses.code));

    return rows;
  }

  async getCourseById(courseId: string) {
    const [course] = await this.db
      .select()
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);
    return course ?? null;
  }

  async listAssignments(courseId: string) {
    return this.db
      .select()
      .from(assignments)
      .where(eq(assignments.courseId, courseId))
      .orderBy(asc(assignments.orderIndex));
  }

  async listStudentsInCourse(courseId: string) {
    return this.db
      .select({
        studentId: users.id,
        fullName: users.fullName,
        email: users.email,
        studentCode: users.studentCode,
        midtermScore: enrollments.midtermScore,
        enrolledAt: enrollments.enrolledAt,
      })
      .from(enrollments)
      .innerJoin(users, eq(enrollments.studentId, users.id))
      .where(eq(enrollments.courseId, courseId))
      .orderBy(asc(users.studentCode));
  }

  async getCourseOverview(courseId: string) {
    const [course] = await this.db
      .select()
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);

    const [studentCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(enrollments)
      .where(eq(enrollments.courseId, courseId));

    const [docCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(documents)
      .where(eq(documents.courseId, courseId));

    const [assignmentCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(assignments)
      .where(eq(assignments.courseId, courseId));

    const [alertCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(riskAlerts)
      .where(eq(riskAlerts.courseId, courseId));

    return {
      course,
      stats: {
        enrolledStudents: studentCount?.count ?? 0,
        documentsCount: docCount?.count ?? 0,
        assignmentsCount: assignmentCount?.count ?? 0,
        activeRiskAlerts: alertCount?.count ?? 0,
      },
    };
  }
}
