import { Module } from '@nestjs/common';
import { PromptsModule } from '../prompts/prompts.module';
import { HybridRetrieverService } from './hybrid-retriever.service';
import { RagController } from './rag.controller';
import { RagService } from './rag.service';

@Module({
  imports: [PromptsModule],
  controllers: [RagController],
  providers: [HybridRetrieverService, RagService],
  exports: [HybridRetrieverService, RagService],
})
export class RagModule {}
