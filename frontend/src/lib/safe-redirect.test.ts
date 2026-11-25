import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-redirect';

describe('safeNext (open-redirect protection)', () => {
  it('keeps same-site relative paths including query and hash', () => {
    expect(safeNext('/pets/123?tab=records#top')).toBe('/pets/123?tab=records#top');
    expect(safeNext('/appointments/new')).toBe('/appointments/new');
  });
  it.each(['//evil.example', '/\\evil.example', '/%2F%2Fevil.example', '%2F%2Fevil.example', 'https://evil.example', 'javascript:alert(1)', 'evil.example', '/%5Cevil.example', '\\\\evil.example'])('rejects %s', (v) => {
    expect(safeNext(v)).toBeNull();
    expect(safeNext(v, '/dashboard')).toBe('/dashboard');
  });
  it('rejects malformed encodings and empty values', () => {
    expect(safeNext('/%E0%A4%A', '/x')).toBe('/x');
    expect(safeNext('', '/x')).toBe('/x');
    expect(safeNext(null)).toBeNull();
  });
});
