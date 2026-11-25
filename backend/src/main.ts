import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { setupApp } from './setup-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });
  app.useLogger(app.get(Logger));
  const config = app.get(ConfigService);
  setupApp(app, { swagger: config.get('app.env') !== 'production' || process.env.SWAGGER_IN_PRODUCTION === 'true' });
  const port = config.get<number>('app.port') ?? 4000;
  await app.listen(port);
  app.get(Logger).log(`PetCare API listening on http://localhost:${port} (docs: /api/docs)`);
}
void bootstrap();
