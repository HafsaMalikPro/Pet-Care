import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Guard (BUG-09 and its follow-up): inside a transaction, code must use the transaction client. A query on the
 * shared client there needs a second pooled connection while the transaction holds one; under contention every
 * connection ends up held by a waiting transaction and the API stalls. This static check covers direct use in
 * `$transaction(async (tx) => …)` callbacks and in methods that receive `tx`, including passing the shared client
 * to a helper. It cannot see an indirect call to another method that uses the shared client.
 */
const SRC = join(__dirname, '../../src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : []; });

function bodyFrom(s: string, open: number): string {
  let depth = 1, i = open + 1;
  while (depth && i < s.length) { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; }
  return s.slice(open + 1, i - 1);
}

describe('transactions use the transaction client', () => {
  it('no shared-client queries inside transaction bodies or tx-taking methods', () => {
    const offenders: string[] = [];
    for (const f of files(SRC)) {
      const s = readFileSync(f, 'utf8');
      const blocks: { at: number; body: string }[] = [];
      for (const m of s.matchAll(/\$transaction\(\s*async\s*\(\s*\w+[^)]*\)\s*=>\s*\{/g)) blocks.push({ at: m.index!, body: bodyFrom(s, m.index! + m[0].length - 1) });
      for (const m of s.matchAll(/\n\s*(?:private |public |protected )?(?:async )?\w+\s*(?:<[^>]*>)?\(([^)]*\b\w+\s*:\s*(?:Tx|Prisma\.TransactionClient)\b[^)]*)\)[^{;]*\{/g)) blocks.push({ at: m.index!, body: bodyFrom(s, m.index! + m[0].length - 1) });
      for (const b of blocks) {
        const hit = b.body.match(/this\.prisma\.\w+|\(\s*this\.prisma\s*[,)]/);
        if (hit) offenders.push(`${f.replace(SRC, 'src')}:${s.slice(0, b.at).split('\n').length + 1} ${hit[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
