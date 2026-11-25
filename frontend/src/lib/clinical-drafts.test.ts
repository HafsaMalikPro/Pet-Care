import { beforeEach, describe, expect, it } from 'vitest';
import { clearClinicalDrafts, readDraft, removeDraft, writeDraft } from './clinical-drafts';

/** SEC-08: unsigned consultation notes never persist in localStorage and are cleared at sign-out. */
describe('clinical drafts', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  it('stores drafts per tab (sessionStorage), never in localStorage', () => {
    writeDraft('c1', { version: 2, notes: { subjective: 'limping' } });
    expect(readDraft<{ version: number }>('c1')?.version).toBe(2);
    expect(localStorage.length).toBe(0);
    removeDraft('c1');
    expect(readDraft('c1')).toBeNull();
  });

  it('clears every draft, including legacy localStorage copies, and nothing else', () => {
    writeDraft('c1', { v: 1 });
    localStorage.setItem('pc_consult_draft_old', '{"v":0}');
    localStorage.setItem('pc_clinic', 'keep-me');
    clearClinicalDrafts();
    expect(readDraft('c1')).toBeNull();
    expect(localStorage.getItem('pc_consult_draft_old')).toBeNull();
    expect(localStorage.getItem('pc_clinic')).toBe('keep-me');
  });
});
