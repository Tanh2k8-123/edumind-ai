import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LLM_PROVIDER, LlmProvider } from './llm-provider.interface';
import { GeminiProvider } from './providers/gemini.provider';
import { OpenAiProvider } from './providers/openai.provider';
import { MockLlmProvider } from './providers/mock.provider';
import { LlmGatewayService } from './llm-gateway.service';

@Global()
@Module({
  providers: [
    {
      provide: LLM_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): LlmProvider => {
        const logger = new Logger('LlmModule');
        const mode = config.get<string>('LLM_PROVIDER', 'gemini').toLowerCase();

        if (mode === 'openai') {
          const apiKey = config.get<string>('OPENAI_API_KEY', '');
          if (apiKey) {
            logger.log('Using OpenAiProvider');
            return new OpenAiProvider(apiKey);
          }
          logger.warn('OPENAI_API_KEY missing -> falling back to MockLlmProvider');
          return new MockLlmProvider();
        }

        if (mode === 'gemini') {
          const apiKey = config.get<string>('GEMINI_API_KEY', '');
          if (apiKey && !apiKey.startsWith('your-')) {
            const chatModel = config.get<string>('GEMINI_CHAT_MODEL', 'gemini-2.5-flash');
            const embedModel = config.get<string>('GEMINI_EMBED_MODEL', 'text-embedding-004');
            logger.log(`Using GeminiProvider (${chatModel}, ${embedModel})`);
            return new GeminiProvider(apiKey, chatModel, embedModel);
          }
          logger.warn('GEMINI_API_KEY not set -> falling back to MockLlmProvider for local dev');
          return new MockLlmProvider();
        }

        logger.log('Using MockLlmProvider');
        return new MockLlmProvider();
      },
    },
    LlmGatewayService,
  ],
  exports: [LLM_PROVIDER, LlmGatewayService],
})
export class LlmModule {}
