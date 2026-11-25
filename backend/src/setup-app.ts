import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { applyOperationSummaries } from './swagger/operation-summaries';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';

/** Shared HTTP setup for main.ts and the integration-test harness. */
export function setupApp(app: INestApplication, opts: { swagger?: boolean } = {}) {
  const config = app.get(ConfigService);
  const http = app.getHttpAdapter().getInstance() as express.Express;
  // Number of reverse proxies in front of the API (Nginx / load balancer). Client IPs (rate limits, lockout, audit)
  // come from X-Forwarded-For only for these hops. Default 0: without a declared proxy the header is ignored, so it
  // cannot be spoofed to evade per-IP limits (SEC-19). Production must set it explicitly (env.validation.ts).
  const hops = Number.parseInt(process.env.TRUST_PROXY ?? '0', 10);
  http.set('trust proxy', Number.isFinite(hops) && hops > 0 ? hops : false);
  http.disable('x-powered-by');

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' }, contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'] } } }));
  // Request IDs first, so even body-parser errors (malformed JSON, oversized bodies) carry one (SEC-16).
  const requestId = new RequestIdMiddleware();
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => requestId.use(req, res, next));
  app.use(cookieParser());
  // Raw bodies: signed local uploads (checksum verification needs the exact bytes).
  app.use('/api/v1/files', express.raw({ type: () => true, limit: config.get<number>('storage.maxUploadBytes') ?? 25 * 1024 * 1024 }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.enableCors({ origin: config.get<string[]>('app.corsOrigins'), credentials: true, allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Clinic-Id', 'Idempotency-Key', 'X-Request-Id'] });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
  app.enableShutdownHooks();

  if (opts.swagger) {
    SwaggerModule.setup('api/docs', app, buildOpenApiDocument(app), { jsonDocumentUrl: 'api/docs-json', swaggerOptions: { persistAuthorization: true, tagsSorter: 'alpha' } });
  }
}

/** The OpenAPI document served at /api/docs-json, with a summary on every operation (see operation-summaries.ts). */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const doc = new DocumentBuilder()
    .setTitle('PetCare API')
    .setDescription('PetCare REST API: pet health records, veterinary clinic management, appointments, EMR, prescriptions, laboratory, billing and household care. All responses use { data } / { data, meta } envelopes; errors use { error: { code, message, details, requestId } }.')
    .setVersion('1.0.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .addCookieAuth('pc_at', { type: 'apiKey', in: 'cookie', name: 'pc_at' }, 'cookie')
    .addGlobalParameters({ name: 'X-Request-Id', in: 'header', required: false, schema: { type: 'string' } })
    .addSecurityRequirements('bearer')
    .build();
  const document = SwaggerModule.createDocument(app, doc);
  applyOperationSummaries(document);
  return document;
}
