import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { Citation } from '@edumind/shared';

export type ChatMessageDocument = HydratedDocument<ChatMessage>;

@Schema({ collection: 'chat_messages', timestamps: { createdAt: true, updatedAt: false } })
export class ChatMessage {
  @Prop({ required: true, index: true })
  sessionId: string;

  @Prop({ required: true, index: true })
  courseId: string;

  @Prop({ required: true, index: true })
  userId: string;

  @Prop({ required: true, enum: ['user', 'assistant'] })
  role: 'user' | 'assistant';

  @Prop({ required: true })
  content: string;

  @Prop({ type: Array, default: [] })
  citations: Citation[];

  @Prop()
  promptVersion?: number;

  @Prop({ type: [String], default: [] })
  guardrailFlags: string[];
}

export const ChatMessageSchema = SchemaFactory.createForClass(ChatMessage);
ChatMessageSchema.index({ sessionId: 1, createdAt: 1 });
