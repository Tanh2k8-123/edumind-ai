import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@edumind/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';
import { CourseAccessGuard } from '../auth/guards/course-access.guard';
import { LmsService } from './lms.service';

@ApiTags('LMS')
@ApiBearerAuth()
@Controller('courses')
export class LmsController {
  constructor(private readonly lmsService: LmsService) {}

  @Get()
  @ApiOperation({ summary: 'List courses accessible to the authenticated user (RBAC scoped)' })
  listMyCourses(@CurrentUser() user: AuthenticatedUser) {
    return this.lmsService.listCoursesForUser(user);
  }

  @Get(':courseId')
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'Get course details (requires enrollment / teaching / admin)' })
  getCourse(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.lmsService.getCourseById(courseId);
  }

  @Get(':courseId/overview')
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'Get course overview statistics' })
  getOverview(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.lmsService.getCourseOverview(courseId);
  }

  @Get(':courseId/assignments')
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'List assignments for a course' })
  listAssignments(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.lmsService.listAssignments(courseId);
  }

  @Get(':courseId/students')
  @Roles(Role.LECTURER, Role.ADMIN)
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'List enrolled students in a course (Lecturer/Admin only)' })
  listStudents(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.lmsService.listStudentsInCourse(courseId);
  }
}
