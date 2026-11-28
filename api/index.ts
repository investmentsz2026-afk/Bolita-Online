import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import type { Request, Response } from 'express';
import { AppModule } from '../apps/api/dist/app.module';

let cachedExpressHandler: ((req: Request, res: Response) => void) | null = null;

async function bootstrapVercelApp() {
  if (cachedExpressHandler) {
    return cachedExpressHandler;
  }

  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  app.setGlobalPrefix('api');
  app.use(cookieParser());

  const corsOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins.length > 0 ? corsOrigins : true,
    credentials: true,
  });

  await app.init();
  const expressInstance = app.getHttpAdapter().getInstance();
  cachedExpressHandler = expressInstance;
  return expressInstance;
}

export default async function handler(req: Request, res: Response) {
  const expressHandler = await bootstrapVercelApp();
  return expressHandler(req, res);
}
