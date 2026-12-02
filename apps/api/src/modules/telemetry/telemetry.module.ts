import { DynamicModule, Global, Module } from '@nestjs/common';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { AiCallLog, AiCallLogSchema } from './schemas/ai-call-log.schema';
import { ChatMessage, ChatMessageSchema } from './schemas/chat-message.schema';
import { TelemetryService } from './telemetry.service';
import { TelemetryController } from './telemetry.controller';

function createInMemoryModel() {
  const docs: Array<Record<string, unknown>> = [];
  return {
    create: async (doc: Record<string, unknown>) => {
      const entry = { ...doc, createdAt: new Date() };
      docs.push(entry);
      return entry;
    },
    insertMany: async (items: Array<Record<string, unknown>>) => {
      const entries = items.map((d) => ({ ...d, createdAt: new Date() }));
      docs.push(...entries);
      return entries;
    },
    find: (filter: Record<string, unknown> = {}) => {
      const matched = docs.filter((d) =>
        Object.entries(filter).every(([k, v]) => d[k] === v),
      );
      return {
        sort: () => ({
          limit: (n: number) => ({
            lean: async () => matched.slice(-n),
          }),
        }),
      };
    },
    aggregate: async () => [],
  };
}

@Global()
@Module({})
export class TelemetryModule {
  static register(): DynamicModule {
    const hasMongo = Boolean(process.env.MONGODB_URI?.trim());

    if (hasMongo) {
      return {
        module: TelemetryModule,
        imports: [
          MongooseModule.forFeature([
            { name: AiCallLog.name, schema: AiCallLogSchema },
            { name: ChatMessage.name, schema: ChatMessageSchema },
          ]),
        ],
        controllers: [TelemetryController],
        providers: [TelemetryService],
        exports: [TelemetryService, MongooseModule],
      };
    }

    const aiLogModel = createInMemoryModel();
    const chatMsgModel = createInMemoryModel();
    const aiLogToken = getModelToken(AiCallLog.name);
    const chatMsgToken = getModelToken(ChatMessage.name);

    return {
      module: TelemetryModule,
      controllers: [TelemetryController],
      providers: [
        { provide: aiLogToken, useValue: aiLogModel },
        { provide: chatMsgToken, useValue: chatMsgModel },
        TelemetryService,
      ],
      exports: [TelemetryService, aiLogToken, chatMsgToken],
    };
  }
}
