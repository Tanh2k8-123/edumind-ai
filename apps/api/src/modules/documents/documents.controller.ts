import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@edumind/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';
import { CourseAccessGuard } from '../auth/guards/course-access.guard';
import { DocumentsService } from './documents.service';

@ApiTags('Documents')
@ApiBearerAuth()
@Controller('courses/:courseId/documents')
@UseGuards(CourseAccessGuard)
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post()
  @Roles(Role.LECTURER, Role.ADMIN)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 20 * 1024 * 1024 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({ summary: 'Upload a course document (PDF/DOCX/PPTX/MD/TXT) and enqueue async ingestion' })
  upload(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.documentsService.uploadDocument({
      courseId,
      uploadedBy: user.id,
      file,
    });
  }

  @Get()
  @ApiOperation({ summary: 'List documents and ingestion statuses for a course' })
  list(@Param('courseId', ParseUUIDPipe) courseId: string) {
    return this.documentsService.listDocuments(courseId);
  }

  @Delete(':documentId')
  @Roles(Role.LECTURER, Role.ADMIN)
  @ApiOperation({ summary: 'Delete a document and cascade-remove its vector chunks' })
  remove(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return this.documentsService.deleteDocument(courseId, documentId);
  }
}
