export interface KnownEmailProfileHint {
  name: string;
  avatar?: string;
  avatarColor?: string;
  updatedAtMs: number;
}

const STORAGE_KEY = 'cwf_email_profile_hints_v1';

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function rememberProfileForEmail(
  email: string | null | undefined,
  hint: { name?: string | null; avatar?: string | null; avatarColor?: string | null }
): void {
  if (typeof window === 'undefined' || !email) return;
  const key = normalizeEmail(email);
  const cleanName = (hint.name || '').trim();
  if (!key || !cleanName) return;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const map: Record<string, KnownEmailProfileHint> = raw ? JSON.parse(raw) : {};
    map[key] = {
      name: cleanName.slice(0, 60),
      avatar: hint.avatar || undefined,
      avatarColor: hint.avatarColor || undefined,
      updatedAtMs: Date.now(),
    };
    // Cap stored entries to 20 most recent
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAtMs || 0) - (a[1]?.updatedAtMs || 0))
      .slice(0, 20);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getKnownProfileForEmail(
  email: string | null | undefined
): KnownEmailProfileHint | null {
  if (typeof window === 'undefined' || !email) return null;
  const key = normalizeEmail(email);
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const map: Record<string, KnownEmailProfileHint> = JSON.parse(raw);
    const found = map[key];
    return found && found.name ? found : null;
  } catch {
    return null;
  }
}
