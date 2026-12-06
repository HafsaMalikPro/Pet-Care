import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class PaginationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  pageSize: number = 20;

  @ApiPropertyOptional({ description: 'Free-text search', maxLength: 200 })
  @IsOptional() @IsString() @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional() @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  [extra: string]: unknown;
}

/** Marker class so the response interceptor emits { data, meta } instead of wrapping again. */
export class Paginated<T> {
  constructor(
    public readonly data: T[],
    public readonly meta: PageMeta,
  ) {}
}

/** `extra` adds list-level facts (facets, totals) to `meta`, keeping the `{ data, meta }` envelope. */
export function paginate<T>(data: T[], total: number, q: { page: number; pageSize: number }, extra?: Record<string, unknown>): Paginated<T> {
  return new Paginated(data, { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)), ...extra });
}

export function skipTake(q: { page: number; pageSize: number }) {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

/**
 * Keyset ("cursor") pagination for large, append-heavy lists ordered by (createdAt desc, id desc) (PERF-03). Unlike
 * offset paging, a deep page costs the same as the first. The cursor is opaque to clients (base64url of
 * "<ISO time>|<uuid>") and strictly validated. In cursor mode the total is not counted: `meta.total` is -1.
 */
const CURSOR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function encodeCursor(at: Date, id: string): string {
  return Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
}
export function decodeCursor(cursor: string): { at: Date; id: string } {
  const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const at = new Date(iso ?? '');
  if (!id || !CURSOR_UUID.test(id) || Number.isNaN(at.getTime()) || cursor.length > 200) throw new BadRequestException({ code: 'INVALID_CURSOR', message: 'Invalid pagination cursor' });
  return { at, id };
}
/** Rows strictly after the cursor in (createdAt desc, id desc) order. */
export function afterCursor(c: { at: Date; id: string }) {
  return { OR: [{ createdAt: { lt: c.at } }, { createdAt: c.at, id: { lt: c.id } }] };
}
/** Fetch pageSize + 1 rows; this trims the extra row and returns the next cursor (null on the last page). */
export function cursorPage<T extends { createdAt: Date; id: string }>(rows: T[], pageSize: number): Paginated<T> {
  const more = rows.length > pageSize;
  const data = more ? rows.slice(0, pageSize) : rows;
  const last = data[data.length - 1];
  return new Paginated(data, { page: 0, pageSize, total: -1, totalPages: -1, nextCursor: more && last ? encodeCursor(last.createdAt, last.id) : null });
}

/**
 * Cursor for the page after an offset page, so a client can switch to keyset paging from page 1 (offset pages must
 * be ordered by (createdAt desc, id desc) for the cursor to continue exactly where the page ended).
 */
export function nextCursorAfter<T extends { createdAt: Date; id: string }>(rows: T[], total: number, q: { page: number; pageSize: number }): string | null {
  const last = rows[rows.length - 1];
  return last && rows.length === q.pageSize && q.page * q.pageSize < total ? encodeCursor(last.createdAt, last.id) : null;
}
