import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioWaveform,
  Camera,
  CheckCircle2,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useBackOverlay } from '../contexts/NavigationContext';
import {
  batchEmbedItemsWithGemini,
  blobToDataUrl,
  buildBuiltInProductCatalogItems,
  buildItemEmbeddingText,
  clusterSmartMatchWithGemini,
  compressImageFileToDataUrl,
  deleteUserSmartMatchItem,
  embedContentWithGemini,
  GEMINI_EMBEDDING_MODEL,
  saveUserSmartMatchItem,
  searchSmartMatchWithGemini,
  SmartMatchCluster,
  SmartMatchItem,
  SmartMatchItemKind,
  SmartMatchSearchHit,
  subscribeUserSmartMatchItems,
  urlToMediaPayload,
  writeStoreVectorCache,
} from '../services/smartMatchService';

interface SmartMatchStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUid: string;
}

type StudioTab = 'search' | 'groups' | 'add';
type FilterKind = 'all' | SmartMatchItemKind;

const KIND_META: Record<
  SmartMatchItemKind,
  { label: string; icon: React.ComponentType<{ className?: string }>; badgeClass: string }
> = {
  note: {
    label: 'Note',
    icon: FileText,
    badgeClass: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  },
  photo: {
    label: 'Photo',
    icon: ImageIcon,
    badgeClass: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
  },
  audio: {
    label: 'Audio',
    icon: AudioWaveform,
    badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  },
  product: {
    label: 'Product',
    icon: ShoppingBag,
    badgeClass: 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/30',
  },
};

const QUICK_MEANING_PROMPTS = [
  'fiery golden royal bird or phoenix',
  'mystical moonlit fox or star spirit',
  'frosted dark emerald glow aesthetic',
  'racing adventure & high speed energy',
];

function makeNewDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export const SmartMatchStudioModal: React.FC<SmartMatchStudioModalProps> = ({
  isOpen,
  onClose,
  currentUid,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('search');
  useBackOverlay(isOpen, onClose, 'smart_match_studio');

  // Library state
  const [userItems, setUserItems] = useState<SmartMatchItem[]>([]);
  const [catalogItems, setCatalogItems] = useState<SmartMatchItem[]>(() =>
    buildBuiltInProductCatalogItems(currentUid)
  );
  const [includeStoreCatalog, setIncludeStoreCatalog] = useState(true);
  const [filterKind, setFilterKind] = useState<FilterKind>('all');

  // Multimodal Query state
  const [queryText, setQueryText] = useState('');
  const [queryMedia, setQueryMedia] = useState<{
    dataUrl: string;
    mimeType: string;
    label: string;
    kind: 'photo' | 'audio';
  } | null>(null);
  const [referenceMatchItem, setReferenceMatchItem] = useState<SmartMatchItem | null>(null);
  const [searchHits, setSearchHits] = useState<SmartMatchSearchHit[] | null>(null);
  const [searchLatencyMs, setSearchLatencyMs] = useState<number | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  // Batch Indexing state
  const [isIndexingAll, setIsIndexingAll] = useState(false);
  const [indexingProgress, setIndexingProgress] = useState<{ done: number; total: number } | null>(null);

  // Clustering state
  const [clusters, setClusters] = useState<SmartMatchCluster[]>([]);
  const [ungroupedIds, setUngroupedIds] = useState<string[]>([]);
  const [clusterStrictness, setClusterStrictness] = useState<'broad' | 'balanced' | 'tight'>('balanced');
  const [isClustering, setIsClustering] = useState(false);
  const [clusterExecuted, setClusterExecuted] = useState(false);

  // Add Item Form state
  const [newKind, setNewKind] = useState<SmartMatchItemKind>('note');
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newTextContent, setNewTextContent] = useState('');
  const [newPriceLabel, setNewPriceLabel] = useState('');
  const [newTagsInput, setNewTagsInput] = useState('');
  const [newMedia, setNewMedia] = useState<{ dataUrl: string; mimeType: string; name: string } | null>(
    null
  );
  const [isSavingItem, setIsSavingItem] = useState(false);

  // Voice recording state (shared cleanly between search query & new audio item)
  const [recordingTarget, setRecordingTarget] = useState<'query' | 'new' | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingTimerRef = useRef<number | null>(null);

  // Feedback banner
  const [statusError, setStatusError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  const queryPhotoInputRef = useRef<HTMLInputElement>(null);
  const queryAudioInputRef = useRef<HTMLInputElement>(null);
  const newPhotoInputRef = useRef<HTMLInputElement>(null);
  const newAudioInputRef = useRef<HTMLInputElement>(null);

  // Live Firestore subscription for user items
  useEffect(() => {
    if (!isOpen || !currentUid) return;
    setCatalogItems(buildBuiltInProductCatalogItems(currentUid));
    const unsub = subscribeUserSmartMatchItems(
      currentUid,
      (items) => {
        setUserItems(items);
      },
      (err) => {
        setStatusError(err.message || 'Unable to load Smart Match library.');
      }
    );
    return () => {
      unsub();
    };
  }, [isOpen, currentUid]);

  // Cleanup active mic stream when modal closes
  useEffect(() => {
    if (!isOpen) {
      stopActiveRecording(false);
    }
    return () => {
      stopActiveRecording(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const combinedItems = useMemo(() => {
    return includeStoreCatalog ? [...userItems, ...catalogItems] : [...userItems];
  }, [userItems, catalogItems, includeStoreCatalog]);

  const itemsById = useMemo(() => {
    const map = new Map<string, SmartMatchItem>();
    for (const item of combinedItems) map.set(item.id, item);
    return map;
  }, [combinedItems]);

  const unindexedItems = useMemo(
    () => combinedItems.filter((item) => !Array.isArray(item.embedding) || item.embedding.length === 0),
    [combinedItems]
  );

  const indexedItems = useMemo(
    () => combinedItems.filter((item) => Array.isArray(item.embedding) && item.embedding.length > 0),
    [combinedItems]
  );

  const visibleItems = useMemo(() => {
    if (searchHits) {
      return searchHits
        .map((hit) => {
          const item = itemsById.get(hit.id);
          if (!item) return null;
          if (filterKind !== 'all' && item.kind !== filterKind) return null;
          return { item, hit };
        })
        .filter((x): x is { item: SmartMatchItem; hit: SmartMatchSearchHit } => Boolean(x));
    }

    return combinedItems
      .filter((item) => filterKind === 'all' || item.kind === filterKind)
      .map((item) => ({ item, hit: null as SmartMatchSearchHit | null }));
  }, [searchHits, itemsById, filterKind, combinedItems]);

  function stopActiveRecording(saveResult = true) {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      if (!saveResult) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
      }
      try {
        recorder.stop();
      } catch {
        // ignore stop errors
      }
    }
    mediaRecorderRef.current = null;
    if (recordingStreamRef.current) {
      for (const track of recordingStreamRef.current.getTracks()) {
        track.stop();
      }
      recordingStreamRef.current = null;
    }
    if (!saveResult) {
      setRecordingTarget(null);
      setRecordingSeconds(0);
      recordingChunksRef.current = [];
    }
  }

  async function startVoiceRecording(target: 'query' | 'new') {
    setStatusError('');
    if (recordingTarget) {
      stopActiveRecording(false);
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatusError('Microphone recording is unavailable in this browser. Upload an audio file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : 'audio/webm';

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      mediaRecorderRef.current = recorder;
      setRecordingTarget(target);
      setRecordingSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordingChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordingChunksRef.current, { type: mime });
        recordingChunksRef.current = [];
        setRecordingTarget(null);
        setRecordingSeconds(0);

        if (blob.size === 0) return;
        if (blob.size > 4_800_000) {
          setStatusError('Recorded audio exceeds 4.8 MB limit. Please record a shorter clip.');
          return;
        }
        try {
          const { dataUrl, mimeType } = await blobToDataUrl(blob);
          const cleanMime = mimeType.split(';')[0] || 'audio/webm';
          if (target === 'query') {
            setQueryMedia({
              dataUrl,
              mimeType: cleanMime,
              label: `Recorded Voice Query (${Math.round(blob.size / 1024)} KB)`,
              kind: 'audio',
            });
            setReferenceMatchItem(null);
          } else {
            setNewMedia({
              dataUrl,
              mimeType: cleanMime,
              name: `Voice Recording (${Math.round(blob.size / 1024)} KB)`,
            });
          }
        } catch (err) {
          setStatusError(err instanceof Error ? err.message : 'Failed processing audio recording.');
        }
      };

      recorder.start(250);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((sec) => {
          if (sec >= 44) {
            stopActiveRecording(true);
            return 0;
          }
          return sec + 1;
        });
      }, 1000);
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : 'Microphone permission denied for audio matching.'
      );
      setRecordingTarget(null);
    }
  }

  async function indexMissingItems(targetItems: SmartMatchItem[]): Promise<SmartMatchItem[]> {
    if (targetItems.length === 0) return [];
    setIsIndexingAll(true);
    setIndexingProgress({ done: 0, total: targetItems.length });
    setStatusError('');

    const updatedStoreVectors: Record<string, { embedding: number[]; model: string }> = {};
    const newlyIndexed: SmartMatchItem[] = [];
    const CHUNK = 8;

    try {
      for (let i = 0; i < targetItems.length; i += CHUNK) {
        const slice = targetItems.slice(i, i + CHUNK);
        const batchPayload = await Promise.all(
          slice.map(async (item) => {
            let mediaBase64: string | undefined;
            let mimeType: string | undefined;
            if (item.mediaDataUrl) {
              const payload = await urlToMediaPayload(item.mediaDataUrl, item.mimeType || 'image/jpeg');
              if (payload) {
                mediaBase64 = payload.dataUrl;
                mimeType = payload.mimeType;
              }
            }
            return {
              id: item.id,
              text: buildItemEmbeddingText(item),
              mediaBase64,
              mimeType,
            };
          })
        );

        const { results, errors } = await batchEmbedItemsWithGemini(batchPayload);
        const vectorById = new Map(results.map((r) => [r.id, r.embedding]));

        for (const item of slice) {
          const vec = vectorById.get(item.id);
          if (!vec) continue;
          const nextItem: SmartMatchItem = {
            ...item,
            embedding: vec,
            embeddingModel: GEMINI_EMBEDDING_MODEL,
            embeddingDim: vec.length,
            updatedAtMs: Date.now(),
          };
          newlyIndexed.push(nextItem);
          if (item.source === 'store') {
            updatedStoreVectors[item.id] = {
              embedding: vec,
              model: GEMINI_EMBEDDING_MODEL,
            };
          } else {
            await saveUserSmartMatchItem(currentUid, nextItem);
          }
        }

        if (Object.keys(updatedStoreVectors).length > 0) {
          writeStoreVectorCache(updatedStoreVectors);
          setCatalogItems((prev) =>
            prev.map((c) =>
              updatedStoreVectors[c.id]
                ? {
                    ...c,
                    embedding: updatedStoreVectors[c.id].embedding,
                    embeddingModel: updatedStoreVectors[c.id].model,
                    embeddingDim: updatedStoreVectors[c.id].embedding.length,
                  }
                : c
            )
          );
        }

        if (results.length === 0 && errors.length > 0) {
          throw new Error(errors[0].error);
        }

        setIndexingProgress({
          done: Math.min(targetItems.length, i + slice.length),
          total: targetItems.length,
        });
      }

      setStatusNotice(
        `Indexed ${newlyIndexed.length} item${newlyIndexed.length === 1 ? '' : 's'} with Gemini Embedding 2.`
      );
      return newlyIndexed;
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Indexing failed.');
      return newlyIndexed;
    } finally {
      setIsIndexingAll(false);
      setIndexingProgress(null);
    }
  }

  async function runSmartSearch(overrideText?: string) {
    const activeText = typeof overrideText === 'string' ? overrideText : queryText;
    if (!activeText.trim() && !queryMedia) {
      setStatusError('Enter a search description, upload a photo, or record/upload audio.');
      return;
    }

    setStatusError('');
    setStatusNotice('');
    setReferenceMatchItem(null);
    setIsSearching(true);

    try {
      // Ensure any unindexed items are embedded first so search covers the whole library
      let searchablePool = [...combinedItems];
      const missing = searchablePool.filter(
        (i) => !Array.isArray(i.embedding) || i.embedding.length === 0
      );
      if (missing.length > 0) {
        const fresh = await indexMissingItems(missing);
        const freshMap = new Map(fresh.map((f) => [f.id, f]));
        searchablePool = searchablePool.map((item) => freshMap.get(item.id) || item);
      }

      const readyPool = searchablePool.filter(
        (i) => Array.isArray(i.embedding) && i.embedding.length > 0
      );
      if (readyPool.length === 0) {
        throw new Error('No indexed items available to search yet. Add an item first.');
      }

      const { matches, latencyMs } = await searchSmartMatchWithGemini({
        queryText: activeText.trim() || undefined,
        queryMediaDataUrl: queryMedia?.dataUrl,
        queryMimeType: queryMedia?.mimeType,
        items: readyPool,
        filterKind: 'all',
        topK: 40,
      });

      setSearchHits(matches);
      setSearchLatencyMs(latencyMs);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Smart search failed.');
    } finally {
      setIsSearching(false);
    }
  }

  async function handleFindSimilarItem(target: SmartMatchItem) {
    setStatusError('');
    setStatusNotice('');
    setActiveTab('search');
    setIsSearching(true);

    try {
      let ensuredTarget = target;
      let searchablePool = [...combinedItems];

      const missing = searchablePool.filter(
        (i) => !Array.isArray(i.embedding) || i.embedding.length === 0
      );
      if (missing.length > 0) {
        const fresh = await indexMissingItems(missing);
        const freshMap = new Map(fresh.map((f) => [f.id, f]));
        searchablePool = searchablePool.map((item) => freshMap.get(item.id) || item);
        ensuredTarget = freshMap.get(target.id) || target;
      }

      if (!Array.isArray(ensuredTarget.embedding) || ensuredTarget.embedding.length === 0) {
        throw new Error('Could not obtain Gemini Embedding 2 vector for this item.');
      }

      setReferenceMatchItem(ensuredTarget);
      setQueryText('');
      setQueryMedia(null);

      const { matches, latencyMs } = await searchSmartMatchWithGemini({
        queryEmbedding: ensuredTarget.embedding,
        items: searchablePool.filter((i) => Array.isArray(i.embedding) && i.embedding.length > 0),
        filterKind: 'all',
        topK: 40,
      });

      setSearchHits(matches);
      setSearchLatencyMs(latencyMs);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Similarity match failed.');
    } finally {
      setIsSearching(false);
    }
  }

  async function handleRunClustering() {
    setStatusError('');
    setStatusNotice('');
    setIsClustering(true);

    try {
      let pool = [...combinedItems];
      const missing = pool.filter((i) => !Array.isArray(i.embedding) || i.embedding.length === 0);
      if (missing.length > 0) {
        const fresh = await indexMissingItems(missing);
        const freshMap = new Map(fresh.map((f) => [f.id, f]));
        pool = pool.map((i) => freshMap.get(i.id) || i);
      }

      const ready = pool.filter((i) => Array.isArray(i.embedding) && i.embedding.length > 0);
      if (ready.length < 2) {
        throw new Error('Need at least 2 indexed items to group by similarity.');
      }

      const minSimilarity =
        clusterStrictness === 'broad'
          ? 0.44
          : clusterStrictness === 'tight'
            ? 0.65
            : undefined;

      const res = await clusterSmartMatchWithGemini(ready, minSimilarity);
      setClusters(res.clusters);
      setUngroupedIds(res.ungroupedIds);
      setClusterExecuted(true);
      setStatusNotice(
        `Formed ${res.clusters.length} smart group${res.clusters.length === 1 ? '' : 's'} across ${ready.length} items.`
      );
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Smart grouping failed.');
    } finally {
      setIsClustering(false);
    }
  }

  async function handleSaveNewItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) {
      setStatusError('Please enter a title for your item.');
      return;
    }
    if ((newKind === 'photo' || newKind === 'audio') && !newMedia && !newTextContent.trim()) {
      setStatusError(
        `Upload a ${newKind === 'photo' ? 'photo' : 'audio clip'} or add descriptive text.`
      );
      return;
    }

    setStatusError('');
    setStatusNotice('');
    setIsSavingItem(true);

    try {
      const tags = newTagsInput
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 12);

      const now = Date.now();
      const draft: SmartMatchItem = {
        id: makeNewDocId(newKind),
        uid: currentUid,
        kind: newKind,
        source: 'user',
        title: newTitle.trim(),
        subtitle: newSubtitle.trim() || undefined,
        textContent: newTextContent.trim() || undefined,
        mediaDataUrl: newMedia?.dataUrl,
        mimeType: newMedia?.mimeType,
        priceLabel: newKind === 'product' && newPriceLabel.trim() ? newPriceLabel.trim() : undefined,
        tags,
        embeddingModel: GEMINI_EMBEDDING_MODEL,
        createdAtMs: now,
        updatedAtMs: now,
      };

      const { embedding, dimension, model } = await embedContentWithGemini({
        text: buildItemEmbeddingText(draft),
        mediaDataUrl: draft.mediaDataUrl,
        mimeType: draft.mimeType,
      });

      draft.embedding = embedding;
      draft.embeddingDim = dimension;
      draft.embeddingModel = model;

      await saveUserSmartMatchItem(currentUid, draft);

      setNewTitle('');
      setNewSubtitle('');
      setNewTextContent('');
      setNewPriceLabel('');
      setNewTagsInput('');
      setNewMedia(null);
      setStatusNotice(`Saved "${draft.title}" and indexed with Gemini Embedding 2.`);
      setActiveTab('search');
      setSearchHits(null);
      setReferenceMatchItem(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed saving and indexing item.');
    } finally {
      setIsSavingItem(false);
    }
  }

  async function handleQueryPhotoPicked(file?: File) {
    if (!file) return;
    setStatusError('');
    try {
      const { dataUrl, mimeType } = await compressImageFileToDataUrl(file);
      setQueryMedia({
        dataUrl,
        mimeType,
        label: file.name,
        kind: 'photo',
      });
      setReferenceMatchItem(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not read image.');
    }
  }

  async function handleQueryAudioPicked(file?: File) {
    if (!file) return;
    if (file.size > 4_800_000) {
      setStatusError('Audio file must be 4.8 MB or smaller.');
      return;
    }
    setStatusError('');
    try {
      const { dataUrl, mimeType } = await blobToDataUrl(file);
      setQueryMedia({
        dataUrl,
        mimeType: mimeType.split(';')[0] || 'audio/mpeg',
        label: file.name,
        kind: 'audio',
      });
      setReferenceMatchItem(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not read audio file.');
    }
  }

  async function handleNewPhotoPicked(file?: File) {
    if (!file) return;
    setStatusError('');
    try {
      const { dataUrl, mimeType } = await compressImageFileToDataUrl(file);
      setNewMedia({ dataUrl, mimeType, name: file.name });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not process image.');
    }
  }

  async function handleNewAudioPicked(file?: File) {
    if (!file) return;
    if (file.size > 4_800_000) {
      setStatusError('Audio file must be 4.8 MB or smaller so it saves cleanly to your vault.');
      return;
    }
    setStatusError('');
    try {
      const { dataUrl, mimeType } = await blobToDataUrl(file);
      setNewMedia({
        dataUrl,
        mimeType: mimeType.split(';')[0] || 'audio/mpeg',
        name: file.name,
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not read audio file.');
    }
  }

  async function handleDeleteItem(item: SmartMatchItem) {
    if (item.source === 'store') return;
    try {
      await deleteUserSmartMatchItem(currentUid, item.id);
      if (referenceMatchItem?.id === item.id) {
        setReferenceMatchItem(null);
        setSearchHits(null);
      }
      setStatusNotice(`Removed "${item.title}".`);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not delete item.');
    }
  }

  function clearSearch() {
    setQueryText('');
    setQueryMedia(null);
    setReferenceMatchItem(null);
    setSearchHits(null);
    setSearchLatencyMs(null);
    setStatusError('');
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-50 dark:bg-[#0B141A] text-slate-900 dark:text-[#E9EDEF]"
      role="dialog"
      aria-modal="true"
      aria-label="Smart Search & Match"
    >
      {/* Top Native Header */}
      <header className="shrink-0 px-3 sm:px-5 pt-3 pb-2.5 bg-white dark:bg-[#111B21] border-b border-slate-200 dark:border-[#202C33]">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#25D366] shrink-0" />
                <h1 className="text-base sm:text-lg font-display font-bold truncate">
                  Smart Search &amp; Match
                </h1>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-[#8696A0] truncate">
                Search, group &amp; match notes, photos, audio &amp; products with Gemini Embedding 2
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {unindexedItems.length > 0 ? (
              <button
                type="button"
                disabled={isIndexingAll}
                onClick={() => void indexMissingItems(unindexedItems)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:brightness-105 disabled:opacity-60 transition-all"
              >
                {isIndexingAll ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>
                      Indexing {indexingProgress ? `${indexingProgress.done}/${indexingProgress.total}` : '...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Index Library ({unindexedItems.length})</span>
                  </>
                )}
              </button>
            ) : (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#25D366]/10 text-[#25D366] text-[11px] font-medium border border-[#25D366]/25">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{indexedItems.length} Indexed</span>
              </span>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-5xl mx-auto mt-2.5 flex items-center gap-1.5">
          {[
            { id: 'search' as const, label: 'Search & Match', icon: Search },
            { id: 'groups' as const, label: 'Smart Groups', icon: Layers },
            { id: 'add' as const, label: 'Add Item', icon: Plus },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 sm:px-5 py-4">
        <div className="max-w-5xl mx-auto space-y-4">
          {statusError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>{statusError}</span>
              <button type="button" onClick={() => setStatusError('')} aria-label="Dismiss error">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {statusNotice && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 text-xs text-emerald-700 dark:text-[#25D366] flex items-center justify-between gap-2">
              <span>{statusNotice}</span>
              <button type="button" onClick={() => setStatusNotice('')} aria-label="Dismiss notice">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'search' && (
            <>
              {/* Multimodal Search Bar */}
              <section className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] space-y-3 shadow-sm">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSmartSearch();
                  }}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <div className="relative flex-1 flex items-center">
                    <Search className="w-4 h-4 text-slate-400 dark:text-[#8696A0] absolute left-3.5 pointer-events-none" />
                    <input
                      type="text"
                      value={queryText}
                      onChange={(e) => setQueryText(e.target.value)}
                      placeholder="Search by meaning, visual vibe, product idea, or audio topic..."
                      className="w-full h-11 pl-10 pr-9 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]/60"
                    />
                    {(queryText || queryMedia || searchHits) && (
                      <button
                        type="button"
                        onClick={clearSearch}
                        aria-label="Clear search"
                        className="absolute right-2.5 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-[#E9EDEF]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      ref={queryPhotoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void handleQueryPhotoPicked(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => queryPhotoInputRef.current?.click()}
                      title="Search using a photo"
                      className="h-11 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-medium flex items-center gap-1.5 transition-colors"
                    >
                      <Camera className="w-4 h-4 text-purple-400" />
                      <span className="hidden md:inline">Photo</span>
                    </button>

                    <input
                      ref={queryAudioInputRef}
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        void handleQueryAudioPicked(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => queryAudioInputRef.current?.click()}
                      title="Search using an audio file"
                      className="h-11 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-medium flex items-center gap-1.5 transition-colors"
                    >
                      <Upload className="w-4 h-4 text-amber-400" />
                      <span className="hidden md:inline">Audio</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        recordingTarget === 'query'
                          ? stopActiveRecording(true)
                          : void startVoiceRecording('query')
                      }
                      title="Record voice query"
                      className={`h-11 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        recordingTarget === 'query'
                          ? 'bg-rose-500 text-white animate-pulse'
                          : 'bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                      }`}
                    >
                      {recordingTarget === 'query' ? (
                        <>
                          <Square className="w-3.5 h-3.5" />
                          <span>{recordingSeconds}s</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4 text-rose-400" />
                          <span className="hidden md:inline">Speak</span>
                        </>
                      )}
                    </button>

                    <button
                      type="submit"
                      disabled={isSearching || isIndexingAll}
                      className="h-11 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:brightness-105 disabled:opacity-60 flex items-center gap-1.5 transition-all"
                    >
                      {isSearching ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      <span>Match</span>
                    </button>
                  </div>
                </form>

                {/* Attached query photo / audio preview */}
                {queryMedia && (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {queryMedia.kind === 'photo' ? (
                        <img
                          src={queryMedia.dataUrl}
                          alt="Query preview"
                          className="w-11 h-11 rounded-lg object-cover shrink-0 border border-slate-300 dark:border-[#2A3942]"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-amber-500/15 flex items-center justify-center shrink-0">
                          <AudioWaveform className="w-5 h-5 text-amber-400" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{queryMedia.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                          Multimodal visual/audio match ready — click Match to rank your library
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQueryMedia(null)}
                      aria-label="Remove attachment"
                      className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-[#2A3942]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Active Find Similar banner */}
                {referenceMatchItem && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 text-xs">
                    <span className="truncate">
                      Matching items similar to{' '}
                      <strong className="text-[#25D366]">{referenceMatchItem.title}</strong>
                      {searchLatencyMs !== null ? ` (${searchLatencyMs}ms)` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={clearSearch}
                      className="text-[11px] font-semibold text-[#25D366] hover:underline shrink-0"
                    >
                      Reset
                    </button>
                  </div>
                )}

                {/* Quick suggestion triggers + Filters */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `All (${combinedItems.length})` },
                        { id: 'note', label: 'Notes' },
                        { id: 'photo', label: 'Photos' },
                        { id: 'audio', label: 'Audio' },
                        { id: 'product', label: 'Products' },
                      ] as Array<{ id: FilterKind; label: string }>
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFilterKind(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                          filterKind === f.id
                            ? 'bg-slate-900 text-white dark:bg-[#2A3942] dark:text-[#25D366]'
                            : 'bg-slate-100 dark:bg-[#182229] text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8696A0] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeStoreCatalog}
                      onChange={(e) => setIncludeStoreCatalog(e.target.checked)}
                      className="accent-[#25D366] rounded"
                    />
                    <span>Include Store &amp; Marketplace Products</span>
                  </label>
                </div>

                {!searchHits && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-[#202C33]">
                    <span className="text-[11px] text-slate-400 dark:text-[#8696A0] mr-1">Try:</span>
                    {QUICK_MEANING_PROMPTS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          setQueryText(sample);
                          void runSmartSearch(sample);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#182229] hover:bg-slate-200 dark:hover:bg-[#202C33] text-[11px] text-slate-700 dark:text-[#D1D7DB] transition-colors"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Results / Library Grid */}
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8696A0] px-1">
                <span>
                  {searchHits
                    ? `${visibleItems.length} semantic & visual matches ranked by similarity${
                        searchLatencyMs !== null ? ` · ${searchLatencyMs}ms` : ''
                      }`
                    : `Showing ${visibleItems.length} item${visibleItems.length === 1 ? '' : 's'} (${userItems.length} personal, ${
                        includeStoreCatalog ? catalogItems.length : 0
                      } catalog)`}
                </span>
                {userItems.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('add')}
                    className="text-[#25D366] font-semibold hover:underline"
                  >
                    + Add your first note, photo or audio
                  </button>
                )}
              </div>

              {visibleItems.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] text-center space-y-2">
                  <Sparkles className="w-8 h-8 text-[#25D366] mx-auto opacity-80" />
                  <p className="text-sm font-semibold">No matching items in this filter</p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Switch to All types, clear your query, or add new notes, photos, audio, or products.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {visibleItems.map(({ item, hit }) => {
                    const meta = KIND_META[item.kind];
                    const KindIcon = meta.icon;
                    const hasVector = Array.isArray(item.embedding) && item.embedding.length > 0;
                    const isSelfMatch = referenceMatchItem?.id === item.id;

                    return (
                      <article
                        key={item.id}
                        className={`rounded-2xl bg-white dark:bg-[#111B21] border overflow-hidden flex flex-col justify-between transition-all ${
                          isSelfMatch
                            ? 'border-[#25D366] ring-1 ring-[#25D366]/40'
                            : 'border-slate-200 dark:border-[#202C33] hover:border-slate-300 dark:hover:border-[#2A3942]'
                        }`}
                      >
                        <div>
                          {/* Media Preview */}
                          {item.mediaDataUrl && item.kind !== 'audio' && (
                            <div className="relative h-40 w-full bg-slate-900 overflow-hidden">
                              <img
                                src={item.mediaDataUrl}
                                alt={item.title}
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                              {hit && (
                                <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-lg bg-black/75 backdrop-blur text-[#25D366] text-[11px] font-bold">
                                  {hit.scorePct}% Match
                                </span>
                              )}
                            </div>
                          )}

                          <div className="p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase tracking-wide ${meta.badgeClass}`}
                              >
                                <KindIcon className="w-3 h-3" />
                                <span>{meta.label}</span>
                              </span>

                              {(!item.mediaDataUrl || item.kind === 'audio') && hit && (
                                <span className="px-2 py-0.5 rounded-md bg-[#25D366]/15 text-[#25D366] text-[11px] font-bold">
                                  {hit.scorePct}% Match
                                </span>
                              )}
                              {!hit && item.priceLabel && (
                                <span className="text-[11px] font-semibold text-amber-500">
                                  {item.priceLabel}
                                </span>
                              )}
                            </div>

                            <div>
                              <h3 className="text-sm font-bold leading-snug line-clamp-1">
                                {item.title}
                              </h3>
                              {item.subtitle && (
                                <p className="text-[11px] text-slate-500 dark:text-[#8696A0] line-clamp-1 mt-0.5">
                                  {item.subtitle}
                                </p>
                              )}
                            </div>

                            {item.kind === 'audio' && item.mediaDataUrl && (
                              <audio
                                controls
                                src={item.mediaDataUrl}
                                className="w-full h-9 mt-1 rounded-lg"
                              />
                            )}

                            {item.textContent && (
                              <p className="text-xs text-slate-600 dark:text-[#AEBAC1] line-clamp-3 leading-relaxed">
                                {item.textContent}
                              </p>
                            )}

                            {item.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {item.tags.slice(0, 4).map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#182229] text-[10px] text-slate-500 dark:text-[#8696A0]"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="px-3.5 py-2.5 bg-slate-50/70 dark:bg-[#182229]/60 border-t border-slate-100 dark:border-[#202C33] flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => void handleFindSimilarItem(item)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00A884] dark:text-[#25D366] hover:underline"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Find Similar</span>
                          </button>

                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-medium ${
                                hasVector
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-400 dark:text-[#8696A0]'
                              }`}
                            >
                              {hasVector ? `${item.embeddingDim || item.embedding?.length}d vec` : 'Not indexed'}
                            </span>
                            {item.source !== 'store' && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteItem(item)}
                                aria-label={`Delete ${item.title}`}
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {activeTab === 'groups' && (
            <div className="space-y-4">
              <section className="p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold flex items-center gap-2">
                    <FolderKanban className="w-4 h-4 text-[#25D366]" />
                    <span>Automatic Cross-Modal Smart Groups</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                    Clusters your notes, photos, audio clips, and products by Gemini Embedding 2 vector similarity.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={clusterStrictness}
                    onChange={(e) =>
                      setClusterStrictness(e.target.value as 'broad' | 'balanced' | 'tight')
                    }
                    aria-label="Grouping tightness"
                    className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium border border-slate-200 dark:border-[#2A3942]"
                  >
                    <option value="broad">Broad Themes</option>
                    <option value="balanced">Balanced (Auto)</option>
                    <option value="tight">Tight Matches</option>
                  </select>

                  <button
                    type="button"
                    disabled={isClustering || isIndexingAll}
                    onClick={() => void handleRunClustering()}
                    className="h-10 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:brightness-105 disabled:opacity-60 flex items-center gap-1.5"
                  >
                    {isClustering ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Layers className="w-4 h-4" />
                    )}
                    <span>{clusterExecuted ? 'Re-Group Items' : 'Group by Meaning'}</span>
                  </button>
                </div>
              </section>

              {!clusterExecuted ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] text-center space-y-2">
                  <Layers className="w-8 h-8 text-[#25D366] mx-auto opacity-80" />
                  <p className="text-sm font-semibold">Ready to discover hidden connections</p>
                  <p className="text-xs text-slate-500 dark:text-[#8696A0] max-w-md mx-auto">
                    Click <strong>Group by Meaning</strong> to automatically organize related notes, photos, voice recordings, and store products together.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {clusters.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] text-center text-xs text-slate-500 dark:text-[#8696A0]">
                      No multi-item clusters met this strictness level. Try switching to <strong>Broad Themes</strong> or adding more related items.
                    </div>
                  ) : (
                    clusters.map((cluster) => {
                      const members = cluster.itemIds
                        .map((id) => itemsById.get(id))
                        .filter((x): x is SmartMatchItem => Boolean(x));

                      return (
                        <section
                          key={cluster.id}
                          className="p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                                {cluster.label}
                              </h3>
                              <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                                {cluster.summary}
                              </p>
                            </div>
                            <span className="px-2.5 py-1 rounded-lg bg-[#25D366]/15 text-[#25D366] text-[11px] font-bold shrink-0">
                              {members.length} items · {cluster.avgSimilarityPct}% cohesion
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {members.map((item) => {
                              const meta = KIND_META[item.kind];
                              const KindIcon = meta.icon;
                              return (
                                <div
                                  key={item.id}
                                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#182229] border border-slate-200/80 dark:border-[#2A3942] flex items-center gap-2.5"
                                >
                                  {item.mediaDataUrl && item.kind !== 'audio' ? (
                                    <img
                                      src={item.mediaDataUrl}
                                      alt={item.title}
                                      className="w-12 h-12 rounded-lg object-cover shrink-0"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-lg bg-slate-200 dark:bg-[#202C33] flex items-center justify-center shrink-0">
                                      <KindIcon className="w-5 h-5 text-[#25D366]" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[10px] uppercase font-bold text-slate-400 dark:text-[#8696A0]">
                                        {meta.label}
                                      </span>
                                    </div>
                                    <p className="text-xs font-semibold truncate">{item.title}</p>
                                    <button
                                      type="button"
                                      onClick={() => void handleFindSimilarItem(item)}
                                      className="text-[11px] text-[#00A884] dark:text-[#25D366] font-semibold hover:underline mt-0.5"
                                    >
                                      Match similar
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })
                  )}

                  {ungroupedIds.length > 0 && (
                    <section className="p-4 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] space-y-2">
                      <h4 className="text-xs font-bold text-slate-500 dark:text-[#8696A0] uppercase tracking-wide">
                        Unique / Standalone Items ({ungroupedIds.length})
                      </h4>
                      <div className="flex flex-wrap gap-2">
                        {ungroupedIds.map((id) => {
                          const item = itemsById.get(id);
                          if (!item) return null;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => void handleFindSimilarItem(item)}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-[#182229] text-xs hover:border-[#25D366] border border-transparent transition-colors"
                            >
                              {item.title}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'add' && (
            <form
              onSubmit={(e) => void handleSaveNewItem(e)}
              className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#202C33] space-y-4 max-w-2xl mx-auto"
            >
              <div>
                <h2 className="text-sm font-bold">Add Multimodal Item to Smart Vault</h2>
                <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
                  Automatically indexed with Gemini Embedding 2 so you can search, match, or group across modalities.
                </p>
              </div>

              {/* Kind Selector */}
              <div className="grid grid-cols-4 gap-2">
                {(['note', 'photo', 'audio', 'product'] as SmartMatchItemKind[]).map((kind) => {
                  const meta = KIND_META[kind];
                  const Icon = meta.icon;
                  const selected = newKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        setNewKind(kind);
                        setNewMedia(null);
                      }}
                      className={`py-2.5 px-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
                        selected
                          ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                          : 'bg-slate-50 dark:bg-[#182229] border-slate-200 dark:border-[#2A3942] text-slate-600 dark:text-[#8696A0]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold">Title *</span>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder={
                      newKind === 'note'
                        ? 'e.g. Kyoto Evening Sketch Idea'
                        : newKind === 'photo'
                          ? 'e.g. Neon Rain Street Shot'
                          : newKind === 'audio'
                            ? 'e.g. Acoustic Guitar Riff Idea'
                            : 'e.g. Midnight Emerald Lamp'
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm focus:outline-none focus:ring-2 focus:ring-[#25D366]/60"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold">
                    {newKind === 'product' ? 'Price / XP Cost' : 'Category or Subtitle'}
                  </span>
                  <input
                    type="text"
                    maxLength={newKind === 'product' ? 48 : 200}
                    value={newKind === 'product' ? newPriceLabel : newSubtitle}
                    onChange={(e) =>
                      newKind === 'product'
                        ? setNewPriceLabel(e.target.value)
                        : setNewSubtitle(e.target.value)
                    }
                    placeholder={
                      newKind === 'product'
                        ? 'e.g. $24 or 500 Coins'
                        : 'Optional short context'
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm focus:outline-none focus:ring-2 focus:ring-[#25D366]/60"
                  />
                </label>
              </div>

              {(newKind === 'photo' || newKind === 'product') && (
                <div className="space-y-2">
                  <span className="block text-xs font-semibold">
                    {newKind === 'photo' ? 'Photo Image' : 'Product Photo (Optional)'}
                  </span>
                  <input
                    ref={newPhotoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleNewPhotoPicked(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  {newMedia ? (
                    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942]">
                      <img
                        src={newMedia.dataUrl}
                        alt="Upload preview"
                        className="w-16 h-16 rounded-lg object-cover shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold truncate">{newMedia.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                          Compressed &amp; ready for visual embedding
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNewMedia(null)}
                        className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-[#2A3942]"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => newPhotoInputRef.current?.click()}
                      className="w-full py-5 rounded-xl border border-dashed border-slate-300 dark:border-[#2A3942] hover:border-[#25D366] flex flex-col items-center gap-1.5 text-xs text-slate-500 dark:text-[#8696A0] transition-colors"
                    >
                      <Camera className="w-5 h-5 text-[#25D366]" />
                      <span>Choose photo from device</span>
                    </button>
                  )}
                </div>
              )}

              {newKind === 'audio' && (
                <div className="space-y-2">
                  <span className="block text-xs font-semibold">Audio Clip (File or Voice Recording)</span>
                  <input
                    ref={newAudioInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleNewAudioPicked(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  {newMedia ? (
                    <div className="p-3 rounded-xl bg-slate-100 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold truncate">{newMedia.name}</span>
                        <button
                          type="button"
                          onClick={() => setNewMedia(null)}
                          className="text-xs text-rose-400 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                      <audio controls src={newMedia.dataUrl} className="w-full h-9" />
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => newAudioInputRef.current?.click()}
                        className="py-4 px-3 rounded-xl border border-dashed border-slate-300 dark:border-[#2A3942] hover:border-[#25D366] flex flex-col items-center gap-1 text-xs"
                      >
                        <Upload className="w-4 h-4 text-amber-400" />
                        <span>Upload Audio</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          recordingTarget === 'new'
                            ? stopActiveRecording(true)
                            : void startVoiceRecording('new')
                        }
                        className={`py-4 px-3 rounded-xl border flex flex-col items-center gap-1 text-xs ${
                          recordingTarget === 'new'
                            ? 'bg-rose-500/15 border-rose-500 text-rose-400 animate-pulse'
                            : 'border-dashed border-slate-300 dark:border-[#2A3942] hover:border-[#25D366]'
                        }`}
                      >
                        {recordingTarget === 'new' ? (
                          <>
                            <Square className="w-4 h-4" />
                            <span>Stop ({recordingSeconds}s)</span>
                          </>
                        ) : (
                          <>
                            <Mic className="w-4 h-4 text-rose-400" />
                            <span>Record Mic</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-semibold">
                  {newKind === 'note' ? 'Note Content *' : 'Description / Context'}
                </span>
                <textarea
                  rows={4}
                  maxLength={8000}
                  value={newTextContent}
                  onChange={(e) => setNewTextContent(e.target.value)}
                  placeholder="Write details, mood, Transcript, or product features to enrich semantic matching..."
                  className="w-full p-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm focus:outline-none focus:ring-2 focus:ring-[#25D366]/60"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold">Tags (comma-separated)</span>
                <input
                  type="text"
                  value={newTagsInput}
                  onChange={(e) => setNewTagsInput(e.target.value)}
                  placeholder="e.g. cyber, neon, ambient, travel"
                  className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm focus:outline-none focus:ring-2 focus:ring-[#25D366]/60"
                />
              </label>

              <button
                type="submit"
                disabled={isSavingItem}
                className="w-full h-11 rounded-xl bg-[#25D366] text-[#0B141A] text-sm font-bold hover:brightness-105 disabled:opacity-60 flex items-center justify-center gap-2 transition-all"
              >
                {isSavingItem ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating Gemini Embedding 2 &amp; Saving...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Save &amp; Index Item</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};
