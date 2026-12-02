import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';
import { CourseAccessGuard } from '../auth/guards/course-access.guard';
import { RagService } from './rag.service';

class RagQueryDto {
  @ApiProperty({ example: 'Reciprocal Rank Fusion hoạt động như thế nào trong Hybrid Search?' })
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  question: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sessionId?: string;
}

class RagSearchDto {
  @ApiProperty({ example: 'pgvector HNSW' })
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  query: string;

  @ApiPropertyOptional({ default: 5, minimum: 1, maximum: 15 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(15)
  topK?: number;
}

@ApiTags('RAG Assistant')
@ApiBearerAuth()
@Controller('courses/:courseId/rag')
@UseGuards(CourseAccessGuard)
export class RagController {
  constructor(private readonly ragService: RagService) {}

  @Post('query')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Ask a grounded RAG question (returns answer + verified citations)' })
  query(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: RagQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ragService.answerQuestion({
      courseId,
      question: dto.question,
      sessionId: dto.sessionId,
      user,
    });
  }

  @Post('chat/stream')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Stream RAG assistant answer via Server-Sent Events (SSE)' })
  async stream(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: RagQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      for await (const event of this.ragService.streamAnswer({
        courseId,
        question: dto.question,
        sessionId: dto.sessionId,
        user,
      })) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`);
      }
    } catch (err) {
      res.write(`event: error\ndata: ${JSON.stringify({ message: (err as Error).message })}\n\n`);
    } finally {
      res.end();
    }
  }

  @Post('search')
  @ApiOperation({ summary: 'Hybrid search (pgvector + FTS + RRF) without LLM generation (used by MCP tool)' })
  search(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: RagSearchDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ragService.searchDocsOnly({
      courseId,
      query: dto.query,
      topK: dto.topK,
      user,
    });
  }

  @Get('history')
  @ApiOperation({ summary: 'Retrieve chat history for current user in this course (from MongoDB)' })
  history(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('sessionId') sessionId?: string,
  ) {
    return this.ragService.getHistory(courseId, user.id, sessionId);
  }
}
