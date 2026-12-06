// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

/**
 * The CSP uses 'strict-dynamic' (src/lib/csp.ts): scripts created by already-trusted code run. Its XSS protection
 * therefore depends on our code never handing strings to APIs that turn markup into executable script. This guard
 * fails if such a sink appears in application code; route rich content through React rendering instead.
 */
const SINKS = /createContextualFragment|dangerouslySetInnerHTML|insertAdjacentHTML|document\.write|\.(inner|outer)HTML\s*=|new Function\s*\(|\beval\s*\(|setTimeout\(\s*['"`]|setInterval\(\s*['"`]/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|jsx?)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}

describe('no script-producing DOM sinks in application code', () => {
  it('finds none under src/', () => {
    const root = join(__dirname, '..');
    const hits = files(root).flatMap((f) => readFileSync(f, 'utf8').split('\n').map((l, i) => (SINKS.test(l) ? `${f.slice(root.length)}:${i + 1}: ${l.trim()}` : null)).filter(Boolean));
    expect(hits).toEqual([]);
  });
});
