import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@edumind/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { TelemetryService } from './telemetry.service';

@ApiTags('Telemetry')
@ApiBearerAuth()
@Controller('telemetry')
export class TelemetryController {
  constructor(private readonly telemetryService: TelemetryService) {}

  @Get('summary')
  @Roles(Role.LECTURER, Role.ADMIN)
  @ApiOperation({ summary: 'Get aggregated LLM usage, latency, cache hit rate & cost metrics' })
  summary(@Query('days') days?: string) {
    const parsedDays = Math.min(90, Math.max(1, Number(days) || 7));
    return this.telemetryService.getSummary(parsedDays);
  }
}
