import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AiCallLog, AiCallLogSchema } from './schemas/ai-call-log.schema';
import { ChatMessage, ChatMessageSchema } from './schemas/chat-message.schema';
import { TelemetryService } from './telemetry.service';
import { TelemetryController } from './telemetry.controller';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AiCallLog.name, schema: AiCallLogSchema },
      { name: ChatMessage.name, schema: ChatMessageSchema },
    ]),
  ],
  controllers: [TelemetryController],
  providers: [TelemetryService],
  exports: [TelemetryService, MongooseModule],
})
export class TelemetryModule {}
