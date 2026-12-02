import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express, { Request, Response } from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';

let cachedExpressApp: express.Express | null = null;
let bootstrapPromise: Promise<express.Express> | null = null;

async function getExpressApp(): Promise<express.Express> {
  if (cachedExpressApp) return cachedExpressApp;
  if (bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    const server = express();
    const app = await NestFactory.create(AppModule, new ExpressAdapter(server), {
      bufferLogs: true,
    });

    app.useLogger(app.get(Logger));
    app.use(helmet());
    app.use(cookieParser());

    const corsOrigins = (
      process.env.CORS_ORIGINS ?? 'http://localhost:3000,https://edumind-ai-hazel.vercel.app'
    )
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);

    app.enableCors({
      origin: (
        origin: string | undefined,
        callback: (err: Error | null, allow?: boolean) => void,
      ) => {
        if (
          !origin ||
          corsOrigins.includes('*') ||
          corsOrigins.includes(origin) ||
          /^https:\/\/edumind-[a-z0-9-]+\.vercel\.app$/i.test(origin)
        ) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    });

    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    const swaggerConfig = new DocumentBuilder()
      .setTitle('EduMind AI — Applied-AI Learning Platform API')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);

    await app.init();
    cachedExpressApp = server;
    return server;
  })();

  return bootstrapPromise;
}

export default async function handler(req: Request, res: Response) {
  const app = await getExpressApp();
  return app(req, res);
}
