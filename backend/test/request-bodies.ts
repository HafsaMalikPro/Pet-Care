import { getMetadataStorage } from 'class-validator';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { defaultMetadataStorage } = require('class-transformer/cjs/storage') as typeof import('class-transformer/types/storage');
import { randomUUID } from 'crypto';

/**
 * Builds a request body that passes a DTO's class-validator rules, from the DTO's own validation metadata.
 * Used by the authorization sweep so a denied request is denied by authorization, not by body validation.
 * Only required properties are filled (optional ones are omitted); nested DTOs are built recursively.
 */
type Meta = { propertyName: string; name?: string; type: string; constraints?: unknown[]; each?: boolean };

const STRING_CANDIDATES = ['08:00', '2027-01-15', 'GB', 'GBP', 'Test value', 'test-slug', 'ABC_DEF', 'a'.repeat(64), 'Sup3rSecretPass!x'];
let seq = 0;

function metas(cls: object): Meta[] {
  return getMetadataStorage().getTargetValidationMetadatas(cls as never, '', true, false) as unknown as Meta[];
}

function nestedType(cls: object, prop: string): object | undefined {
  const t = defaultMetadataStorage.findTypeMetadata(cls as never, prop);
  const fn = t?.typeFunction as (() => object) | undefined;
  return fn ? fn() : undefined;
}

function valueFor(cls: object, prop: string, rules: Meta[]): unknown {
  const byName = new Map(rules.map((r) => [r.name ?? r.type, r]));
  const has = (n: string) => byName.has(n);
  const c = (n: string) => byName.get(n)?.constraints ?? [];
  const isArray = has('isArray') || rules.some((r) => r.each);
  const one = (): unknown => {
    if (rules.some((r) => r.type === 'nestedValidation')) {
      const t = nestedType(cls, prop);
      return t ? synthesizeBody(t) : {};
    }
    if (has('isEnum')) return Object.values(c('isEnum')[0] as Record<string, string>)[0];
    if (has('isIn')) return (c('isIn')[0] as unknown[])[0];
    if (has('equals')) return c('equals')[0];
    if (has('isBoolean')) return true;
    if (has('isUUID')) return randomUUID();
    if (has('isEmail')) return `sweep.${Date.now()}.${seq++}@test.petcare.local`;
    if (has('isUrl')) return 'https://example.com/x';
    if (has('isDateString') || has('isIso8601')) return new Date(Date.now() + 86_400_000).toISOString();
    if (has('isLatitude')) return 51.5;
    if (has('isLongitude')) return -0.1;
    if (has('isInt') || has('isNumber') || has('isPositive') || has('min') || has('max')) {
      const min = has('min') ? Number(c('min')[0]) : has('isPositive') ? 1 : 1;
      const max = has('max') ? Number(c('max')[0]) : min + 10;
      return Math.min(Math.max(1, min), max);
    }
    if (has('matches')) {
      const re = c('matches')[0] as RegExp;
      return STRING_CANDIDATES.find((s) => re.test(s)) ?? 'Test value';
    }
    // strings (with length limits)
    const minLen = Number((has('length') ? c('length')[0] : undefined) ?? (has('minLength') ? c('minLength')[0] : 1));
    const base = 'Test value';
    return minLen > base.length ? base.padEnd(minLen, 'x') : base;
  };
  if (!isArray) return one();
  const min = has('arrayMinSize') ? Number(c('arrayMinSize')[0]) : 1;
  return Array.from({ length: Math.max(1, min) }, one);
}

export function synthesizeBody(cls: object | undefined): Record<string, unknown> {
  if (!cls || typeof cls !== 'function') return {};
  const grouped = new Map<string, Meta[]>();
  for (const m of metas(cls)) grouped.set(m.propertyName, [...(grouped.get(m.propertyName) ?? []), m]);
  const body: Record<string, unknown> = {};
  for (const [prop, rules] of grouped) {
    if (rules.some((r) => r.type === 'conditionalValidation')) continue; // @IsOptional / @ValidateIf
    body[prop] = valueFor(cls, prop, rules);
  }
  return body;
}
