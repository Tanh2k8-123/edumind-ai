import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsObject, IsOptional, IsString, MinLength } from 'class-validator';
import { PromptModelConfig, Role } from '@edumind/shared';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../../common/interfaces/jwt-payload.interface';
import { PromptsService } from './prompts.service';

class CreatePromptDto {
  @ApiProperty({ example: 'rag_tutor' })
  @IsString()
  @MinLength(2)
  key: string;

  @ApiProperty({ example: 'Stricter citation prompt v2' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  systemPrompt: string;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  userTemplate: string;

  @ApiProperty()
  @IsObject()
  modelConfig: PromptModelConfig;

  @ApiProperty({ default: false })
  @IsOptional()
  @IsBoolean()
  activate?: boolean;
}

@ApiTags('Prompts')
@ApiBearerAuth()
@Controller('prompts')
export class PromptsController {
  constructor(private readonly promptsService: PromptsService) {}

  @Get()
  @Roles(Role.ADMIN, Role.LECTURER)
  @ApiOperation({ summary: 'List prompt versions (optionally filtered by key)' })
  list(@Query('key') key?: string) {
    return this.promptsService.listVersions(key);
  }

  @Post()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create a new immutable prompt version (Admin only)' })
  create(@Body() dto: CreatePromptDto, @CurrentUser() user: AuthenticatedUser) {
    return this.promptsService.createVersion({
      ...dto,
      createdBy: user.id,
    });
  }

  @Post(':key/versions/:version/activate')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Activate or rollback to a specific prompt version (Admin only)' })
  activate(@Param('key') key: string, @Param('version', ParseIntPipe) version: number) {
    return this.promptsService.activateVersion(key, version);
  }
}
