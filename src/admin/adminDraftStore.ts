/**
 * Preserves unsaved Admin form drafts across view/Back navigation so switching
 * boxes or opening option details never silently discards Admin work.
 */
const MEMORY_DRAFTS = new Map<string, unknown>();
const STORAGE_PREFIX = 'nx_admin_draft_v1_';

export function saveAdminDraft<T>(key: string, value: T): void {
  if (!key) return;
  MEMORY_DRAFTS.set(key, value);
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // Ignore storage quota / restricted iframe contexts
  }
}

export function loadAdminDraft<T>(key: string): T | null {
  if (!key) return null;
  if (MEMORY_DRAFTS.has(key)) {
    return MEMORY_DRAFTS.get(key) as T;
  }
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    MEMORY_DRAFTS.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function clearAdminDraft(key: string): void {
  if (!key) return;
  MEMORY_DRAFTS.delete(key);
  try {
    sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {
    // Ignore
  }
}
