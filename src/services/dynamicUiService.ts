import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  CustomPageRecord,
  DEFAULT_DYNAMIC_UI_CONFIG,
  DynamicDestinationType,
  DynamicIconName,
  DynamicUiConfig,
  DynamicUiItem,
  FeaturePermissionTier,
} from '../types';

export const DYNAMIC_ICON_OPTIONS: Array<{ name: DynamicIconName; label: string }> = [
  { name: 'Sparkles', label: 'Sparkles' },
  { name: 'Zap', label: 'Quick Action' },
  { name: 'Compass', label: 'Discover' },
  { name: 'Bell', label: 'Alerts' },
  { name: 'Gift', label: 'Rewards' },
  { name: 'Shield', label: 'Safety' },
  { name: 'Globe', label: 'Explore' },
  { name: 'Star', label: 'Featured' },
  { name: 'Rocket', label: 'Updates' },
  { name: 'MessageCircle', label: 'Chat' },
  { name: 'BookOpen', label: 'Guide' },
  { name: 'HelpCircle', label: 'Help' },
  { name: 'Headphones', label: 'Support' },
  { name: 'Layers', label: 'Tools' },
  { name: 'Heart', label: 'Community' },
  { name: 'Megaphone', label: 'News' },
  { name: 'Link2', label: 'Link' },
  { name: 'Flame', label: 'Trending' },
];

export function sanitizeExternalActionUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Reject malformed URLs
  }
  return '';
}

export function sanitizeDestinationTarget(
  type: DynamicDestinationType,
  rawTarget: string
): string {
  const clean = String(rawTarget || '').trim().slice(0, 500);
  if (type === 'external_url') {
    return sanitizeExternalActionUrl(clean);
  }
  if (type === 'tab') {
    const allowed = ['chats', 'updates', 'discover', 'tiktok', 'communities', 'calls'];
    return allowed.includes(clean) ? clean : 'chats';
  }
  if (type === 'settings') {
    const allowed = [
      '',
      'account',
      'privacy',
      'security',
      'notifications',
      'chats',
      'storage',
      'appearance',
      'help',
      'about',
    ];
    return allowed.includes(clean) ? clean : '';
  }
  return clean;
}

export function canUserSeeDynamicItem(
  item: {
    permission: FeaturePermissionTier;
    allowedUids: string[];
  },
  ctx: { uid?: string; isAdmin?: boolean; isVerified?: boolean }
): boolean {
  if (ctx.isAdmin) return true;
  if (item.permission === 'admins_only') return false;
  if (item.permission === 'verified_only') return Boolean(ctx.isVerified);
  if (item.permission === 'selected_users') {
    return Boolean(ctx.uid && Array.isArray(item.allowedUids) && item.allowedUids.includes(ctx.uid));
  }
  return true;
}

export function subscribeDynamicUiConfig(
  onData: (config: DynamicUiConfig) => void
): () => void {
  return onSnapshot(
    doc(db, 'app_config', 'dynamic_ui'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_DYNAMIC_UI_CONFIG);
        return;
      }
      const d = snap.data() as Partial<DynamicUiConfig>;
      const order = Array.isArray(d.sectionOrder) && d.sectionOrder.length > 0
        ? d.sectionOrder
        : DEFAULT_DYNAMIC_UI_CONFIG.sectionOrder;
      onData({
        ...DEFAULT_DYNAMIC_UI_CONFIG,
        ...d,
        sectionOrder: order,
      });
    },
    () => {
      onData(DEFAULT_DYNAMIC_UI_CONFIG);
    }
  );
}

export async function saveDynamicUiConfig(config: DynamicUiConfig): Promise<void> {
  await setDoc(doc(db, 'app_config', 'dynamic_ui'), {
    showSearchBar: config.showSearchBar !== false,
    showFilterChips: config.showFilterChips !== false,
    showArchivedRow: config.showArchivedRow !== false,
    showAnnouncementBanner: config.showAnnouncementBanner !== false,
    showMetaAiRow: config.showMetaAiRow !== false,
    showCustomActions: config.showCustomActions !== false,
    sectionOrder: Array.isArray(config.sectionOrder)
      ? config.sectionOrder.slice(0, 20)
      : DEFAULT_DYNAMIC_UI_CONFIG.sectionOrder,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export function subscribeDynamicUiItems(
  onData: (items: DynamicUiItem[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'dynamic_ui_items'),
    (snap) => {
      const items: DynamicUiItem[] = snap.docs
        .map((d) => d.data() as DynamicUiItem)
        .filter((x) => Boolean(x && x.id && x.label))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      onData(items);
    },
    () => {
      onData([]);
    }
  );
}

export async function saveDynamicUiItem(
  item: Omit<DynamicUiItem, 'id' | 'updatedAtMs'> & { id?: string }
): Promise<string> {
  const id = (item.id || `ui_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTarget = sanitizeDestinationTarget(item.actionType, item.actionTarget);
  if (item.actionType === 'external_url' && !safeTarget) {
    throw new Error('External URL must start with https:// or http://');
  }
  const now = Date.now();
  const ref = doc(db, 'dynamic_ui_items', id);
  const existing = await getDoc(ref);
  const payload: Record<string, unknown> = {
    id,
    kind: item.kind,
    placement: item.placement,
    label: item.label.trim().slice(0, 60),
    iconName: item.iconName || 'Sparkles',
    actionType: item.actionType,
    actionTarget: safeTarget,
    visible: item.visible !== false,
    order: Number.isFinite(Number(item.order)) ? Number(item.order) : 0,
    permission: item.permission || 'all',
    allowedUids: Array.isArray(item.allowedUids) ? item.allowedUids.slice(0, 200) : [],
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  };
  if (item.subtitle && item.subtitle.trim()) {
    payload.subtitle = item.subtitle.trim().slice(0, 160);
  }
  if (item.badgeText && item.badgeText.trim()) {
    payload.badgeText = item.badgeText.trim().slice(0, 24);
  }
  if (existing.exists()) {
    await updateDoc(ref, payload);
  } else {
    payload.createdAt = serverTimestamp();
    await setDoc(ref, payload);
  }
  return id;
}

export async function deleteDynamicUiItem(id: string): Promise<void> {
  await deleteDoc(doc(db, 'dynamic_ui_items', id));
}

export function subscribeCustomPages(
  onData: (pages: CustomPageRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'custom_pages'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as CustomPageRecord)
        .filter((p) => Boolean(p && p.id && p.title))
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function saveCustomPage(
  page: Partial<CustomPageRecord> & {
    title: string;
    body: string;
    createdByUid: string;
  }
): Promise<string> {
  const id = (page.id || `page_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '_');
  const slug =
    (page.slug || page.title)
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || id.toLowerCase();
  const now = Date.now();
  const ref = doc(db, 'custom_pages', id);
  const existing = await getDoc(ref);
  const payload: Record<string, unknown> = {
    id,
    slug,
    title: page.title.trim().slice(0, 100),
    subtitle: (page.subtitle || '').trim().slice(0, 200),
    body: page.body.trim().slice(0, 8000),
    iconName: page.iconName || 'BookOpen',
    published: page.published !== false,
    permission: page.permission || 'all',
    allowedUids: Array.isArray(page.allowedUids) ? page.allowedUids.slice(0, 200) : [],
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  };

  if (page.ctaLabel && page.ctaLabel.trim()) {
    const ctaType = page.ctaActionType || 'tab';
    const safeCtaTarget = sanitizeDestinationTarget(ctaType, page.ctaTarget || '');
    if (ctaType === 'external_url' && !safeCtaTarget) {
      throw new Error('Custom page CTA external URL must start with https:// or http://');
    }
    payload.ctaLabel = page.ctaLabel.trim().slice(0, 40);
    payload.ctaActionType = ctaType;
    payload.ctaTarget = safeCtaTarget;
  }

  if (existing.exists()) {
    await updateDoc(ref, payload);
  } else {
    payload.createdByUid = page.createdByUid;
    payload.createdAtMs = page.createdAtMs || now;
    payload.createdAt = serverTimestamp();
    await setDoc(ref, payload);
  }
  return id;
}

export async function deleteCustomPage(id: string): Promise<void> {
  await deleteDoc(doc(db, 'custom_pages', id));
}
