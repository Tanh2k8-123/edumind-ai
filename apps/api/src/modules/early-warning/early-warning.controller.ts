import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { AlertStatus, RiskLevel, Role } from '@edumind/shared';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';
import { CourseAccessGuard } from '../auth/guards/course-access.guard';
import { EarlyWarningService } from './early-warning.service';

class ReviewAlertDto {
  @ApiProperty({ enum: [AlertStatus.ACKNOWLEDGED, AlertStatus.DISMISSED, AlertStatus.RESOLVED] })
  @IsEnum([AlertStatus.ACKNOWLEDGED, AlertStatus.DISMISSED, AlertStatus.RESOLVED])
  status: AlertStatus.ACKNOWLEDGED | AlertStatus.DISMISSED | AlertStatus.RESOLVED;

  @ApiPropertyOptional({ example: 'Đã gửi email mời sinh viên gặp cố vấn học tập.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reviewNote?: string;
}

@ApiTags('Early Warning')
@ApiBearerAuth()
@Controller()
export class EarlyWarningController {
  constructor(private readonly earlyWarningService: EarlyWarningService) {}

  @Get('me/risk-alerts')
  @ApiOperation({ summary: 'Get early-warning alerts for the authenticated student' })
  myAlerts(@CurrentUser() user: AuthenticatedUser) {
    return this.earlyWarningService.listMyAlerts(user.id);
  }

  @Get('courses/:courseId/risk-alerts')
  @Roles(Role.LECTURER, Role.ADMIN)
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'List student risk alerts for a course (Lecturer/Admin only)' })
  listCourseAlerts(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query('level') level?: RiskLevel,
    @Query('status') status?: AlertStatus,
  ) {
    return this.earlyWarningService.listCourseAlerts(courseId, level, status);
  }

  @Get('courses/:courseId/students/:studentId/risk')
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'Get a specific student risk report (Student can only view self)' })
  getStudentRisk(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.earlyWarningService.getStudentRisk(courseId, studentId, user);
  }

  @Post('courses/:courseId/risk-alerts/scan')
  @Roles(Role.LECTURER, Role.ADMIN)
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'Run risk scan immediately (rule engine + structured LLM explanation)' })
  scanNow(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.earlyWarningService.scanCourseNow(courseId, user.id);
  }

  @Post('courses/:courseId/risk-alerts/scan-async')
  @Roles(Role.LECTURER, Role.ADMIN)
  @UseGuards(CourseAccessGuard)
  @ApiOperation({ summary: 'Enqueue background risk scan job into BullMQ worker' })
  scanAsync(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.earlyWarningService.enqueueCourseScan(courseId, user.id);
  }

  @Patch('risk-alerts/:alertId/review')
  @Roles(Role.LECTURER, Role.ADMIN)
  @ApiOperation({ summary: 'Lecturer acknowledges, dismisses, or resolves a student risk alert' })
  review(
    @Param('alertId', ParseUUIDPipe) alertId: string,
    @Body() dto: ReviewAlertDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.earlyWarningService.reviewAlert({
      alertId,
      status: dto.status,
      reviewNote: dto.reviewNote,
      reviewer: user,
    });
  }
}
