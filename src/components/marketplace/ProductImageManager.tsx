import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ImagePlus,
  Link2,
  Loader2,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import {
  MAX_PRODUCT_IMAGES,
  parseMultipleImageUrls,
  probeImageUrlReachable,
  uploadMarketplaceImageToStorage,
  validateAndNormalizeImageUrl,
  validateProductImageFile,
} from '../../services/marketplaceProductMediaService';

interface UploadTaskState {
  id: string;
  fileName: string;
  progress: number;
  status: 'uploading' | 'error';
  error?: string;
  file?: File;
}

interface ProductImageManagerProps {
  images: string[];
  onChange: (nextImages: string[]) => void;
  onTrackRemovedUrl?: (url: string) => void;
  maxImages?: number;
  folder?: 'product_images' | 'store_logos' | 'store_covers';
  onToast?: (msg: string) => void;
}

export const ProductImageManager: React.FC<ProductImageManagerProps> = ({
  images,
  onChange,
  onTrackRemovedUrl,
  maxImages = MAX_PRODUCT_IMAGES,
  folder = 'product_images',
  onToast,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [multiUrlInput, setMultiUrlInput] = useState('');
  const [showMultiUrl, setShowMultiUrl] = useState(false);
  const [checkingUrl, setCheckingUrl] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [urlSuccess, setUrlSuccess] = useState('');
  const [brokenPreviewMap, setBrokenPreviewMap] = useState<Record<string, boolean>>({});
  const [uploadTasks, setUploadTasks] = useState<UploadTaskState[]>([]);

  const remainingSlots = Math.max(0, maxImages - images.length);

  const uploadSingleFile = async (file: File, existingTaskId?: string) => {
    const check = validateProductImageFile(file);
    if (!check.valid) {
      setUrlError(check.error || 'Unsupported file.');
      onToast?.(check.error || 'Unsupported file.');
      return;
    }
    const taskId = existingTaskId || `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setUploadTasks((prev) => {
      const next = prev.filter((t) => t.id !== taskId);
      return [...next, { id: taskId, fileName: file.name, progress: 5, status: 'uploading', file }];
    });
    setUrlError('');

    try {
      const uploaded = await uploadMarketplaceImageToStorage(file, {
        folder,
        onProgress: (pct) => {
          setUploadTasks((prev) =>
            prev.map((t) => (t.id === taskId ? { ...t, progress: pct, status: 'uploading' } : t))
          );
        },
      });
      setUploadTasks((prev) => prev.filter((t) => t.id !== taskId));
      onChange([...images, uploaded.downloadUrl].slice(0, maxImages));
      setUrlSuccess(`Uploaded "${file.name}" to permanent cloud storage.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed.';
      setUploadTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: 'error', error: message } : t))
      );
      setUrlError(message);
    }
  };

  const handleFileSelection = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    if (remainingSlots <= 0) {
      setUrlError(`Maximum of ${maxImages} product images reached.`);
      return;
    }
    const chosen = Array.from(fileList).slice(0, remainingSlots);
    if (fileList.length > remainingSlots) {
      onToast?.(`Only ${remainingSlots} more image slot(s) available (max ${maxImages}).`);
    }
    // Upload sequentially or small concurrent pairs cleanly so parent state updates append accurately
    let runningImages = [...images];
    for (const file of chosen) {
      const check = validateProductImageFile(file);
      if (!check.valid) {
        setUrlError(check.error || 'Unsupported file.');
        continue;
      }
      const taskId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setUploadTasks((prev) => [
        ...prev,
        { id: taskId, fileName: file.name, progress: 5, status: 'uploading', file },
      ]);
      try {
        const uploaded = await uploadMarketplaceImageToStorage(file, {
          folder,
          onProgress: (pct) => {
            setUploadTasks((prev) =>
              prev.map((t) => (t.id === taskId ? { ...t, progress: pct, status: 'uploading' } : t))
            );
          },
        });
        setUploadTasks((prev) => prev.filter((t) => t.id !== taskId));
        if (!runningImages.includes(uploaded.downloadUrl) && runningImages.length < maxImages) {
          runningImages = [...runningImages, uploaded.downloadUrl];
          onChange(runningImages);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed.';
        setUploadTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, status: 'error', error: message } : t))
        );
        setUrlError(message);
      }
    }
  };

  const handleAddSingleUrl = async () => {
    setUrlError('');
    setUrlSuccess('');
    if (remainingSlots <= 0) {
      setUrlError(`Maximum of ${maxImages} images reached. Remove one before adding another.`);
      return;
    }
    const norm = validateAndNormalizeImageUrl(urlInput);
    if (!norm.valid) {
      setUrlError(norm.error || 'Invalid URL.');
      return;
    }
    if (images.includes(norm.url)) {
      setUrlError('This image URL is already in your product gallery.');
      return;
    }
    setCheckingUrl(true);
    try {
      const probe = await probeImageUrlReachable(norm.url);
      if (!probe.ok) {
        setUrlError(probe.error || 'Unable to load image from this URL.');
        return;
      }
      onChange([...images, norm.url].slice(0, maxImages));
      setUrlInput('');
      setUrlSuccess('HTTPS image URL verified and added to gallery.');
    } finally {
      setCheckingUrl(false);
    }
  };

  const handleAddBatchUrls = async () => {
    setUrlError('');
    setUrlSuccess('');
    const candidates = parseMultipleImageUrls(multiUrlInput);
    if (!candidates.length) {
      setUrlError('Paste one or more HTTPS image URLs (one per line or comma-separated).');
      return;
    }
    setCheckingUrl(true);
    try {
      const added: string[] = [];
      const errors: string[] = [];
      const currentSet = new Set(images);
      for (const raw of candidates) {
        if (images.length + added.length >= maxImages) {
          errors.push(`Reached max limit (${maxImages} images).`);
          break;
        }
        const norm = validateAndNormalizeImageUrl(raw);
        if (!norm.valid) {
          errors.push(`${raw.slice(0, 42)}: ${norm.error}`);
          continue;
        }
        if (currentSet.has(norm.url)) continue;
        const probe = await probeImageUrlReachable(norm.url);
        if (!probe.ok) {
          errors.push(`${raw.slice(0, 42)}: ${probe.error}`);
          continue;
        }
        currentSet.add(norm.url);
        added.push(norm.url);
      }
      if (added.length > 0) {
        onChange([...images, ...added].slice(0, maxImages));
        setUrlSuccess(`Verified and added ${added.length} image URL(s).`);
        if (errors.length === 0) {
          setMultiUrlInput('');
          setShowMultiUrl(false);
        }
      }
      if (errors.length > 0) {
        setUrlError(errors[0]);
      }
    } finally {
      setCheckingUrl(false);
    }
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    const copy = [...images];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onChange(copy);
  };

  const handleSetPrimary = (index: number) => {
    if (index <= 0 || index >= images.length) return;
    const copy = [...images];
    const [item] = copy.splice(index, 1);
    copy.unshift(item);
    onChange(copy);
    onToast?.('Primary cover image updated.');
  };

  const handleRemove = (index: number) => {
    const targetUrl = images[index];
    if (targetUrl) onTrackRemovedUrl?.(targetUrl);
    const next = images.filter((_, idx) => idx !== index);
    onChange(next);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-[#2A3942] dark:bg-[#0B141A]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-slate-900 dark:text-white">
            Product Images ({images.length} / {maxImages})
          </p>
          <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
            Add up to {maxImages} images via gallery, camera, or HTTPS URLs. First image is your cover photo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowMultiUrl((v) => !v)}
          className="text-[11px] font-bold text-[#F85606] hover:underline"
        >
          {showMultiUrl ? 'Hide Multi-URL Paste' : '+ Paste Multiple URLs'}
        </button>
      </div>

      {/* Upload Actions Row: Gallery + Camera + Single HTTPS URL */}
      <div className="flex flex-wrap items-center gap-2">
        <label
          className={`inline-flex items-center gap-1.5 rounded-xl border border-dashed px-3 py-2 text-xs font-semibold transition ${
            remainingSlots > 0
              ? 'cursor-pointer border-[#25D366]/60 bg-white text-slate-800 hover:border-[#25D366] dark:bg-[#111B21] dark:text-slate-100'
              : 'cursor-not-allowed border-slate-300 opacity-50 dark:border-[#2A3942]'
          }`}
        >
          <ImagePlus className="h-4 w-4 text-[#25D366]" />
          <span>Upload Gallery</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif,image/*"
            multiple
            disabled={remainingSlots <= 0}
            className="hidden"
            onChange={(e) => {
              void handleFileSelection(e.target.files);
              e.target.value = '';
            }}
          />
        </label>

        <label
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
            remainingSlots > 0
              ? 'cursor-pointer border-slate-200 bg-white text-slate-800 hover:border-[#F85606] dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-100'
              : 'cursor-not-allowed border-slate-300 opacity-50 dark:border-[#2A3942]'
          }`}
        >
          <Camera className="h-4 w-4 text-[#F85606]" />
          <span>Take Photo</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={remainingSlots <= 0}
            className="hidden"
            onChange={(e) => {
              void handleFileSelection(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {/* Single Direct Image URL Input */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[210px] flex-1">
          <Link2 className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="url"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              if (urlError) setUrlError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAddSingleUrl();
              }
            }}
            placeholder="Paste HTTPS Image URL (https://example.com/product.jpg)"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#111B21] dark:text-white"
          />
        </div>
        <button
          type="button"
          disabled={checkingUrl || !urlInput.trim() || remainingSlots <= 0}
          onClick={() => void handleAddSingleUrl()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#F85606] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          {checkingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
          {checkingUrl ? 'Checking...' : 'Add URL'}
        </button>
      </div>

      {/* Batch Multi-URL Input */}
      {showMultiUrl && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-[#2A3942] dark:bg-[#111B21]">
          <textarea
            rows={3}
            value={multiUrlInput}
            onChange={(e) => setMultiUrlInput(e.target.value)}
            placeholder="Paste multiple HTTPS image URLs separated by new lines or commas..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800 outline-none focus:border-[#F85606] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowMultiUrl(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold dark:border-[#2A3942]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={checkingUrl || !multiUrlInput.trim()}
              onClick={() => void handleAddBatchUrls()}
              className="inline-flex items-center gap-1 rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-bold text-[#0B141A] disabled:opacity-50"
            >
              {checkingUrl && <Loader2 className="h-3 w-3 animate-spin" />}
              Verify &amp; Add All URLs
            </button>
          </div>
        </div>
      )}

      {/* Upload Progress Queue */}
      {uploadTasks.length > 0 && (
        <div className="space-y-1.5">
          {uploadTasks.map((task) => (
            <div
              key={task.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-[11px] dark:border-[#2A3942] dark:bg-[#111B21]"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-slate-800 dark:text-slate-100">{task.fileName}</p>
                {task.status === 'uploading' ? (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#202C33]">
                    <div
                      className="h-full rounded-full bg-[#25D366] transition-all duration-200"
                      style={{ width: `${task.progress}%` }}
                    />
                  </div>
                ) : (
                  <p className="mt-0.5 text-rose-500">{task.error}</p>
                )}
              </div>
              {task.status === 'uploading' ? (
                <span className="font-mono font-bold text-[#25D366] tabular-nums">{task.progress}%</span>
              ) : (
                <div className="flex items-center gap-1">
                  {task.file && (
                    <button
                      type="button"
                      onClick={() => void uploadSingleFile(task.file!, task.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#F85606] px-2 py-1 text-[10px] font-bold text-white"
                    >
                      <RefreshCw className="h-3 w-3" /> Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setUploadTasks((prev) => prev.filter((t) => t.id !== task.id))}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold dark:border-[#2A3942]"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {urlError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] font-medium text-rose-600 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{urlError}</span>
        </div>
      )}

      {urlSuccess && !urlError && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] font-medium text-emerald-700 dark:text-[#25D366]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{urlSuccess}</span>
        </div>
      )}

      {/* Gallery Thumbnails with Cover, Reorder & Delete Controls */}
      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
          {images.map((src, idx) => (
            <div
              key={`${src.slice(0, 28)}_${idx}`}
              className={`group relative overflow-hidden rounded-xl border-2 bg-white dark:bg-[#111B21] ${
                idx === 0
                  ? 'border-[#F85606] shadow-sm'
                  : 'border-slate-200 dark:border-[#24323B]'
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden bg-slate-100 dark:bg-[#0B141A]">
                {!brokenPreviewMap[src] ? (
                  <img
                    src={src}
                    alt={`Product preview ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenPreviewMap((prev) => ({ ...prev, [src]: true }))}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center text-[10px] text-rose-500">
                    <AlertCircle className="h-4 w-4" />
                    <span className="mt-1">Broken URL</span>
                  </div>
                )}

                {idx === 0 && (
                  <span className="absolute left-1 top-1 rounded bg-[#F85606] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white shadow">
                    Cover
                  </span>
                )}

                <button
                  type="button"
                  aria-label="Delete image"
                  onClick={() => handleRemove(idx)}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white hover:bg-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-1 border-t border-slate-100 px-1.5 py-1 dark:border-[#202C33]">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMove(idx, -1)}
                  aria-label="Move image left"
                  className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-[#202C33]"
                >
                  <ArrowLeft className="h-3 w-3" />
                </button>
                {idx > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleSetPrimary(idx)}
                    title="Set as primary cover image"
                    className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9.5px] font-bold text-[#F85606] hover:bg-orange-50 dark:hover:bg-[#F85606]/10"
                  >
                    <Star className="h-2.5 w-2.5" /> Cover
                  </button>
                ) : (
                  <span className="text-[9.5px] font-bold text-slate-400">#{idx + 1}</span>
                )}
                <button
                  type="button"
                  disabled={idx === images.length - 1}
                  onClick={() => handleMove(idx, 1)}
                  aria-label="Move image right"
                  className="rounded p-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-[#202C33]"
                >
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
