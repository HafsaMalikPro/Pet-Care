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
  // Bounded request lifetimes: slow-loris and stuck uploads cannot hold sockets forever. keepAlive must exceed the
  // reverse proxy's upstream idle timeout so the proxy never reuses a socket the API just closed.
  const server = app.getHttpServer() as import('http').Server;
  server.requestTimeout = Number(process.env.HTTP_REQUEST_TIMEOUT_MS ?? 60_000);
  server.headersTimeout = Number(process.env.HTTP_HEADERS_TIMEOUT_MS ?? 20_000);
  server.keepAliveTimeout = Number(process.env.HTTP_KEEPALIVE_TIMEOUT_MS ?? 65_000);
  app.get(Logger).log(`PetCare API listening on http://localhost:${port} (docs: /api/docs)`);
}
void bootstrap();
