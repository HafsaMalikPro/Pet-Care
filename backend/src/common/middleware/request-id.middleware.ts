import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    // Registered before the body parsers (setup-app.ts) and again as Nest middleware: assign once.
    if ((req as Request & { id?: string }).id) return next();
    const incoming = req.headers['x-request-id'];
    (req as Request & { id: string }).id = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', String(req.id));
    next();
  }
}
