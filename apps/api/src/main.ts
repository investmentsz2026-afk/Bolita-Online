import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import express, { Express } from 'express';
import { AppModule } from './app.module';
import { maskDatabaseUrl, requireDatabaseEnv } from './config/env';

let server: Express;

export async function createServer(): Promise<Express> {
  let dbConfig: { databaseUrl: string; directUrl: string } | undefined;
  try {
    dbConfig = requireDatabaseEnv();
  } catch (err: any) {
    console.error(err?.message || err);
  }

  const expressApp = express();
  expressApp.use(cookieParser());

  const adapter = new ExpressAdapter(expressApp);
  const app = await NestFactory.create(AppModule, adapter);

  app.setGlobalPrefix('api');

  const allowedOrigins = (
    process.env.CORS_ORIGIN ||
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(null, true);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'X-CSRF-Token',
      'X-Requested-With',
      'Accept',
    ],
  });

  await app.init();
  return expressApp;
}

// Handler exportado como default para Vercel Serverless Functions / Services
export default async function handler(req: any, res: any) {
  if (!server) {
    server = await createServer();
  }
  return server(req, res);
}

// En ejecución local directa (npm run dev / node dist/main)
if (!process.env.VERCEL) {
  createServer()
    .then((expressApp) => {
      const port = Number(process.env.API_PORT || 4000);
      expressApp.listen(port, '0.0.0.0', () => {
        console.log(
          `API de Bolita Online escuchando en http://localhost:${port}/api`,
        );
      });
    })
    .catch((err) => {
      console.error('Error al iniciar servidor NestJS:', err);
    });
}
