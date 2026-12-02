import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { loadConfig } from './config/env.js';
import { setupSwagger } from './swagger.js';

/** Boots the API: validates configuration, wires logging and starts listening. */
async function bootstrap(): Promise<void> {
  // Validate before creating the app so a misconfiguration fails fast with a clear message.
  const config = loadConfig(process.env);

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // The API only ever sits behind Caddy, so the client IP comes from X-Forwarded-For.
    new FastifyAdapter({ trustProxy: true }),
    // Body parsing is configured by configureApp() (empty JSON bodies allowed).
    { bufferLogs: true, bodyParser: false },
  );
  app.useLogger(app.get(Logger));
  await configureApp(app);
  if (config.nodeEnv !== 'production') setupSwagger(app);
  app.enableShutdownHooks();

  await app.listen(config.port, '0.0.0.0');
}

void bootstrap();
