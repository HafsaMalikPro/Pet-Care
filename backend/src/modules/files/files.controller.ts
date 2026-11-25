import { Controller, Get, Param, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { createReadStream, promises as fs } from 'fs';
import { dirname } from 'path';
import { Public } from '../../common/decorators';
import { AppError, Errors } from '../../common/errors';
import { StorageService } from '../../infrastructure/storage/storage.service';

/**
 * Local-driver signed URL endpoints (development). With the S3 driver, clients use
 * presigned S3 URLs directly and these routes are unused. Access is granted only by
 * an HMAC-signed, expiring token; the storage key itself is never exposed.
 */
@ApiExcludeController()
@Controller('files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Public() @Get(':token')
  async download(@Param('token') token: string, @Query('download') download: string | undefined, @Res({ passthrough: true }) res: Response) {
    if (!this.storage.isLocal) throw Errors.notFound('File');
    const p = this.storage.verify(token, 'get');
    const path = this.storage.localPath(p.key);
    await fs.access(path).catch(() => { throw Errors.notFound('File'); });
    res.setHeader('Content-Type', p.mimeType ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${(p.fileName ?? 'file').replace(/[^\w.\- ]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Served files can never run script or be framed, even if a file's type were misdetected.
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    return new StreamableFile(createReadStream(path));
  }

  @Public() @Put(':token')
  async upload(@Param('token') token: string, @Req() req: Request) {
    if (!this.storage.isLocal) throw Errors.notFound('File');
    const p = this.storage.verify(token, 'put');
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError('EMPTY_UPLOAD', 'Upload body is empty', 400);
    if (p.maxBytes && body.length > p.maxBytes) throw new AppError('FILE_TOO_LARGE', 'File exceeds the allowed size', 413);
    const path = this.storage.localPath(p.key);
    await fs.mkdir(dirname(path), { recursive: true });
    await fs.writeFile(path, body);
    return { uploaded: true, size: body.length };
  }
}
