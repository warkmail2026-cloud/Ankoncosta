import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { PET_UNIVERSE_CATALOG } from './petUniverseCatalog';
import { resolvePetArtworkUrl } from './petStoreArtwork';

export type SmartMatchItemKind = 'note' | 'photo' | 'audio' | 'product';
export type SmartMatchSource = 'user' | 'store';

export interface SmartMatchItem {
  id: string;
  uid: string;
  kind: SmartMatchItemKind;
  source?: SmartMatchSource;
  title: string;
  subtitle?: string;
  textContent?: string;
  mediaDataUrl?: string;
  mimeType?: string;
  priceLabel?: string;
  tags: string[];
  embedding?: number[];
  embeddingModel: string;
  embeddingDim?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SmartMatchSearchHit {
  id: string;
  kind: SmartMatchItemKind;
  similarity: number;
  scorePct: number;
}

export interface SmartMatchCluster {
  id: string;
  label: string;
  summary: string;
  avgSimilarityPct: number;
  itemIds: string[];
}

const STORE_VECTORS_STORAGE_KEY = 'nx_smart_match_store_vecs_v1';
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';

const MARKETPLACE_ITEMS = [
  {
    id: 'store_mk_frame_emerald',
    title: 'Emerald Pulse Frame',
    subtitle: 'Glowing emerald animated profile border & Neon badge aura',
    textContent:
      'NEXUS Marketplace digital profile frame with emerald pulse rim light, electric green halo glow, and cyber aesthetic styling.',
    priceLabel: '450 XP',
    tags: ['marketplace', 'emerald', 'frame', 'neon', 'profile'],
  },
  {
    id: 'store_mk_theme_midnight',
    title: 'Midnight Glass Theme',
    subtitle: 'Translucent deep obsidian frosted chat backdrop',
    textContent:
      'Frosted dark obsidian midnight chat theme with subtle glassmorphism reflections and crisp contrast readability.',
    priceLabel: '600 XP',
    tags: ['marketplace', 'midnight', 'theme', 'glass', 'dark'],
  },
  {
    id: 'store_mk_badge_founder',
    title: 'Nexus Explorer Badge',
    subtitle: 'Distinctive explorer emblem displayed beside your display name',
    textContent:
      'Early pioneer explorer emblem crafted in metallic teal and silver chrome tones for active community members.',
    priceLabel: '300 XP',
    tags: ['marketplace', 'badge', 'explorer', 'emblem'],
  },
  {
    id: 'store_mk_pet_aura',
    title: 'Aurora Pet Trail',
    subtitle: 'Iridescent northern lights particle ribbon for your active companion',
    textContent:
      'Shimmering aurora borealis violet, cyan, and emerald energy trail following virtual pets during races and visits.',
    priceLabel: '850 XP',
    tags: ['marketplace', 'aurora', 'pet', 'trail', 'cosmic'],
  },
];

function readStoreVectorCache(): Record<string, { embedding: number[]; model: string }> {
  try {
    const raw = localStorage.getItem(STORE_VECTORS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, { embedding: number[]; model: string }>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeStoreVectorCache(
  updates: Record<string, { embedding: number[]; model: string }>
): void {
  try {
    const current = readStoreVectorCache();
    const merged = { ...current, ...updates };
    localStorage.setItem(STORE_VECTORS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

export function buildBuiltInProductCatalogItems(uid: string): SmartMatchItem[] {
  const vectorCache = readStoreVectorCache();
  const now = Date.now();

  // Prioritize pets with custom studio artwork plus curated distinct species
  const artworkPets = PET_UNIVERSE_CATALOG.filter((p) => Boolean(resolvePetArtworkUrl(p.id)));
  const extraPets = PET_UNIVERSE_CATALOG.filter((p) => !resolvePetArtworkUrl(p.id)).slice(0, 7);
  const selectedPets = [...artworkPets, ...extraPets];

  const petProducts: SmartMatchItem[] = selectedPets.map((pet, idx) => {
    const id = `store_pet_${pet.id}`;
    const artUrl = resolvePetArtworkUrl(pet.id);
    const cached = vectorCache[id];
    return {
      id,
      uid,
      kind: 'product',
      source: 'store',
      title: pet.name,
      subtitle: `${pet.rarity} ${pet.species} companion — ${pet.categoryGroup}`,
      textContent: `${pet.name}. ${pet.description} ${pet.lore || ''} Special ability: ${pet.specialAbility}. Traits: ${(pet.personalityTraits || []).join(', ')}.`,
      mediaDataUrl: artUrl,
      mimeType: artUrl ? 'image/jpeg' : undefined,
      priceLabel: `${pet.priceCoins} Coins / ${pet.priceXp} XP`,
      tags: [
        pet.rarity.toLowerCase(),
        pet.species.toLowerCase(),
        ...((pet.personalityTraits || []).slice(0, 3).map((t) => t.toLowerCase())),
      ],
      embedding: cached?.embedding,
      embeddingModel: cached?.model || GEMINI_EMBEDDING_MODEL,
      embeddingDim: cached?.embedding?.length || 0,
      createdAtMs: now - (idx + 1) * 1000,
      updatedAtMs: now,
    };
  });

  const marketProducts: SmartMatchItem[] = MARKETPLACE_ITEMS.map((mk, idx) => {
    const cached = vectorCache[mk.id];
    return {
      id: mk.id,
      uid,
      kind: 'product',
      source: 'store',
      title: mk.title,
      subtitle: mk.subtitle,
      textContent: `${mk.title}. ${mk.subtitle}. ${mk.textContent}`,
      priceLabel: mk.priceLabel,
      tags: mk.tags,
      embedding: cached?.embedding,
      embeddingModel: cached?.model || GEMINI_EMBEDDING_MODEL,
      embeddingDim: cached?.embedding?.length || 0,
      createdAtMs: now - (selectedPets.length + idx + 1) * 1000,
      updatedAtMs: now,
    };
  });

  return [...petProducts, ...marketProducts];
}

export function subscribeUserSmartMatchItems(
  uid: string,
  onData: (items: SmartMatchItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  const colRef = collection(db, 'users', uid, 'smart_match_items');
  const q = query(colRef, orderBy('updatedAtMs', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SmartMatchItem[] = snapshot.docs.map((d) => {
        const raw = d.data() as Partial<SmartMatchItem>;
        return {
          id: raw.id || d.id,
          uid: raw.uid || uid,
          kind: (raw.kind as SmartMatchItemKind) || 'note',
          source: 'user',
          title: raw.title || 'Untitled item',
          subtitle: raw.subtitle || '',
          textContent: raw.textContent || '',
          mediaDataUrl: raw.mediaDataUrl || undefined,
          mimeType: raw.mimeType || undefined,
          priceLabel: raw.priceLabel || undefined,
          tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
          embedding: Array.isArray(raw.embedding) ? raw.embedding.map(Number) : undefined,
          embeddingModel: raw.embeddingModel || GEMINI_EMBEDDING_MODEL,
          embeddingDim: raw.embeddingDim || (Array.isArray(raw.embedding) ? raw.embedding.length : 0),
          createdAtMs: Number(raw.createdAtMs) || Date.now(),
          updatedAtMs: Number(raw.updatedAtMs) || Date.now(),
        };
      });
      onData(items);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function saveUserSmartMatchItem(uid: string, item: SmartMatchItem): Promise<void> {
  const cleanDoc: Record<string, unknown> = {
    uid,
    id: item.id,
    kind: item.kind,
    title: item.title.trim().slice(0, 160),
    tags: (item.tags || []).slice(0, 12),
    embeddingModel: item.embeddingModel || GEMINI_EMBEDDING_MODEL,
    embeddingDim: item.embedding?.length || item.embeddingDim || 0,
    createdAtMs: item.createdAtMs,
    updatedAtMs: item.updatedAtMs,
  };
  if (item.subtitle) cleanDoc.subtitle = item.subtitle.slice(0, 320);
  if (item.textContent) cleanDoc.textContent = item.textContent.slice(0, 8000);
  if (item.mediaDataUrl && item.mediaDataUrl.length <= 540000) {
    cleanDoc.mediaDataUrl = item.mediaDataUrl;
  }
  if (item.mimeType) cleanDoc.mimeType = item.mimeType.slice(0, 96);
  if (item.priceLabel) cleanDoc.priceLabel = item.priceLabel.slice(0, 48);
  if (Array.isArray(item.embedding) && item.embedding.length > 0) {
    cleanDoc.embedding = item.embedding;
  }

  await setDoc(doc(db, 'users', uid, 'smart_match_items', item.id), cleanDoc);
}

export async function deleteUserSmartMatchItem(uid: string, itemId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'smart_match_items', itemId));
}

export function computeCosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i += 1) {
    const x = Number(a[i]) || 0;
    const y = Number(b[i]) || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom ? Math.max(-1, Math.min(1, dot / denom)) : 0;
}

export async function compressImageFileToDataUrl(
  file: File,
  maxDim = 768,
  quality = 0.8
): Promise<{ dataUrl: string; mimeType: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode selected image.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length > 480000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    }
    return { dataUrl, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function blobToDataUrl(blob: Blob): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Unable to read media file.'));
        return;
      }
      resolve({
        dataUrl: result,
        mimeType: blob.type || 'audio/webm',
      });
    };
    reader.onerror = () => reject(new Error('Failed reading audio data.'));
    reader.readAsDataURL(blob);
  });
}

export async function urlToMediaPayload(
  url: string,
  fallbackMime = 'image/jpeg'
): Promise<{ dataUrl: string; mimeType: string } | null> {
  try {
    if (url.startsWith('data:')) {
      const mime = url.slice(5, url.indexOf(';')) || fallbackMime;
      return { dataUrl: url, mimeType: mime };
    }
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required to use Smart Search & Match.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function embedContentWithGemini(input: {
  text?: string;
  mediaDataUrl?: string;
  mimeType?: string;
}): Promise<{ embedding: number[]; dimension: number; model: string; latencyMs: number }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/smart-match/embed', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text: input.text,
      mediaBase64: input.mediaDataUrl,
      mimeType: input.mimeType,
    }),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    error?: string;
    embedding?: number[];
    dimension?: number;
    model?: string;
    latencyMs?: number;
  };
  if (!resp.ok || !data.ok || !Array.isArray(data.embedding)) {
    throw new Error(data.error || 'Failed to generate Gemini Embedding 2 vector.');
  }
  return {
    embedding: data.embedding,
    dimension: data.dimension || data.embedding.length,
    model: data.model || GEMINI_EMBEDDING_MODEL,
    latencyMs: data.latencyMs || 0,
  };
}

export async function batchEmbedItemsWithGemini(
  items: Array<{
    id: string;
    text?: string;
    mediaBase64?: string;
    mimeType?: string;
  }>
): Promise<{
  results: Array<{ id: string; embedding: number[]; dimension: number }>;
  errors: Array<{ id: string; error: string }>;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/smart-match/batch-embed', {
    method: 'POST',
    headers,
    body: JSON.stringify({ items }),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    error?: string;
    results?: Array<{ id: string; embedding: number[]; dimension: number }>;
    errors?: Array<{ id: string; error: string }>;
  };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Batch embedding failed.');
  }
  return {
    results: data.results || [],
    errors: data.errors || [],
  };
}

export async function searchSmartMatchWithGemini(params: {
  queryText?: string;
  queryMediaDataUrl?: string;
  queryMimeType?: string;
  queryEmbedding?: number[];
  items: SmartMatchItem[];
  filterKind?: SmartMatchItemKind | 'all';
  topK?: number;
}): Promise<{
  matches: SmartMatchSearchHit[];
  queryEmbedding: number[];
  latencyMs: number;
}> {
  const headers = await getAuthHeaders();
  const compactItems = params.items
    .filter((i) => Array.isArray(i.embedding) && i.embedding.length > 0)
    .map((i) => ({
      id: i.id,
      kind: i.kind,
      embedding: i.embedding as number[],
    }));

  const resp = await fetch('/api/smart-match/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      queryText: params.queryText,
      queryMediaBase64: params.queryMediaDataUrl,
      queryMimeType: params.queryMimeType,
      queryEmbedding: params.queryEmbedding,
      items: compactItems,
      filterKind: params.filterKind || 'all',
      topK: params.topK || 40,
    }),
  });

  const data = (await resp.json()) as {
    ok?: boolean;
    error?: string;
    matches?: SmartMatchSearchHit[];
    queryEmbedding?: number[];
    latencyMs?: number;
  };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Smart search failed.');
  }
  return {
    matches: data.matches || [],
    queryEmbedding: data.queryEmbedding || [],
    latencyMs: data.latencyMs || 0,
  };
}

export async function clusterSmartMatchWithGemini(
  items: SmartMatchItem[],
  minSimilarity?: number
): Promise<{
  clusters: SmartMatchCluster[];
  ungroupedIds: string[];
  thresholdUsed: number;
  latencyMs: number;
}> {
  const headers = await getAuthHeaders();
  const payload = items
    .filter((i) => Array.isArray(i.embedding) && i.embedding.length > 0)
    .map((i) => ({
      id: i.id,
      kind: i.kind,
      title: i.title,
      subtitle: i.subtitle,
      tags: i.tags,
      embedding: i.embedding as number[],
    }));

  const resp = await fetch('/api/smart-match/cluster', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      items: payload,
      minSimilarity,
    }),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    error?: string;
    clusters?: SmartMatchCluster[];
    ungroupedIds?: string[];
    thresholdUsed?: number;
    latencyMs?: number;
  };
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || 'Clustering failed.');
  }
  return {
    clusters: data.clusters || [],
    ungroupedIds: data.ungroupedIds || [],
    thresholdUsed: data.thresholdUsed || 0.55,
    latencyMs: data.latencyMs || 0,
  };
}

export function buildItemEmbeddingText(item: {
  kind: SmartMatchItemKind;
  title: string;
  subtitle?: string;
  textContent?: string;
  priceLabel?: string;
  tags?: string[];
}): string {
  const segments = [
    `[${item.kind.toUpperCase()}] ${item.title}`,
    item.subtitle,
    item.textContent,
    item.priceLabel ? `Price: ${item.priceLabel}` : '',
    item.tags && item.tags.length > 0 ? `Tags: ${item.tags.join(', ')}` : '',
  ].filter(Boolean);
  return segments.join('\n').trim();
}
