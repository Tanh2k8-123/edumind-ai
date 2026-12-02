import { Module } from '@nestjs/common';
import { PromptsModule } from '../prompts/prompts.module';
import { EarlyWarningController } from './early-warning.controller';
import { EarlyWarningService } from './early-warning.service';

@Module({
  imports: [PromptsModule],
  controllers: [EarlyWarningController],
  providers: [EarlyWarningService],
  exports: [EarlyWarningService],
})
export class EarlyWarningModule {}
