import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { maskDatabaseUrl, requireDatabaseEnv } from './config/env';

async function bootstrap() {
  let dbConfig: { databaseUrl: string; directUrl: string };
  try {
    dbConfig = requireDatabaseEnv();
  } catch (err: any) {
    console.error(err?.message || err);
    process.exit(1);
  }

  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api');
  app.use(cookieParser());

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
        callback(new Error(`Origen no permitido por CORS: ${origin}`));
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

  const port = Number(process.env.API_PORT || 4000);
  await app.listen(port, '0.0.0.0');
  console.log(
    `API de Bolita Online escuchando en http://localhost:${port}/api (Base de datos: ${maskDatabaseUrl(dbConfig.databaseUrl)})`,
  );
}

bootstrap();
