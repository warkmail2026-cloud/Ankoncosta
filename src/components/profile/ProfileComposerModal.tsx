import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  deleteProfileDraft,
  formatBytesCompact,
  loadProfileDrafts,
  PROFILE_MEDIA_LIMITS_MB,
  publishProfilePost,
  publishProfileReel,
  saveProfileDraft,
  validateProfileFile,
  type ProfileDraftItem,
  type ProfileMediaVisibility,
  type ProfilePostRecord,
  type ProfileVideoRecord,
} from '../../services/profileMediaService';
import type {
  ResumableUploadController,
  ResumableUploadProgress,
} from '../../services/resumableMediaUpload';
import { ResumableUploadProgressBar } from '../ResumableUploadProgress';

const REEL_CATEGORIES = [
  'Entertainment',
  'Music',
  'Comedy',
  'Lifestyle',
  'Education',
  'Travel',
  'Sports',
  'Food',
  'Tech',
  'Gaming',
];

interface ProfileComposerModalProps {
  initialMode: 'post' | 'reel';
  author: {
    uid: string;
    name: string;
    username: string;
    avatar?: string;
    avatarColor: string;
    verified?: boolean;
  };
  onClose: () => void;
  onPostPublished: (post: ProfilePostRecord) => void;
  onReelPublished: (reel: ProfileVideoRecord) => void;
}

interface PreviewEntry {
  file: File;
  url: string;
  isVideo: boolean;
}

export const ProfileComposerModal: React.FC<ProfileComposerModalProps> = ({
  initialMode,
  author,
  onClose,
  onPostPublished,
  onReelPublished,
}) => {
  const [mode, setMode] = useState<'post' | 'reel'>(initialMode);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('Entertainment');
  const [visibility, setVisibility] = useState<ProfileMediaVisibility>('public');

  const [entries, setEntries] = useState<PreviewEntry[]>([]);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<ResumableUploadProgress | null>(null);
  const [uploadController, setUploadController] = useState<ResumableUploadController | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  const [drafts, setDrafts] = useState<ProfileDraftItem[]>([]);
  const [showDrafts, setShowDrafts] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState('');

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDrafts(loadProfileDrafts(author.uid));
  }, [author.uid]);

  useEffect(() => {
    return () => {
      entries.forEach((entry) => URL.revokeObjectURL(entry.url));
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasVideoSelected = useMemo(() => entries.some((e) => e.isVideo), [entries]);
  const totalSelectedBytes = useMemo(
    () => entries.reduce((sum, e) => sum + e.file.size, 0),
    [entries]
  );

  const clearMedia = () => {
    entries.forEach((entry) => URL.revokeObjectURL(entry.url));
    setEntries([]);
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setCoverPreviewUrl('');
    setCoverFile(null);
    setDuplicateWarning(null);
    setErrorMsg(null);
    setCanRetry(false);
  };

  const handleSwitchMode = (nextMode: 'post' | 'reel') => {
    if (submitting || nextMode === mode) return;
    clearMedia();
    setMode(nextMode);
  };

  const handleSelectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawList = Array.from(e.target.files || []);
    e.currentTarget.value = '';
    if (rawList.length === 0) return;

    setErrorMsg(null);
    setDuplicateWarning(null);
    setCanRetry(false);

    const isVideoFile = (f: File) =>
      f.type.startsWith('video/') ||
      /\.(mp4|m4v|webm|mov|mkv|ogv|ogg|3gp|3g2|avi|mpeg|mpg)$/i.test(f.name || '');

    if (mode === 'reel') {
      const file = rawList[0];
      const check = validateProfileFile(file, 'reel', author.uid);
      if (!check.ok) {
        setErrorMsg(check.error || `Reel must be a video up to ${PROFILE_MEDIA_LIMITS_MB.REEL} MB.`);
        return;
      }
      entries.forEach((item) => URL.revokeObjectURL(item.url));
      setEntries([{ file, url: URL.createObjectURL(file), isVideo: true }]);
      return;
    }

    // Post mode: single video OR multi-photo carousel (up to 10)
    const incomingHasVideo = rawList.some(isVideoFile);
    if (incomingHasVideo) {
      if (rawList.length > 1 || (entries.length > 0 && !entries[0].isVideo)) {
        setErrorMsg('Upload either one video (max 50 MB) or up to 10 photos per carousel.');
        return;
      }
      const videoFile = rawList[0];
      const check = validateProfileFile(videoFile, 'video_post', author.uid);
      if (!check.ok) {
        setErrorMsg(check.error || `Video post must be up to ${PROFILE_MEDIA_LIMITS_MB.VIDEO_POST} MB.`);
        return;
      }
      entries.forEach((item) => URL.revokeObjectURL(item.url));
      setEntries([{ file: videoFile, url: URL.createObjectURL(videoFile), isVideo: true }]);
      return;
    }

    // Photos
    const baseEntries = entries.some((item) => item.isVideo) ? [] : entries;
    if (entries.some((item) => item.isVideo)) {
      entries.forEach((item) => URL.revokeObjectURL(item.url));
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
      setCoverPreviewUrl('');
      setCoverFile(null);
    }

    const remainingSlots = PROFILE_MEDIA_LIMITS_MB.MAX_CAROUSEL_PHOTOS - baseEntries.length;
    if (remainingSlots <= 0) {
      setErrorMsg(`Maximum ${PROFILE_MEDIA_LIMITS_MB.MAX_CAROUSEL_PHOTOS} photos allowed per carousel.`);
      return;
    }

    const accepted: PreviewEntry[] = [];
    for (const file of rawList.slice(0, remainingSlots)) {
      const check = validateProfileFile(file, 'photo', author.uid);
      if (!check.ok) {
        setErrorMsg(check.error || `Photo "${file.name}" exceeds ${PROFILE_MEDIA_LIMITS_MB.PHOTO} MB.`);
        return;
      }
      accepted.push({ file, url: URL.createObjectURL(file), isVideo: false });
    }
    setEntries([...baseEntries, ...accepted]);
  };

  const handleSelectCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    const check = validateProfileFile(file, 'photo', author.uid);
    if (!check.ok) {
      setErrorMsg(check.error || `Cover image must be up to ${PROFILE_MEDIA_LIMITS_MB.PHOTO} MB.`);
      return;
    }
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setCoverFile(file);
    setCoverPreviewUrl(URL.createObjectURL(file));
    setErrorMsg(null);
  };

  const handleRemoveEntry = (idx: number) => {
    setEntries((prev) => {
      const target = prev[idx];
      if (target) URL.revokeObjectURL(target.url);
      const next = prev.filter((_, i) => i !== idx);
      if (!next.some((x) => x.isVideo) && coverPreviewUrl) {
        URL.revokeObjectURL(coverPreviewUrl);
        setCoverPreviewUrl('');
        setCoverFile(null);
      }
      return next;
    });
    setDuplicateWarning(null);
    setCanRetry(false);
  };

  const handleMoveEntry = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    setEntries((prev) => {
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
  };

  const handleSaveDraft = () => {
    if (!caption.trim() && !location.trim()) {
      setErrorMsg('Write a caption or location before saving a draft.');
      return;
    }
    const id = activeDraftId || `draft_${Date.now()}`;
    const updated = saveProfileDraft(author.uid, {
      id,
      mode,
      caption: caption.trim(),
      location: location.trim(),
      category,
      visibility,
      note:
        entries.length > 0
          ? `${entries.length} ${hasVideoSelected ? 'video' : 'photo(s)'} (re-select file when publishing)`
          : undefined,
    });
    setDrafts(updated);
    setActiveDraftId(id);
    setDraftNotice('Draft saved locally (zero Firebase cost).');
    window.setTimeout(() => setDraftNotice(''), 2500);
  };

  const handleLoadDraft = (draft: ProfileDraftItem) => {
    setMode(draft.mode);
    setCaption(draft.caption);
    setLocation(draft.location);
    setCategory(draft.category || 'Entertainment');
    setVisibility(draft.visibility);
    setActiveDraftId(draft.id);
    setShowDrafts(false);
    setErrorMsg(null);
    setDuplicateWarning(null);
  };

  const handleDeleteDraft = (draftId: string) => {
    setDrafts(deleteProfileDraft(author.uid, draftId));
    if (activeDraftId === draftId) setActiveDraftId(null);
  };

  const executePublish = async (allowDuplicate = false) => {
    if (submitting) return;
    if (mode === 'reel' && entries.length === 0) {
      setErrorMsg('Please select a vertical video for your Reel.');
      return;
    }
    if (mode === 'post' && !caption.trim() && entries.length === 0) {
      setErrorMsg('Add a caption, photo, or video to publish.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setDuplicateWarning(null);
    setCanRetry(false);
    setUploadProgress(
      entries.length > 0
        ? {
            bytesTransferred: 0,
            totalBytes: totalSelectedBytes,
            percent: 0,
            state: 'running',
            speedBytesPerSec: 0,
            etaSeconds: null,
            fileName: entries[0].file.name,
          }
        : null
    );

    try {
      if (mode === 'reel') {
        const created = await publishProfileReel({
          author,
          file: entries[0].file,
          coverFile,
          caption,
          category,
          location,
          visibility,
          allowDuplicate,
          onTaskCreated: (ctrl) => setUploadController(ctrl),
          onDetailedProgress: (prog) => setUploadProgress(prog),
        });
        if (activeDraftId) deleteProfileDraft(author.uid, activeDraftId);
        onReelPublished(created);
        onClose();
      } else {
        const created = await publishProfilePost({
          author,
          caption,
          files: entries.map((e) => e.file),
          coverFile: hasVideoSelected ? coverFile : null,
          location,
          visibility,
          allowDuplicate,
          onTaskCreated: (ctrl) => setUploadController(ctrl),
          onDetailedProgress: (prog) => setUploadProgress(prog),
        });
        if (activeDraftId) deleteProfileDraft(author.uid, activeDraftId);
        onPostPublished(created);
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed. Please try again.';
      if (msg.startsWith('DUPLICATE_UPLOAD:')) {
        setDuplicateWarning(msg.replace('DUPLICATE_UPLOAD:', ''));
        setUploadProgress(null);
      } else {
        setErrorMsg(msg);
        setCanRetry(entries.length > 0);
      }
      setUploadController(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-xs flex items-center justify-center sm:p-4">
      <div className="w-full h-full sm:h-auto sm:max-h-[92dvh] sm:max-w-lg bg-[#111B21] sm:rounded-2xl border border-[#222E35] flex flex-col overflow-hidden text-[#E9EDEF]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#222E35] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-display font-bold">
              {mode === 'reel' ? 'Upload Reel' : 'New Profile Post'}
            </h3>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowDrafts((v) => !v)}
              className="px-2 py-0.5 rounded-md bg-[#202C33] hover:bg-[#2A3942] text-[11px] text-[#25D366] font-semibold inline-flex items-center gap-1"
            >
              <Clock className="w-3 h-3" />
              Drafts ({drafts.length})
            </button>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close composer"
            className="p-1.5 rounded-full text-[#8696A0] hover:bg-[#202C33] disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 p-2 gap-2 border-b border-[#222E35] shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSwitchMode('post')}
            className={`py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'post'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            Post / Carousel / Video
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSwitchMode('reel')}
            className={`py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              mode === 'reel'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'bg-[#202C33] text-[#8696A0] hover:text-[#E9EDEF]'
            }`}
          >
            <Film className="w-4 h-4" />
            Vertical Reel
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {/* Local Drafts Drawer */}
          {showDrafts && (
            <div className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#E9EDEF]">
                <span>Saved Local Drafts</span>
                <button
                  type="button"
                  onClick={() => setShowDrafts(false)}
                  className="text-[11px] text-[#8696A0] hover:text-white"
                >
                  Hide
                </button>
              </div>
              {drafts.length === 0 ? (
                <p className="text-[11px] text-[#8696A0] py-2">
                  No drafts saved yet. Drafts stay on this device (0 Firestore writes).
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {drafts.map((d) => (
                    <div
                      key={d.id}
                      className="p-2 rounded-lg bg-[#202C33] flex items-start justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => handleLoadDraft(d)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="flex items-center gap-1.5 text-[10px] uppercase font-bold text-[#25D366]">
                          <span>{d.mode}</span>
                          <span className="text-[#8696A0]">· {d.visibility}</span>
                        </div>
                        <p className="text-xs text-[#E9EDEF] truncate">
                          {d.caption || d.location || '(Untitled draft)'}
                        </p>
                        {d.note && (
                          <p className="text-[10px] text-amber-300/90 truncate">{d.note}</p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(d.id)}
                        className="p-1 rounded text-rose-400 hover:bg-black/30"
                        title="Delete draft"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Free-tier Limit Hint */}
          <div className="px-3 py-2 rounded-xl bg-[#0B2A24]/60 border border-[#25D366]/25 text-[11px] text-[#B8E6D6] flex items-center justify-between gap-2">
            <span>
              {mode === 'reel'
                ? `Reel limit: max ${PROFILE_MEDIA_LIMITS_MB.REEL} MB · Firebase Storage`
                : `Photos: max ${PROFILE_MEDIA_LIMITS_MB.PHOTO} MB each (up to ${PROFILE_MEDIA_LIMITS_MB.MAX_CAROUSEL_PHOTOS}) · Video: max ${PROFILE_MEDIA_LIMITS_MB.VIDEO_POST} MB`}
            </span>
            <span className="text-[10px] opacity-80 shrink-0">Free-tier safe</span>
          </div>

          {/* Caption */}
          <div>
            <textarea
              rows={3}
              maxLength={1500}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              disabled={submitting}
              placeholder={
                mode === 'reel'
                  ? 'Describe your Reel... Use #hashtags and @mentions'
                  : 'Write a caption... Use #hashtags or @username to tag friends'
              }
              className="w-full p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-sm focus:outline-none focus:border-[#25D366] resize-none"
            />
            <div className="mt-1 flex items-center justify-between text-[10px] text-[#8696A0]">
              <span>Supports #hashtags and @mentions</span>
              <span>{caption.length}/1500</span>
            </div>
          </div>

          {/* Location & Category */}
          <div className={`grid gap-2 ${mode === 'reel' ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={80}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                disabled={submitting}
                placeholder="Add location (optional)"
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs focus:outline-none focus:border-[#25D366]"
              />
            </div>
            {mode === 'reel' && (
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={submitting}
                className="h-9 px-2.5 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs focus:outline-none focus:border-[#25D366]"
              >
                {REEL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Media Picker Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => mediaInputRef.current?.click()}
              className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              {mode === 'reel' ? (
                <>
                  <Film className="w-4 h-4 text-[#25D366]" />
                  <span>{entries.length > 0 ? 'Replace Reel Video' : 'Select Reel Video'}</span>
                </>
              ) : (
                <>
                  <ImageIcon className="w-4 h-4 text-[#25D366]" />
                  <span>
                    {entries.length > 0 && !hasVideoSelected
                      ? `Add Photos (${entries.length}/${PROFILE_MEDIA_LIMITS_MB.MAX_CAROUSEL_PHOTOS})`
                      : 'Add Photo(s) / Video'}
                  </span>
                </>
              )}
            </button>
            <input
              ref={mediaInputRef}
              type="file"
              multiple={mode === 'post' && !hasVideoSelected}
              accept={
                mode === 'reel'
                  ? 'video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg,video/3gpp,video/*'
                  : 'image/*,video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg,video/3gpp,video/*'
              }
              onChange={handleSelectFiles}
              className="hidden"
            />

            {(mode === 'reel' || hasVideoSelected) && (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => coverInputRef.current?.click()}
                  className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <ImageIcon className="w-4 h-4 text-sky-400" />
                  <span>{coverFile ? 'Change Cover' : 'Custom Cover'}</span>
                </button>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectCover}
                  className="hidden"
                />
              </>
            )}
          </div>

          {/* Media Previews */}
          {entries.length > 0 && (
            <div className="space-y-2">
              {hasVideoSelected ? (
                <div className="relative rounded-xl overflow-hidden bg-black border border-[#2A3942]">
                  <video
                    src={entries[0].url}
                    poster={coverPreviewUrl || undefined}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-60 object-contain"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-mono text-white">
                    {formatBytesCompact(entries[0].file.size)}
                  </span>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRemoveEntry(0)}
                    className="absolute top-2 right-2 p-1 rounded-full bg-black/75 text-white disabled:opacity-40"
                    aria-label="Remove video"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {entries.map((entry, idx) => (
                    <div
                      key={`${entry.file.name}_${idx}`}
                      className="relative shrink-0 w-28 h-28 rounded-xl overflow-hidden bg-black border border-[#2A3942]"
                    >
                      <img src={entry.url} alt={`Slide ${idx + 1}`} className="w-full h-full object-cover" />
                      <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-bold text-white">
                        {idx + 1}
                      </span>
                      <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-black/70 text-[9px] font-mono text-white">
                        {formatBytesCompact(entry.file.size)}
                      </span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRemoveEntry(idx)}
                        className="absolute top-1 right-1 p-0.5 rounded-full bg-black/75 text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      {entries.length > 1 && (
                        <div className="absolute bottom-1 right-1 flex gap-0.5">
                          {idx > 0 && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleMoveEntry(idx, -1)}
                              className="p-0.5 rounded bg-black/75 text-white"
                              aria-label="Move left"
                            >
                              <ChevronLeft className="w-3 h-3" />
                            </button>
                          )}
                          {idx < entries.length - 1 && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleMoveEntry(idx, 1)}
                              className="p-0.5 rounded bg-black/75 text-white"
                              aria-label="Move right"
                            >
                              <ChevronRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {coverPreviewUrl && (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-[#0B141A] border border-[#2A3942]">
                  <img
                    src={coverPreviewUrl}
                    alt="Custom cover"
                    className="w-10 h-12 rounded object-cover"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate">Custom cover selected</p>
                    <p className="text-[10px] text-[#8696A0]">
                      Auto-compressed JPEG thumbnail for fast loading
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      URL.revokeObjectURL(coverPreviewUrl);
                      setCoverPreviewUrl('');
                      setCoverFile(null);
                    }}
                    className="p-1 rounded text-rose-400 hover:bg-[#202C33]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Privacy selector */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs font-semibold text-[#8696A0]">Who can view</span>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'public', label: 'Public', icon: Globe },
                  { id: 'followers', label: 'Followers', icon: Users },
                  { id: 'private', label: 'Private', icon: Lock },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = visibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => setVisibility(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                      active
                        ? 'bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/50'
                        : 'bg-[#202C33] text-[#8696A0] border border-transparent hover:text-[#E9EDEF]'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Duplicate Upload Warning */}
          {duplicateWarning && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2">
              <div className="flex items-start gap-2 text-xs text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>{duplicateWarning}</span>
              </div>
              <button
                type="button"
                onClick={() => void executePublish(true)}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B141A] text-xs font-bold"
              >
                Upload anyway
              </button>
            </div>
          )}

          {/* Error + Retry */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 flex items-center justify-between gap-2 text-xs text-rose-200">
              <span>{errorMsg}</span>
              {canRetry && (
                <button
                  type="button"
                  onClick={() => void executePublish(false)}
                  className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              )}
            </div>
          )}

          {draftNotice && (
            <div className="px-3 py-2 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 text-[11px] text-[#25D366]">
              {draftNotice}
            </div>
          )}

          {/* Resumable Upload Progress */}
          {uploadProgress && (
            <ResumableUploadProgressBar
              progress={uploadProgress}
              controller={uploadController}
              onDismissError={() => setUploadProgress(null)}
            />
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[#222E35] flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={handleSaveDraft}
            className="px-3.5 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Save className="w-4 h-4 text-[#8696A0]" />
            Save Draft
          </button>
          <button
            type="button"
            disabled={
              submitting ||
              (mode === 'reel' ? entries.length === 0 : !caption.trim() && entries.length === 0)
            }
            onClick={() => void executePublish(false)}
            className="flex-1 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {submitting
                ? mode === 'reel'
                  ? 'Uploading Reel...'
                  : 'Publishing...'
                : mode === 'reel'
                  ? 'Publish Reel'
                  : 'Share Post'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
