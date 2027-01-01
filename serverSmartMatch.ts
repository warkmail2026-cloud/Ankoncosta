import { GoogleGenAI } from '@google/genai';
import type express from 'express';
import { verifyFirebaseBearerToken } from './serverWebauthn.ts';

const EMBEDDING_MODEL = 'gemini-embedding-2';
const CLUSTER_LABEL_MODEL = 'gemini-helium';
const MAX_TEXT_CHARS = 8000;
const MAX_MEDIA_BASE64_CHARS = 12_000_000;
const MAX_BATCH_ITEMS = 16;

export type SmartMatchContentPart =
  | string
  | {
      inlineData: {
        data: string;
        mimeType: string;
      };
    };

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as { status?: number }).status = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function stripDataUrlPrefix(raw: string): { base64: string; detectedMime?: string } {
  const trimmed = raw.trim();
  if (trimmed.startsWith('data:')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx > 5) {
      const header = trimmed.slice(5, commaIdx);
      const mime = header.split(';')[0]?.trim();
      return {
        base64: trimmed.slice(commaIdx + 1).replace(/\s+/g, ''),
        detectedMime: mime || undefined,
      };
    }
  }
  return { base64: trimmed.replace(/\s+/g, '') };
}

function isAllowedMediaMime(mime: string): boolean {
  const m = mime.toLowerCase();
  return (
    m.startsWith('image/') ||
    m.startsWith('audio/') ||
    m.startsWith('video/') ||
    m === 'application/pdf'
  );
}

export function buildEmbeddingContents(input: {
  text?: unknown;
  mediaBase64?: unknown;
  mimeType?: unknown;
}): SmartMatchContentPart[] {
  const parts: SmartMatchContentPart[] = [];

  if (typeof input.text === 'string') {
    const cleanText = input.text.trim();
    if (cleanText.length > 0) {
      parts.push(cleanText.slice(0, MAX_TEXT_CHARS));
    }
  }

  if (typeof input.mediaBase64 === 'string' && input.mediaBase64.trim().length > 0) {
    if (input.mediaBase64.length > MAX_MEDIA_BASE64_CHARS) {
      const err = new Error('Media attachment exceeds the maximum allowed payload size.');
      (err as { status?: number }).status = 413;
      throw err;
    }
    const { base64, detectedMime } = stripDataUrlPrefix(input.mediaBase64);
    const mimeType =
      (typeof input.mimeType === 'string' && input.mimeType.trim()) ||
      detectedMime ||
      '';
    if (!mimeType || !isAllowedMediaMime(mimeType)) {
      const err = new Error(
        `Unsupported or missing media MIME type "${mimeType || 'unknown'}". Supported types: image/*, audio/*, video/*, application/pdf.`
      );
      (err as { status?: number }).status = 400;
      throw err;
    }
    if (!base64) {
      const err = new Error('Media attachment payload is empty.');
      (err as { status?: number }).status = 400;
      throw err;
    }
    parts.push({
      inlineData: {
        data: base64,
        mimeType,
      },
    });
  }

  if (parts.length === 0) {
    const err = new Error('Provide text, an image, or an audio clip to generate an embedding.');
    (err as { status?: number }).status = 400;
    throw err;
  }

  return parts;
}

export function l2Normalize(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const v = Number(vec[i]);
    if (Number.isFinite(v)) normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (!norm || !Number.isFinite(norm)) return vec.map(() => 0);
  return vec.map((v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Number((n / norm).toFixed(7)) : 0;
  });
}

export function cosineSimilarity(a: number[], b: number[]): number {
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
  if (!denom || !Number.isFinite(denom)) return 0;
  const sim = dot / denom;
  return Number.isFinite(sim) ? Math.max(-1, Math.min(1, sim)) : 0;
}

async function generateGeminiEmbedding(
  ai: GoogleGenAI,
  contents: SmartMatchContentPart[]
): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents,
  });

  const rawValues = response?.embeddings?.[0]?.values;
  if (!Array.isArray(rawValues) || rawValues.length === 0) {
    const err = new Error('Gemini Embedding 2 returned an empty embedding vector.');
    (err as { status?: number }).status = 502;
    throw err;
  }

  return l2Normalize(rawValues.map((v) => Number(v)));
}

async function requireAuthenticatedUser(req: express.Request): Promise<{ uid: string; email: string }> {
  const decoded = await verifyFirebaseBearerToken(req.headers.authorization);
  return {
    uid: decoded.uid,
    email: decoded.email || '',
  };
}

function resolveHttpError(err: unknown): { status: number; message: string } {
  const obj = err as { status?: number; statusCode?: number; message?: string };
  const rawStatus =
    typeof obj?.status === 'number'
      ? obj.status
      : typeof obj?.statusCode === 'number'
        ? obj.statusCode
        : 500;
  const msg =
    obj?.message ||
    (err instanceof Error ? err.message : 'Smart Match processing failed.');
  if (/authorization|bearer|token|expired|uid/i.test(msg) && rawStatus === 500) {
    return { status: 401, message: msg };
  }
  return {
    status: rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500,
    message: msg,
  };
}

interface ClusterInputItem {
  id: string;
  kind: string;
  title: string;
  subtitle?: string;
  tags?: string[];
  embedding: number[];
}

interface VectorClusterGroup {
  id: string;
  centroid: number[];
  items: ClusterInputItem[];
  avgSimilarityPct: number;
}

function buildVectorClusters(
  items: ClusterInputItem[],
  requestedThreshold?: number
): { groups: VectorClusterGroup[]; ungrouped: ClusterInputItem[]; thresholdUsed: number } {
  const validItems = items
    .filter((item) => Array.isArray(item.embedding) && item.embedding.length > 0)
    .map((item) => ({
      ...item,
      embedding: l2Normalize(item.embedding),
    }));

  if (validItems.length < 2) {
    return { groups: [], ungrouped: validItems, thresholdUsed: 0.55 };
  }

  // Calibrate threshold against actual pairwise distribution so mixed-modality clusters
  // (notes + images + audio + products) form naturally without merging everything into 1 group.
  const pairwiseSims: number[] = [];
  for (let i = 0; i < validItems.length; i += 1) {
    for (let j = i + 1; j < validItems.length; j += 1) {
      pairwiseSims.push(cosineSimilarity(validItems[i].embedding, validItems[j].embedding));
    }
  }
  pairwiseSims.sort((a, b) => a - b);
  const p70 = pairwiseSims[Math.floor(pairwiseSims.length * 0.72)] ?? 0.52;
  const p85 = pairwiseSims[Math.floor(pairwiseSims.length * 0.85)] ?? 0.62;
  const adaptiveThreshold = Math.max(0.38, Math.min(0.74, (p70 + p85) / 2));
  const threshold =
    typeof requestedThreshold === 'number' &&
    Number.isFinite(requestedThreshold) &&
    requestedThreshold > 0.1 &&
    requestedThreshold < 0.98
      ? requestedThreshold
      : Number(adaptiveThreshold.toFixed(3));

  const clusters: Array<{ centroid: number[]; items: ClusterInputItem[] }> = [];

  for (const item of validItems) {
    let bestIdx = -1;
    let bestSim = -1;
    for (let c = 0; c < clusters.length; c += 1) {
      const sim = cosineSimilarity(item.embedding, clusters[c].centroid);
      if (sim > bestSim) {
        bestSim = sim;
        bestIdx = c;
      }
    }

    if (bestIdx >= 0 && bestSim >= threshold) {
      const target = clusters[bestIdx];
      target.items.push(item);
      // Recompute running normalized centroid
      const dim = target.centroid.length;
      const sum = new Array<number>(dim).fill(0);
      for (const member of target.items) {
        for (let d = 0; d < dim; d += 1) {
          sum[d] += member.embedding[d] || 0;
        }
      }
      target.centroid = l2Normalize(sum);
    } else {
      clusters.push({
        centroid: item.embedding,
        items: [item],
      });
    }
  }

  const groups: VectorClusterGroup[] = [];
  const ungrouped: ClusterInputItem[] = [];

  let clusterIdx = 1;
  for (const cluster of clusters) {
    if (cluster.items.length < 2) {
      ungrouped.push(cluster.items[0]);
      continue;
    }
    let simSum = 0;
    let simCount = 0;
    for (let i = 0; i < cluster.items.length; i += 1) {
      for (let j = i + 1; j < cluster.items.length; j += 1) {
        simSum += cosineSimilarity(cluster.items[i].embedding, cluster.items[j].embedding);
        simCount += 1;
      }
    }
    const avgSim = simCount > 0 ? simSum / simCount : threshold;
    groups.push({
      id: `cluster_${clusterIdx}`,
      centroid: cluster.centroid,
      items: cluster.items,
      avgSimilarityPct: Math.max(0, Math.min(100, Math.round(avgSim * 100))),
    });
    clusterIdx += 1;
  }

  groups.sort((a, b) => b.items.length - a.items.length || b.avgSimilarityPct - a.avgSimilarityPct);
  return { groups, ungrouped, thresholdUsed: threshold };
}

function buildDeterministicClusterLabel(items: ClusterInputItem[], idx: number): {
  label: string;
  summary: string;
} {
  const stopWords = new Set([
    'with', 'from', 'that', 'this', 'your', 'about', 'into', 'note', 'photo',
    'audio', 'product', 'nexus', 'item', 'edition', 'store', 'unique',
  ]);
  const counts = new Map<string, number>();
  for (const item of items) {
    const tokens = `${item.title} ${item.subtitle || ''} ${(item.tags || []).join(' ')}`
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !stopWords.has(w));
    for (const w of tokens) {
      counts.set(w, (counts.get(w) || 0) + 1);
    }
  }
  const topWords = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));
  const kinds = Array.from(new Set(items.map((i) => i.kind))).join(', ');
  const label = topWords.length >= 2 ? topWords.slice(0, 3).join(' & ') : `Smart Group ${idx + 1}`;
  return {
    label,
    summary: `Grouped ${items.length} related items (${kinds}) by Gemini Embedding 2 similarity.`,
  };
}

function extractInteractionText(interaction: unknown): string {
  const obj = interaction as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof obj?.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (!Array.isArray(obj?.outputs)) return '';
  return obj.outputs
    .filter((o) => o?.type === 'text' && typeof o?.text === 'string')
    .map((o) => o.text || '')
    .join('\n')
    .trim();
}

async function labelVectorClustersWithGemini(
  ai: GoogleGenAI,
  groups: VectorClusterGroup[]
): Promise<Array<{ id: string; label: string; summary: string }>> {
  if (groups.length === 0) return [];
  const fallbacks = groups.map((g, idx) => ({
    id: g.id,
    ...buildDeterministicClusterLabel(g.items, idx),
  }));

  try {
    const payload = groups.slice(0, 12).map((g) => ({
      id: g.id,
      avgSimilarityPct: g.avgSimilarityPct,
      members: g.items.slice(0, 8).map((m) => ({
        kind: m.kind,
        title: m.title.slice(0, 90),
        subtitle: (m.subtitle || '').slice(0, 120),
        tags: (m.tags || []).slice(0, 4),
      })),
    }));

    const interaction = await ai.interactions.create({
      model: CLUSTER_LABEL_MODEL,
      store: false,
      input: [
        'Label each semantic cluster below based strictly on the member titles, types, subtitles, and tags.',
        'For each cluster, provide a concise 2 to 4 word title ("label") and a short 1-sentence reason ("summary") explaining what connects these notes, photos, audio clips, or products.',
        `Clusters JSON:\n${JSON.stringify(payload)}`,
      ].join('\n\n'),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            labels: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string' },
                  summary: { type: 'string' },
                },
                required: ['id', 'label', 'summary'],
              },
            },
          },
          required: ['labels'],
        },
      },
    });

    const raw = extractInteractionText(interaction);
    if (!raw) return fallbacks;
    const parsed = JSON.parse(raw) as {
      labels?: Array<{ id?: string; label?: string; summary?: string }>;
    };
    const byId = new Map(
      (parsed.labels || [])
        .filter((entry) => typeof entry?.id === 'string' && typeof entry?.label === 'string')
        .map((entry) => [
          entry.id as string,
          {
            label: String(entry.label).trim().slice(0, 64),
            summary: String(entry.summary || '').trim().slice(0, 220),
          },
        ])
    );

    return fallbacks.map((fb) => {
      const hit = byId.get(fb.id);
      return {
        id: fb.id,
        label: hit?.label || fb.label,
        summary: hit?.summary || fb.summary,
      };
    });
  } catch {
    return fallbacks;
  }
}

export function registerSmartMatchRoutes(app: express.Express): void {
  app.post('/api/smart-match/embed', async (req, res) => {
    const started = Date.now();
    try {
      await requireAuthenticatedUser(req);
      const ai = getGeminiClient();
      const contents = buildEmbeddingContents(req.body || {});
      const embedding = await generateGeminiEmbedding(ai, contents);

      res.json({
        ok: true,
        embedding,
        dimension: embedding.length,
        model: EMBEDDING_MODEL,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      const { status, message } = resolveHttpError(err);
      res.status(status).json({ ok: false, error: message });
    }
  });

  app.post('/api/smart-match/batch-embed', async (req, res) => {
    const started = Date.now();
    try {
      await requireAuthenticatedUser(req);
      const ai = getGeminiClient();
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0) {
        res.status(400).json({ ok: false, error: 'Provide at least one item to embed.' });
        return;
      }
      if (rawItems.length > MAX_BATCH_ITEMS) {
        res.status(400).json({
          ok: false,
          error: `Batch size exceeds limit of ${MAX_BATCH_ITEMS} items per request.`,
        });
        return;
      }

      const results: Array<{ id: string; embedding: number[]; dimension: number }> = [];
      const errors: Array<{ id: string; error: string }> = [];

      // Process in bounded concurrency chunks of 3 to avoid burst rate errors
      for (let i = 0; i < rawItems.length; i += 3) {
        const chunk = rawItems.slice(i, i + 3);
        const settled = await Promise.allSettled(
          chunk.map(async (item: { id?: unknown; text?: unknown; mediaBase64?: unknown; mimeType?: unknown }) => {
            const id = typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : '';
            if (!id) throw new Error('Missing item id.');
            const contents = buildEmbeddingContents(item);
            const embedding = await generateGeminiEmbedding(ai, contents);
            return { id, embedding, dimension: embedding.length };
          })
        );
        for (let k = 0; k < settled.length; k += 1) {
          const outcome = settled[k];
          const fallbackId = String(chunk[k]?.id || `item_${i + k}`);
          if (outcome.status === 'fulfilled') {
            results.push(outcome.value);
          } else {
            errors.push({
              id: fallbackId,
              error:
                outcome.reason instanceof Error
                  ? outcome.reason.message
                  : 'Embedding failed for item.',
            });
          }
        }
      }

      if (results.length === 0 && errors.length > 0) {
        res.status(502).json({
          ok: false,
          error: errors[0].error,
          errors,
        });
        return;
      }

      res.json({
        ok: true,
        results,
        errors,
        model: EMBEDDING_MODEL,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      const { status, message } = resolveHttpError(err);
      res.status(status).json({ ok: false, error: message });
    }
  });

  app.post('/api/smart-match/search', async (req, res) => {
    const started = Date.now();
    try {
      await requireAuthenticatedUser(req);
      const body = req.body || {};
      const items = Array.isArray(body.items) ? body.items : [];
      const filterKind =
        typeof body.filterKind === 'string' && body.filterKind !== 'all'
          ? body.filterKind
          : null;
      const topK =
        typeof body.topK === 'number' && Number.isFinite(body.topK)
          ? Math.max(1, Math.min(100, Math.round(body.topK)))
          : 40;

      let queryEmbedding: number[];
      const hasQueryContent =
        (typeof body.queryText === 'string' && body.queryText.trim().length > 0) ||
        (typeof body.queryMediaBase64 === 'string' && body.queryMediaBase64.trim().length > 0);

      if (hasQueryContent) {
        const ai = getGeminiClient();
        const contents = buildEmbeddingContents({
          text: body.queryText,
          mediaBase64: body.queryMediaBase64,
          mimeType: body.queryMimeType,
        });
        queryEmbedding = await generateGeminiEmbedding(ai, contents);
      } else if (Array.isArray(body.queryEmbedding) && body.queryEmbedding.length > 0) {
        queryEmbedding = l2Normalize(body.queryEmbedding.map((v: unknown) => Number(v)));
      } else {
        res.status(400).json({
          ok: false,
          error: 'Provide a search query (text, photo, audio) or a reference item vector.',
        });
        return;
      }

      const ranked = items
        .filter((item: { id?: unknown; kind?: unknown; embedding?: unknown }) => {
          if (typeof item?.id !== 'string' || !Array.isArray(item?.embedding) || item.embedding.length === 0) {
            return false;
          }
          if (filterKind && item.kind !== filterKind) return false;
          return true;
        })
        .map((item: { id: string; kind?: string; embedding: number[] }) => {
          const similarity = cosineSimilarity(queryEmbedding, item.embedding);
          const scorePct = Math.max(0, Math.min(100, Math.round(similarity * 1000) / 10));
          return {
            id: item.id,
            kind: item.kind || 'note',
            similarity: Number(similarity.toFixed(5)),
            scorePct,
          };
        })
        .sort((a: { similarity: number }, b: { similarity: number }) => b.similarity - a.similarity)
        .slice(0, topK);

      res.json({
        ok: true,
        queryEmbedding,
        matches: ranked,
        model: EMBEDDING_MODEL,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      const { status, message } = resolveHttpError(err);
      res.status(status).json({ ok: false, error: message });
    }
  });

  app.post('/api/smart-match/cluster', async (req, res) => {
    const started = Date.now();
    try {
      await requireAuthenticatedUser(req);
      const body = req.body || {};
      const rawItems: unknown[] = Array.isArray(body.items) ? body.items : [];
      const minSimilarity =
        typeof body.minSimilarity === 'number' ? body.minSimilarity : undefined;

      const cleanItems: ClusterInputItem[] = rawItems
        .filter(
          (i: unknown): i is ClusterInputItem =>
            Boolean(i) &&
            typeof (i as ClusterInputItem).id === 'string' &&
            Array.isArray((i as ClusterInputItem).embedding) &&
            (i as ClusterInputItem).embedding.length > 0
        )
        .map((i: ClusterInputItem) => ({
          id: i.id,
          kind: String(i.kind || 'note'),
          title: String(i.title || 'Untitled'),
          subtitle: typeof i.subtitle === 'string' ? i.subtitle : undefined,
          tags: Array.isArray(i.tags) ? i.tags.map(String) : undefined,
          embedding: i.embedding.map(Number),
        }));

      const { groups, ungrouped, thresholdUsed } = buildVectorClusters(cleanItems, minSimilarity);

      let labeled: Array<{ id: string; label: string; summary: string }> = [];
      if (groups.length > 0) {
        const ai = getGeminiClient();
        labeled = await labelVectorClustersWithGemini(ai, groups);
      }
      const labelMap = new Map(labeled.map((l) => [l.id, l]));

      res.json({
        ok: true,
        clusters: groups.map((g, idx) => {
          const meta = labelMap.get(g.id) || buildDeterministicClusterLabel(g.items, idx);
          return {
            id: g.id,
            label: meta.label,
            summary: meta.summary,
            avgSimilarityPct: g.avgSimilarityPct,
            itemIds: g.items.map((item) => item.id),
          };
        }),
        ungroupedIds: ungrouped.map((u) => u.id),
        thresholdUsed,
        model: EMBEDDING_MODEL,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      const { status, message } = resolveHttpError(err);
      res.status(status).json({ ok: false, error: message });
    }
  });
}
