import fs from 'node:fs';
import type express from 'express';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';
import { isAuthorizedAdmin } from './serverBilling.ts';
import { resolveCallerAdminHierarchy } from './serverAdminHierarchy.ts';
import type {
  AdminCategoryDefinitionOverride,
  AdminCategoryHubConfig,
  DynamicIconName,
} from './src/types.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const STORE_FILE = getServerDataFilePath('.admin-category-hub.json', __dirname);

const ALLOWED_ICON_NAMES = new Set<DynamicIconName>([
  'Sparkles',
  'Zap',
  'Compass',
  'Bell',
  'Gift',
  'Shield',
  'Globe',
  'Star',
  'Rocket',
  'MessageCircle',
  'BookOpen',
  'HelpCircle',
  'Headphones',
  'Layers',
  'Heart',
  'Megaphone',
  'Link2',
  'Flame',
]);

export const DEFAULT_ADMIN_CATEGORY_HUB_CONFIG: AdminCategoryHubConfig = {
  categoryOverrides: {},
  customCategories: [],
  optionCategoryMap: {},
  updatedAtMs: 0,
  updatedByUid: '',
};

let cachedHubConfig: AdminCategoryHubConfig | null = null;

function sanitizeIconName(raw: unknown): DynamicIconName {
  const s = String(raw || '').trim() as DynamicIconName;
  return ALLOWED_ICON_NAMES.has(s) ? s : 'Layers';
}

function sanitizeCategoryDef(
  raw: Partial<AdminCategoryDefinitionOverride> | undefined,
  fallbackId?: string
): AdminCategoryDefinitionOverride | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || fallbackId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  if (!id) return null;
  const name = String(raw.name || '').trim().slice(0, 48);
  if (!name) return null;
  const description = String(raw.description || '').trim().slice(0, 220);
  const iconName = sanitizeIconName(raw.iconName);
  const orderIndex = Number.isFinite(Number(raw.orderIndex)) ? Math.round(Number(raw.orderIndex)) : undefined;
  return {
    id,
    name,
    description,
    iconName,
    isCustom: Boolean(raw.isCustom),
    ...(orderIndex !== undefined ? { orderIndex } : {}),
  };
}

export function normalizeAdminCategoryHubConfig(
  raw?: Partial<AdminCategoryHubConfig> | null
): AdminCategoryHubConfig {
  const overrides: Record<string, AdminCategoryDefinitionOverride> = {};
  if (raw?.categoryOverrides && typeof raw.categoryOverrides === 'object') {
    for (const [k, v] of Object.entries(raw.categoryOverrides).slice(0, 80)) {
      const clean = sanitizeCategoryDef(v, k);
      if (clean) {
        overrides[clean.id] = clean;
      }
    }
  }

  const customMap = new Map<string, AdminCategoryDefinitionOverride>();
  if (Array.isArray(raw?.customCategories)) {
    for (const item of raw.customCategories.slice(0, 40)) {
      const clean = sanitizeCategoryDef({ ...item, isCustom: true });
      if (clean) {
        customMap.set(clean.id, { ...clean, isCustom: true });
      }
    }
  }

  const optionCategoryMap: Record<string, string> = {};
  if (raw?.optionCategoryMap && typeof raw.optionCategoryMap === 'object') {
    for (const [optId, catId] of Object.entries(raw.optionCategoryMap).slice(0, 600)) {
      const cleanOpt = String(optId || '').trim().slice(0, 120);
      const cleanCat = String(catId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      if (cleanOpt && cleanCat) {
        optionCategoryMap[cleanOpt] = cleanCat;
      }
    }
  }

  return {
    categoryOverrides: overrides,
    customCategories: Array.from(customMap.values()),
    optionCategoryMap,
    updatedAtMs: typeof raw?.updatedAtMs === 'number' && raw.updatedAtMs > 0 ? raw.updatedAtMs : Date.now(),
    updatedByUid: String(raw?.updatedByUid || '').trim().slice(0, 128),
  };
}

function loadFromDisk(): AdminCategoryHubConfig {
  if (cachedHubConfig) return cachedHubConfig;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AdminCategoryHubConfig>;
      cachedHubConfig = normalizeAdminCategoryHubConfig(parsed);
      return cachedHubConfig;
    }
  } catch {
    // fallback to defaults
  }
  cachedHubConfig = { ...DEFAULT_ADMIN_CATEGORY_HUB_CONFIG };
  return cachedHubConfig;
}

function saveToDisk(config: AdminCategoryHubConfig): void {
  cachedHubConfig = config;
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
  } catch {
    // Ignore read-only filesystem errors
  }
}

function fromFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return String(val.stringValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = (val.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
    return arr.map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in val) {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFirestoreValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function hydrateFromFirestore(idToken?: string): Promise<AdminCategoryHubConfig> {
  const local = loadFromDisk();
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return local;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const token = saToken || idToken || '';
  if (!token) return local;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/app_config/admin_category_hub`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    if (!res.ok) return local;
    const json = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!json.fields) return local;
    const decoded: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      decoded[k] = fromFirestoreValue(v);
    }
    const normalized = normalizeAdminCategoryHubConfig(decoded as Partial<AdminCategoryHubConfig>);
    saveToDisk(normalized);
    return normalized;
  } catch {
    return local;
  } finally {
    clearTimeout(timer);
  }
}

async function persistToFirestore(
  config: AdminCategoryHubConfig,
  idToken?: string
): Promise<boolean> {
  const cfg = readFirebaseAppletConfig(__dirname);
  if (!cfg.projectId) return false;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const saToken = await getOptionalServiceAccountAccessToken().catch(() => '');
  const token = saToken || idToken || '';
  if (!token) return false;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/app_config/admin_category_hub`;
  const payload = config as unknown as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function registerAdminCategoryHubRoutes(app: express.Application): void {
  app.get('/api/admin/category-hub', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }
      const config = await hydrateFromFirestore(idToken);
      res.status(200).json({ ok: true, config });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  app.post('/api/admin/category-hub', async (req, res) => {
    try {
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const rawAuth = String(req.headers.authorization || '').trim();
      const idToken = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
      if (!(await isAuthorizedAdmin(authUser.uid, authUser.email, idToken))) {
        res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
        return;
      }

      const caller = await resolveCallerAdminHierarchy(authUser.uid, authUser.email, idToken).catch(() => null);
      if (
        caller &&
        caller.level !== 'main_super_admin' &&
        caller.level !== 'vice_super_admin' &&
        !caller.permissions.canManageSettings &&
        !caller.permissions.canManageFeatures
      ) {
        res.status(403).json({
          ok: false,
          error: 'You do not have permission to reorganize or edit Admin categories.',
        });
        return;
      }

      const body = (req.body || {}) as Partial<AdminCategoryHubConfig>;
      const next = normalizeAdminCategoryHubConfig({
        ...body,
        updatedAtMs: Date.now(),
        updatedByUid: authUser.uid,
      });

      saveToDisk(next);
      const firestoreSynced = await persistToFirestore(next, idToken);
      res.status(200).json({ ok: true, config: next, firestoreSynced });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });
}
