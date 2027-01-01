import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';
import { isAuthorizedAdmin } from './serverBilling.ts';
import { getServerDataFilePath, resolveServerDir } from './serverDataDir.ts';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);
const MOTION_STORE_FILE = getServerDataFilePath('.motion-studio-store.json', __dirname);

export type MotionTargetPage =
  | 'global'
  | 'login'
  | 'home'
  | 'chats'
  | 'private_chat'
  | 'group_chat'
  | 'profile'
  | 'stories'
  | 'games'
  | 'pet_store'
  | 'nexus_bank'
  | 'support'
  | 'notifications'
  | 'settings'
  | 'admin';

export type MotionEffectType =
  | 'page_transition'
  | 'snowfall'
  | 'aurora_glow'
  | 'card_3d_tilt'
  | 'message_arrival'
  | 'particles'
  | 'nav_slide'
  | 'pulse_accent';

export interface MotionPreset {
  id: string;
  name: string;
  description: string;
  type: MotionEffectType;
  targetPage: MotionTargetPage;
  speed: number; // 0.3..3
  durationMs: number; // 120..12000
  intensity: number; // 0.1..1
  direction: 'up' | 'down' | 'left' | 'right' | 'radial';
  loop: boolean;
  enabled: boolean;
  respectReducedMotion: boolean;
  lowEndAutoReduce: boolean;
  accentColor: string;
  prompt?: string;
  generatedBy?: 'gemini' | 'rule_synthesizer' | 'manual';
  updatedAtMs: number;
  updatedByEmail?: string;
}

export interface MotionVersionEntry {
  versionId: string;
  label: string;
  publishedAtMs: number;
  publishedByEmail: string;
  presets: MotionPreset[];
  note: string;
}

interface MotionStore {
  draftPresets: MotionPreset[];
  publishedPresets: MotionPreset[];
  versions: MotionVersionEntry[];
  globalEnabled: boolean;
  autoLowEndThrottle: boolean;
  updatedAtMs: number;
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

const DEFAULT_PRESETS: MotionPreset[] = [
  {
    id: 'preset_wa_nav',
    name: 'WhatsApp Smooth Navigation',
    description: 'Clean ease-out horizontal transition between chat list, threads, and tabs.',
    type: 'nav_slide',
    targetPage: 'global',
    speed: 1,
    durationMs: 220,
    intensity: 0.6,
    direction: 'left',
    loop: false,
    enabled: true,
    respectReducedMotion: true,
    lowEndAutoReduce: true,
    accentColor: '#25D366',
    generatedBy: 'manual',
    updatedAtMs: Date.now(),
  },
  {
    id: 'preset_msg_arrive',
    name: 'Message Arrival Glide',
    description: 'Subtle upward spring glide for newly sent and received chat messages.',
    type: 'message_arrival',
    targetPage: 'private_chat',
    speed: 1.1,
    durationMs: 240,
    intensity: 0.55,
    direction: 'up',
    loop: false,
    enabled: true,
    respectReducedMotion: true,
    lowEndAutoReduce: true,
    accentColor: '#25D366',
    generatedBy: 'manual',
    updatedAtMs: Date.now(),
  },
];

function createDefaultStore(): MotionStore {
  return {
    draftPresets: DEFAULT_PRESETS.map((p) => ({ ...p })),
    publishedPresets: DEFAULT_PRESETS.map((p) => ({ ...p })),
    versions: [
      {
        versionId: 'v_initial',
        label: 'v1.0 Initial Defaults',
        publishedAtMs: Date.now(),
        publishedByEmail: 'system',
        presets: DEFAULT_PRESETS.map((p) => ({ ...p })),
        note: 'Default NEXUS smooth navigation and message arrival transitions.',
      },
    ],
    globalEnabled: true,
    autoLowEndThrottle: true,
    updatedAtMs: Date.now(),
  };
}

function loadStore(): MotionStore {
  try {
    if (fs.existsSync(MOTION_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MOTION_STORE_FILE, 'utf8')) as Partial<MotionStore>;
      if (parsed && Array.isArray(parsed.draftPresets) && Array.isArray(parsed.publishedPresets)) {
        return {
          draftPresets: parsed.draftPresets,
          publishedPresets: parsed.publishedPresets,
          versions: Array.isArray(parsed.versions) ? parsed.versions : [],
          globalEnabled: parsed.globalEnabled !== false,
          autoLowEndThrottle: parsed.autoLowEndThrottle !== false,
          updatedAtMs: Number(parsed.updatedAtMs || Date.now()),
        };
      }
    }
  } catch {
    // ignore corrupt local file and recreate default
  }
  const initial = createDefaultStore();
  saveStore(initial);
  return initial;
}

function saveStore(store: MotionStore): void {
  store.updatedAtMs = Date.now();
  fs.writeFileSync(MOTION_STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
}

const VALID_TYPES = new Set<MotionEffectType>([
  'page_transition',
  'snowfall',
  'aurora_glow',
  'card_3d_tilt',
  'message_arrival',
  'particles',
  'nav_slide',
  'pulse_accent',
]);

const VALID_PAGES = new Set<MotionTargetPage>([
  'global',
  'login',
  'home',
  'chats',
  'private_chat',
  'group_chat',
  'profile',
  'stories',
  'games',
  'pet_store',
  'nexus_bank',
  'support',
  'notifications',
  'settings',
  'admin',
]);

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function sanitizePreset(raw: Partial<MotionPreset>, actorEmail: string): MotionPreset {
  const type = VALID_TYPES.has(raw.type as MotionEffectType)
    ? (raw.type as MotionEffectType)
    : 'page_transition';
  const targetPage = VALID_PAGES.has(raw.targetPage as MotionTargetPage)
    ? (raw.targetPage as MotionTargetPage)
    : 'global';
  const dir = ['up', 'down', 'left', 'right', 'radial'].includes(String(raw.direction))
    ? (raw.direction as MotionPreset['direction'])
    : 'up';
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(raw.accentColor || ''))
    ? String(raw.accentColor)
    : '#25D366';

  return {
    id: String(raw.id || genId('mot')).replace(/[^a-zA-Z0-9_-]/g, ''),
    name: String(raw.name || 'Custom Animation').trim().slice(0, 64) || 'Custom Animation',
    description: String(raw.description || '').trim().slice(0, 240),
    type,
    targetPage,
    speed: clamp(Number(raw.speed ?? 1), 0.3, 3),
    durationMs: Math.round(clamp(Number(raw.durationMs ?? 280), 120, 12000)),
    intensity: clamp(Number(raw.intensity ?? 0.65), 0.1, 1),
    direction: dir,
    loop: Boolean(raw.loop),
    enabled: raw.enabled !== false,
    respectReducedMotion: raw.respectReducedMotion !== false,
    lowEndAutoReduce: raw.lowEndAutoReduce !== false,
    accentColor: accent,
    prompt: raw.prompt ? String(raw.prompt).slice(0, 400) : undefined,
    generatedBy: raw.generatedBy || 'manual',
    updatedAtMs: Date.now(),
    updatedByEmail: actorEmail,
  };
}

function synthesizeFromPrompt(prompt: string, actorEmail: string): MotionPreset {
  const lower = prompt.toLowerCase();
  let type: MotionEffectType = 'page_transition';
  let targetPage: MotionTargetPage = 'global';
  let name = 'AI Custom Motion';
  let durationMs = 280;
  let speed = 1;
  let intensity = 0.65;
  let direction: MotionPreset['direction'] = 'up';
  let loop = false;
  let accentColor = '#25D366';

  if (lower.includes('snow') || lower.includes('winter') || lower.includes('বরফ')) {
    type = 'snowfall';
    name = 'Ambient Falling Snow';
    durationMs = 8000;
    speed = 0.9;
    intensity = 0.6;
    direction = 'down';
    loop = true;
    accentColor = '#E2E8F0';
  } else if (lower.includes('bank') || lower.includes('card') || lower.includes('3d')) {
    type = 'card_3d_tilt';
    targetPage = 'nexus_bank';
    name = 'Futuristic 3D Card Motion';
    durationMs = 360;
    speed = 1.1;
    intensity = 0.75;
    direction = 'radial';
    accentColor = '#25D366';
  } else if (lower.includes('aurora') || lower.includes('glow') || lower.includes('neon')) {
    type = 'aurora_glow';
    name = 'Emerald Aurora Ambient Glow';
    durationMs = 9000;
    speed = 0.75;
    intensity = 0.45;
    direction = 'radial';
    loop = true;
    accentColor = '#25D366';
  } else if (lower.includes('particle') || lower.includes('star') || lower.includes('sparkle')) {
    type = 'particles';
    name = 'Ambient Starlight Particles';
    durationMs = 7500;
    speed = 0.85;
    intensity = 0.5;
    direction = 'up';
    loop = true;
    accentColor = '#34D399';
  } else if (lower.includes('message') || lower.includes('chat bubble') || lower.includes('arrival')) {
    type = 'message_arrival';
    targetPage = 'private_chat';
    name = 'Premium Message Arrival';
    durationMs = 240;
    speed = 1.15;
    intensity = 0.6;
    direction = 'up';
  } else if (lower.includes('whatsapp') || lower.includes('nav') || lower.includes('slide')) {
    type = 'nav_slide';
    name = 'Smooth WhatsApp Navigation';
    durationMs = 210;
    speed = 1.05;
    intensity = 0.6;
    direction = 'left';
  } else if (lower.includes('pulse') || lower.includes('beat')) {
    type = 'pulse_accent';
    name = 'Emerald Pulse Highlight';
    durationMs = 2400;
    speed = 1;
    intensity = 0.5;
    direction = 'radial';
    loop = true;
  }

  if (lower.includes('pet')) targetPage = 'pet_store';
  else if (lower.includes('game')) targetPage = 'games';
  else if (lower.includes('login')) targetPage = 'login';
  else if (lower.includes('profile')) targetPage = 'profile';
  else if (lower.includes('notif')) targetPage = 'notifications';
  else if (lower.includes('story') || lower.includes('stories')) targetPage = 'stories';
  else if (lower.includes('support')) targetPage = 'support';
  else if (lower.includes('setting')) targetPage = 'settings';
  else if (lower.includes('admin')) targetPage = 'admin';
  else if (lower.includes('global') || lower.includes('entire') || lower.includes('throughout')) {
    targetPage = 'global';
  }

  if (lower.includes('fast') || lower.includes('snappy')) speed = 1.45;
  if (lower.includes('slow') || lower.includes('calm') || lower.includes('gentle')) speed = 0.7;
  if (lower.includes('subtle') || lower.includes('soft')) intensity = 0.35;
  if (lower.includes('strong') || lower.includes('intense') || lower.includes('heavy')) intensity = 0.85;

  return sanitizePreset(
    {
      name,
      description: `Generated from prompt: "${prompt.slice(0, 140)}"`,
      type,
      targetPage,
      speed,
      durationMs,
      intensity,
      direction,
      loop,
      enabled: true,
      respectReducedMotion: true,
      lowEndAutoReduce: true,
      accentColor,
      prompt,
      generatedBy: 'rule_synthesizer',
    },
    actorEmail
  );
}

function getBearer(authHeader?: string): string {
  if (!authHeader) return '';
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return m ? m[1].trim() : '';
}

export function registerMotionStudioRoutes(app: express.Application): void {
  // Public read-only published config for live runtime rendering
  app.get('/api/motion-studio/published', (_req, res) => {
    const store = loadStore();
    res.json({
      ok: true,
      globalEnabled: store.globalEnabled,
      autoLowEndThrottle: store.autoLowEndThrottle,
      presets: store.publishedPresets.filter((p) => p.enabled),
      updatedAtMs: store.updatedAtMs,
    });
  });

  // Admin: full studio state (drafts, published, version history)
  app.get('/api/admin/motion-studio/state', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin access.' });
        return;
      }
      const store = loadStore();
      res.json({ ok: true, ...store });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Authentication required.',
      });
    }
  });

  // Admin: AI prompt generator (creates DRAFT preset only, never overwrites live production)
  app.post('/api/admin/motion-studio/generate', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin action.' });
        return;
      }
      const prompt = String((req.body || {}).prompt || '').trim();
      if (!prompt || prompt.length < 4) {
        res.status(400).json({ ok: false, error: 'Please describe the animation you want to create.' });
        return;
      }
      const preset = synthesizeFromPrompt(prompt, authUser.email || authUser.uid);
      const store = loadStore();
      store.draftPresets.unshift(preset);
      saveStore(store);
      res.json({ ok: true, preset, engine: preset.generatedBy, draftPresets: store.draftPresets });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to generate motion preset.',
      });
    }
  });

  // Admin: create/update a draft preset
  app.post('/api/admin/motion-studio/draft', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin action.' });
        return;
      }
      const body = (req.body || {}) as {
        preset?: Partial<MotionPreset>;
        globalEnabled?: boolean;
        autoLowEndThrottle?: boolean;
      };
      const store = loadStore();
      if (typeof body.globalEnabled === 'boolean') store.globalEnabled = body.globalEnabled;
      if (typeof body.autoLowEndThrottle === 'boolean') {
        store.autoLowEndThrottle = body.autoLowEndThrottle;
      }
      if (body.preset) {
        const clean = sanitizePreset(body.preset, authUser.email || authUser.uid);
        const idx = store.draftPresets.findIndex((p) => p.id === clean.id);
        if (idx >= 0) store.draftPresets[idx] = clean;
        else store.draftPresets.unshift(clean);
      }
      saveStore(store);
      res.json({ ok: true, ...store });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save draft.',
      });
    }
  });

  // Admin: delete draft preset
  app.delete('/api/admin/motion-studio/draft/:id', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin action.' });
        return;
      }
      const id = String(req.params.id || '');
      const store = loadStore();
      store.draftPresets = store.draftPresets.filter((p) => p.id !== id);
      saveStore(store);
      res.json({ ok: true, ...store });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to delete draft.',
      });
    }
  });

  // Admin: publish drafts to live app + record version history
  app.post('/api/admin/motion-studio/publish', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin action.' });
        return;
      }
      const note = String((req.body || {}).note || 'Published motion preset updates').slice(0, 200);
      const store = loadStore();
      store.publishedPresets = store.draftPresets.map((p) => ({ ...p }));
      const versionEntry: MotionVersionEntry = {
        versionId: genId('ver'),
        label: `v${store.versions.length + 1}.0`,
        publishedAtMs: Date.now(),
        publishedByEmail: authUser.email || authUser.uid,
        presets: store.publishedPresets.map((p) => ({ ...p })),
        note,
      };
      store.versions.unshift(versionEntry);
      store.versions = store.versions.slice(0, 30);
      saveStore(store);
      res.json({ ok: true, version: versionEntry, ...store });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to publish animations.',
      });
    }
  });

  // Admin: rollback to any previous version
  app.post('/api/admin/motion-studio/rollback', async (req, res) => {
    try {
      const idToken = getBearer(req.headers.authorization);
      const authUser = await verifyFirebaseBearerToken(req.headers.authorization);
      const okAdmin = await isAuthorizedAdmin(authUser.uid, authUser.email || '', idToken);
      if (!okAdmin) {
        res.status(403).json({ ok: false, error: 'Unauthorized admin action.' });
        return;
      }
      const versionId = String((req.body || {}).versionId || '');
      const store = loadStore();
      const target = store.versions.find((v) => v.versionId === versionId);
      if (!target) {
        res.status(404).json({ ok: false, error: 'Version not found.' });
        return;
      }
      store.draftPresets = target.presets.map((p) => ({ ...p }));
      store.publishedPresets = target.presets.map((p) => ({ ...p }));
      saveStore(store);
      res.json({ ok: true, restoredVersion: target.label, ...store });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to rollback version.',
      });
    }
  });
}
