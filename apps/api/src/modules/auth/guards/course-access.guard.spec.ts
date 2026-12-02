import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@edumind/shared';
import { CourseAccessGuard } from './course-access.guard';

function createMockDb(courseRow: unknown, enrollmentRow: unknown) {
  let callIndex = 0;
  return {
    select: jest.fn().mockReturnValue({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockImplementation(async () => {
            callIndex += 1;
            if (callIndex === 1) return courseRow ? [courseRow] : [];
            return enrollmentRow ? [enrollmentRow] : [];
          }),
        }),
      }),
    }),
  };
}

function createMockContext(user: unknown, courseId?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        user,
        params: courseId ? { courseId } : {},
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('CourseAccessGuard (OWASP API1 BOLA protection)', () => {
  it('allows ADMIN on any existing course', async () => {
    const db = createMockDb({ id: 'c1', lecturerId: 'lec-1' }, null);
    const guard = new CourseAccessGuard(db as never);
    const allowed = await guard.canActivate(
      createMockContext({ id: 'adm-1', role: Role.ADMIN }, 'c1'),
    );
    expect(allowed).toBe(true);
  });

  it('allows LECTURER who owns the course, blocks other lecturers', async () => {
    const db1 = createMockDb({ id: 'c1', lecturerId: 'lec-1' }, null);
    const guard1 = new CourseAccessGuard(db1 as never);
    await expect(
      guard1.canActivate(createMockContext({ id: 'lec-1', role: Role.LECTURER }, 'c1')),
    ).resolves.toBe(true);

    const db2 = createMockDb({ id: 'c1', lecturerId: 'lec-1' }, null);
    const guard2 = new CourseAccessGuard(db2 as never);
    await expect(
      guard2.canActivate(createMockContext({ id: 'lec-2', role: Role.LECTURER }, 'c1')),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows enrolled STUDENT, blocks unenrolled student', async () => {
    const dbEnrolled = createMockDb({ id: 'c1', lecturerId: 'lec-1' }, { id: 'enr-1' });
    const guardEnrolled = new CourseAccessGuard(dbEnrolled as never);
    await expect(
      guardEnrolled.canActivate(createMockContext({ id: 'stu-1', role: Role.STUDENT }, 'c1')),
    ).resolves.toBe(true);

    const dbNotEnrolled = createMockDb({ id: 'c1', lecturerId: 'lec-1' }, null);
    const guardNotEnrolled = new CourseAccessGuard(dbNotEnrolled as never);
    await expect(
      guardNotEnrolled.canActivate(createMockContext({ id: 'stu-2', role: Role.STUDENT }, 'c1')),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws NotFoundException when course does not exist', async () => {
    const db = createMockDb(null, null);
    const guard = new CourseAccessGuard(db as never);
    await expect(
      guard.canActivate(createMockContext({ id: 'adm-1', role: Role.ADMIN }, 'missing')),
    ).rejects.toThrow(NotFoundException);
  });
});
