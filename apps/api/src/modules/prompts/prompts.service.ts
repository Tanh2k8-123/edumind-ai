import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { EduMindDb, promptVersions } from '@edumind/db';
import { PromptModelConfig } from '@edumind/shared';
import { PG_DB } from '../../infra/database/database.module';
import { RedisService } from '../../infra/redis/redis.service';

export interface ActivePrompt {
  id: string;
  key: string;
  version: number;
  systemPrompt: string;
  userTemplate: string;
  modelConfig: PromptModelConfig;
}

export interface CreatePromptVersionInput {
  key: string;
  description?: string;
  systemPrompt: string;
  userTemplate: string;
  modelConfig: PromptModelConfig;
  activate?: boolean;
  createdBy?: string;
}

@Injectable()
export class PromptsService {
  constructor(
    @Inject(PG_DB) private readonly db: EduMindDb,
    private readonly redis: RedisService,
  ) {}

  async getActivePrompt(key: string): Promise<ActivePrompt> {
    const cacheKey = `prompt:active:${key}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as ActivePrompt;
    }

    const [row] = await this.db
      .select()
      .from(promptVersions)
      .where(and(eq(promptVersions.key, key), eq(promptVersions.isActive, true)))
      .limit(1);

    if (!row) {
      throw new NotFoundException(`No active prompt version found for key "${key}"`);
    }

    const active: ActivePrompt = {
      id: row.id,
      key: row.key,
      version: row.version,
      systemPrompt: row.systemPrompt,
      userTemplate: row.userTemplate,
      modelConfig: row.modelConfig,
    };

    await this.redis.set(cacheKey, JSON.stringify(active), 120);
    return active;
  }

  async listVersions(key?: string) {
    if (key) {
      return this.db
        .select()
        .from(promptVersions)
        .where(eq(promptVersions.key, key))
        .orderBy(desc(promptVersions.version));
    }
    return this.db
      .select()
      .from(promptVersions)
      .orderBy(promptVersions.key, desc(promptVersions.version));
  }

  async createVersion(input: CreatePromptVersionInput) {
    const existing = await this.db
      .select({ version: promptVersions.version })
      .from(promptVersions)
      .where(eq(promptVersions.key, input.key))
      .orderBy(desc(promptVersions.version))
      .limit(1);

    const nextVersion = (existing[0]?.version ?? 0) + 1;

    if (input.activate) {
      await this.db
        .update(promptVersions)
        .set({ isActive: false })
        .where(eq(promptVersions.key, input.key));
    }

    const [created] = await this.db
      .insert(promptVersions)
      .values({
        key: input.key,
        version: nextVersion,
        description: input.description ?? '',
        systemPrompt: input.systemPrompt,
        userTemplate: input.userTemplate,
        modelConfig: input.modelConfig,
        isActive: Boolean(input.activate),
        createdBy: input.createdBy ?? null,
      })
      .returning();

    if (input.activate) {
      await this.redis.del(`prompt:active:${input.key}`);
    }
    return created;
  }

  async activateVersion(key: string, version: number) {
    const [target] = await this.db
      .select()
      .from(promptVersions)
      .where(and(eq(promptVersions.key, key), eq(promptVersions.version, version)))
      .limit(1);

    if (!target) {
      throw new NotFoundException(`Prompt ${key} v${version} not found`);
    }

    await this.db
      .update(promptVersions)
      .set({ isActive: false })
      .where(eq(promptVersions.key, key));

    const [activated] = await this.db
      .update(promptVersions)
      .set({ isActive: true })
      .where(eq(promptVersions.id, target.id))
      .returning();

    await this.redis.del(`prompt:active:${key}`);
    return activated;
  }

  /**
   * Single-pass template rendering.
   * Replaces {{var}} placeholders without recursively re-evaluating substituted user values,
   * preventing template injection if user text contains "{{otherVar}}".
   */
  renderTemplate(template: string, variables: Record<string, string>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (_match, varName: string) => {
      return Object.prototype.hasOwnProperty.call(variables, varName) ? variables[varName] : '';
    });
  }
}
