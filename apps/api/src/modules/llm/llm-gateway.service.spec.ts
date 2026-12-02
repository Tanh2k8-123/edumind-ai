import { z } from 'zod';
import { AiFeature } from '@edumind/shared';
import { LlmGatewayService } from './llm-gateway.service';
import { LlmProvider } from './llm-provider.interface';

describe('LlmGatewayService', () => {
  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
  };
  const mockTelemetry = {
    recordAiCall: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockRedis.get.mockResolvedValue(null);
  });

  it('retries and succeeds when LLM returns invalid JSON on first attempt', async () => {
    let calls = 0;
    const flakyProvider: LlmProvider = {
      providerName: 'mock',
      generateText: jest.fn().mockImplementation(async () => {
        calls += 1;
        return {
          text: calls === 1 ? 'NOT VALID JSON' : '{"score": 88, "reason": "ok"}',
          model: 'mock-llm',
          inputTokens: 10,
          outputTokens: 10,
        };
      }),
      streamText: jest.fn(),
      embedBatch: jest.fn(),
    };

    const gateway = new LlmGatewayService(
      flakyProvider,
      mockRedis as never,
      mockTelemetry as never,
    );
    const schema = z.object({ score: z.number(), reason: z.string() });

    const { data } = await gateway.generateStructured(
      { systemPrompt: 'sys', userPrompt: 'usr' },
      schema,
      { userId: 'u1', feature: AiFeature.EARLY_WARNING },
    );

    expect(data).toEqual({ score: 88, reason: 'ok' });
    expect(calls).toBe(2);
    expect(mockTelemetry.recordAiCall).toHaveBeenCalledTimes(2);
  });

  it('returns cached result without invoking provider on cache hit', async () => {
    mockRedis.get.mockResolvedValueOnce(
      JSON.stringify({ text: 'cached answer', model: 'mock-llm', inputTokens: 5, outputTokens: 5 }),
    );
    const provider: LlmProvider = {
      providerName: 'mock',
      generateText: jest.fn(),
      streamText: jest.fn(),
      embedBatch: jest.fn(),
    };

    const gateway = new LlmGatewayService(provider, mockRedis as never, mockTelemetry as never);
    const res = await gateway.generateText(
      { systemPrompt: 'sys', userPrompt: 'hello' },
      { userId: 'u1', feature: AiFeature.RAG_CHAT, cacheTtlSeconds: 60 },
    );

    expect(res.cached).toBe(true);
    expect(res.text).toBe('cached answer');
    expect(provider.generateText).not.toHaveBeenCalled();
  });
});
