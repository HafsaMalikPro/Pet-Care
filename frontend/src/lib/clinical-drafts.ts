/**
 * Unsigned consultation notes are clinical data. Drafts live in sessionStorage (per tab, gone when the tab closes),
 * never in localStorage, and every draft is cleared on sign-out, so the next person at a shared clinic workstation
 * cannot read them (SEC-08). Drafts survive a reload within the same tab, which is what they are for.
 */
const PREFIX = 'pc_consult_draft_';

export const draftKey = (consultationId: string) => `${PREFIX}${consultationId}`;

function store(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; }
}

export function readDraft<T>(consultationId: string): T | null {
  try { return JSON.parse(store()?.getItem(draftKey(consultationId)) ?? 'null') as T | null; } catch { return null; }
}

export function writeDraft(consultationId: string, value: unknown) {
  try { store()?.setItem(draftKey(consultationId), JSON.stringify(value)); } catch { /* storage full or unavailable */ }
}

export function removeDraft(consultationId: string) {
  try { store()?.removeItem(draftKey(consultationId)); } catch { /* ignore */ }
}

/** Removes every consultation draft from sessionStorage and any legacy copies in localStorage. */
export function clearClinicalDrafts() {
  for (const s of [() => window.sessionStorage, () => window.localStorage]) {
    try {
      const storage = s();
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k?.startsWith(PREFIX)) keys.push(k); }
      for (const k of keys) storage.removeItem(k);
    } catch { /* storage unavailable */ }
  }
}
