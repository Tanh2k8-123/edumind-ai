import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as dbSchema from '@edumind/db';
import { createDbClient, EduMindDb } from '@edumind/db';
import { Pool } from 'pg';

export const PG_DB = Symbol('PG_DB');
export const PG_POOL = Symbol('PG_POOL');

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Pool => {
        const url = config.get<string>(
          'DATABASE_URL',
          'postgresql://edumind:edumind_dev_pass@localhost:5432/edumind',
        );
        return createDbClient(url).pool;
      },
    },
    {
      provide: PG_DB,
      inject: [PG_POOL],
      useFactory: (pool: Pool): EduMindDb => {
        return drizzle(pool, { schema: dbSchema }) as unknown as EduMindDb;
      },
    },
  ],
  exports: [PG_DB, PG_POOL],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.end().catch(() => undefined);
  }
}
