import React, { useEffect, useState } from 'react';
import {
  Camera,
  Download,
  Frame,
  Loader2,
  MapPin,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { MemoryFrameItem, MemoryMapPin, UserAchievementProgress, UserPointsRecord } from '../../types';
import {
  awardAchievementAndPoints,
  deleteMemoryFrame,
  deleteMemoryMapPin,
  playExpansionSfx,
  saveMemoryFrame,
  saveMemoryMapPin,
  subscribeMyMemoryFrames,
  subscribeMyMemoryPins,
  subscribeUserAchievements,
  subscribeUserPoints,
} from '../../services/expansionService';

async function compressFileToDataUrl(file: File, maxDim = 720): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// ===== 2. MEMORY MAP =====
export const MemoryMapSection: React.FC<{ uid: string; userName: string }> = ({ uid, userName }) => {
  const [pins, setPins] = useState<MemoryMapPin[]>([]);
  const [title, setTitle] = useState('');
  const [placeLabel, setPlaceLabel] = useState('');
  const [description, setDescription] = useState('');
  const [dateLabel, setDateLabel] = useState(() => new Date().toISOString().slice(0, 10));
  const [visibility, setVisibility] = useState<'private' | 'friends' | 'public'>('private');
  const [locationConsentGranted, setLocationConsentGranted] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [selectedPin, setSelectedPin] = useState<MemoryMapPin | null>(null);

  useEffect(() => {
    return subscribeMyMemoryPins(uid, setPins);
  }, [uid]);

  const handleRequestGps = () => {
    if (!locationConsentGranted || !navigator.geolocation) {
      setError('Enable explicit location permission checkbox before requesting coordinates.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lng: Number(pos.coords.longitude.toFixed(4)),
        });
        setLocating(false);
      },
      (err) => {
        setError(err.message || 'Location access denied.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await saveMemoryMapPin({
        uid,
        authorName: userName,
        title: title.trim(),
        description: description.trim(),
        placeLabel: placeLabel.trim() || 'Favorite Spot',
        latitude: locationConsentGranted && coords ? coords.lat : null,
        longitude: locationConsentGranted && coords ? coords.lng : null,
        locationConsentGranted,
        dateLabel,
        photoUrl,
        visibility,
        sharedWithUids: [],
      });
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_memory_pin',
        pointsDelta: 60,
        challengeId: 'chal_memories',
      }).catch(() => {});
      playExpansionSfx('celebration');
      setTitle('');
      setDescription('');
      setPlaceLabel('');
      setPhotoUrl('');
      setCoords(null);
      setLocationConsentGranted(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save memory pin.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Interactive Visual Pin Map Canvas */}
      <div className="relative h-56 rounded-2xl overflow-hidden border border-slate-200 dark:border-[#2A3942] bg-gradient-to-br from-sky-900 via-teal-900 to-slate-900 p-3">
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(rgba(255,255,255,0.45) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />
        <div className="relative z-10 flex items-center justify-between text-xs text-white/90">
          <span className="inline-flex items-center gap-1.5 font-semibold bg-black/30 px-2.5 py-1 rounded-full">
            <MapPin className="w-3.5 h-3.5 text-[#25D366]" />
            <span>Interactive Memory Map ({pins.length} pins)</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[10.5px] bg-black/30 px-2 py-1 rounded-full text-emerald-300">
            <ShieldCheck className="w-3 h-3" />
            <span>Privacy Protected</span>
          </span>
        </div>

        {/* Plotted Pins */}
        {pins.map((pin, idx) => {
          const xPct =
            typeof pin.longitude === 'number' && Number.isFinite(pin.longitude)
              ? Math.min(88, Math.max(12, ((pin.longitude + 180) / 360) * 100))
              : 16 + ((idx * 19) % 70);
          const yPct =
            typeof pin.latitude === 'number' && Number.isFinite(pin.latitude)
              ? Math.min(80, Math.max(22, ((90 - pin.latitude) / 180) * 100))
              : 28 + ((idx * 23) % 52);
          return (
            <button
              key={pin.id}
              type="button"
              onClick={() => setSelectedPin(pin)}
              style={{ left: `${xPct}%`, top: `${yPct}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 group"
              title={`${pin.title} (${pin.placeLabel})`}
            >
              <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-white dark:bg-[#111B21] text-slate-900 dark:text-[#E9EDEF] text-[10.5px] font-bold shadow-lg border border-[#25D366] group-hover:scale-110 transition-transform">
                <MapPin className="w-3 h-3 text-[#25D366] shrink-0" />
                <span className="max-w-[85px] truncate">{pin.title}</span>
              </span>
            </button>
          );
        })}

        {pins.length === 0 && (
          <div className="relative z-10 h-36 flex items-center justify-center text-xs text-white/75 text-center px-4">
            Pin your favorite moments below — locations are strictly opt-in and never shared without permission.
          </div>
        )}
      </div>

      {selectedPin && (
        <div className="rounded-xl bg-emerald-50/70 dark:bg-[#182229] border border-[#25D366]/40 p-3 flex items-start gap-3">
          {selectedPin.photoUrl && (
            <img
              src={selectedPin.photoUrl}
              alt={selectedPin.title}
              className="w-16 h-16 rounded-lg object-cover shrink-0"
            />
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                {selectedPin.title}
              </p>
              <span className="text-[10.5px] uppercase px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] font-bold">
                {selectedPin.visibility}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-[#8696A0]">
              {selectedPin.placeLabel} · {selectedPin.dateLabel}
              {selectedPin.locationConsentGranted &&
                typeof selectedPin.latitude === 'number' &&
                ` · (${selectedPin.latitude}, ${selectedPin.longitude})`}
            </p>
            {selectedPin.description && (
              <p className="text-xs text-slate-700 dark:text-[#D1D7DB] mt-1">{selectedPin.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              void deleteMemoryMapPin(selectedPin.id);
              setSelectedPin(null);
            }}
            aria-label="Delete memory pin"
            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Create Memory Pin Form */}
      <form
        onSubmit={handleSavePin}
        className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5"
      >
        <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF]">Pin New Memory</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            required
            maxLength={90}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Memory title (e.g. Sunset Beach Walk)"
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
          <input
            type="text"
            maxLength={80}
            value={placeLabel}
            onChange={(e) => setPlaceLabel(e.target.value)}
            placeholder="Place name (optional)"
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
        </div>
        <textarea
          rows={2}
          maxLength={400}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short memory story..."
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateLabel}
            onChange={(e) => setDateLabel(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-800 dark:text-[#E9EDEF]"
          />
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as 'private' | 'friends' | 'public')}
            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-800 dark:text-[#E9EDEF]"
          >
            <option value="private">Private (Only Me)</option>
            <option value="friends">Friends Visible</option>
            <option value="public">Public Showcase</option>
          </select>
          <label className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-medium text-slate-700 dark:text-[#E9EDEF] inline-flex items-center gap-1.5 cursor-pointer">
            <Camera className="w-3.5 h-3.5 text-[#25D366]" />
            <span>{photoUrl ? 'Photo Ready' : 'Add Photo'}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void compressFileToDataUrl(file).then(setPhotoUrl).catch(() => {});
              }}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-[#8696A0] cursor-pointer">
            <input
              type="checkbox"
              checked={locationConsentGranted}
              onChange={(e) => {
                const next = e.target.checked;
                setLocationConsentGranted(next);
                if (!next) setCoords(null);
              }}
              className="rounded accent-[#25D366]"
            />
            <span>Consent to attach optional GPS pin</span>
          </label>
          {locationConsentGranted && (
            <button
              type="button"
              onClick={handleRequestGps}
              disabled={locating}
              className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300 text-xs font-semibold flex items-center gap-1"
            >
              {locating ? <Loader2 className="w-3 h-3 animate-spin" /> : <MapPin className="w-3 h-3" />}
              <span>{coords ? `${coords.lat}, ${coords.lng}` : 'Capture GPS'}</span>
            </button>
          )}
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <button
          type="submit"
          disabled={saving || !title.trim()}
          className="w-full py-2 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-[#111B21] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 min-h-[40px]"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>Pin Memory (+60 XP)</span>
        </button>
      </form>
    </div>
  );
};

// ===== 5. LIVE MEMORY FRAME =====
const FRAME_STYLE_CLASSES: Record<MemoryFrameItem['frameStyle'], string> = {
  polaroid: 'bg-white text-slate-900 p-3 pb-7 border border-slate-200 shadow-lg rounded-md',
  gold_gallery: 'bg-gradient-to-br from-amber-200 via-yellow-400 to-amber-500 p-2 rounded-2xl shadow-xl',
  neon_hologram: 'bg-gradient-to-r from-cyan-500 via-violet-500 to-emerald-400 p-[3px] rounded-2xl shadow-lg',
  classic_wood: 'bg-gradient-to-br from-amber-900 to-amber-950 p-3 rounded-xl border-4 border-amber-800 shadow-lg text-amber-100',
};

export const LiveMemoryFrameSection: React.FC<{ uid: string; userName: string }> = ({
  uid,
  userName,
}) => {
  const [frames, setFrames] = useState<MemoryFrameItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [frameStyle, setFrameStyle] = useState<MemoryFrameItem['frameStyle']>('neon_hologram');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return subscribeMyMemoryFrames(uid, (items) => {
      setFrames(items);
      setActiveIdx((idx) => (items.length ? idx % items.length : 0));
    });
  }, [uid]);

  useEffect(() => {
    if (!autoPlay || frames.length <= 1) return;
    const t = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % frames.length);
    }, 4500);
    return () => window.clearInterval(t);
  }, [autoPlay, frames.length]);

  const current = frames[activeIdx];

  const handleAddFrame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !photoUrl || saving) return;
    setSaving(true);
    setError('');
    try {
      await saveMemoryFrame({
        uid,
        title: title.trim(),
        caption: caption.trim(),
        photoUrl,
        frameStyle,
        sharedWithUids: [],
        isPublic: false,
      });
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        pointsDelta: 30,
        challengeId: 'chal_memories',
      }).catch(() => {});
      setTitle('');
      setCaption('');
      setPhotoUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save memory frame.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {current ? (
        <div className="flex flex-col items-center space-y-3">
          <div className={`w-full max-w-sm ${FRAME_STYLE_CLASSES[current.frameStyle]}`}>
            <div className="rounded-xl overflow-hidden bg-slate-950 relative aspect-[4/3]">
              <img
                src={current.photoUrl}
                alt={current.title}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="pt-2 px-1 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">{current.title}</p>
                {current.caption && (
                  <p className="text-[11px] opacity-80 truncate">{current.caption}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void deleteMemoryFrame(current.id)}
                className="p-1 rounded hover:bg-black/15 text-rose-500"
                aria-label="Remove frame"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveIdx((p) => (p - 1 + frames.length) % frames.length)}
              className="p-2 rounded-full bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF]"
              aria-label="Previous slide"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAutoPlay((p) => !p)}
              className="px-3 py-1.5 rounded-full bg-[#25D366] text-[#111B21] text-xs font-bold flex items-center gap-1"
            >
              {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>
                {activeIdx + 1}/{frames.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveIdx((p) => (p + 1) % frames.length)}
              className="p-2 rounded-full bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF]"
              aria-label="Next slide"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#2A3942] p-6 text-center text-xs text-slate-500 dark:text-[#8696A0]">
          <Frame className="w-8 h-8 mx-auto mb-2 text-[#25D366]" />
          Create your first Live Memory Frame slideshow below.
        </div>
      )}

      <form
        onSubmit={handleAddFrame}
        className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5"
      >
        <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF]">Add Live Frame Photo</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            required
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Frame title"
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
          <select
            value={frameStyle}
            onChange={(e) => setFrameStyle(e.target.value as MemoryFrameItem['frameStyle'])}
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          >
            <option value="neon_hologram">Neon Hologram</option>
            <option value="polaroid">Polaroid Classic</option>
            <option value="gold_gallery">Gold Gallery</option>
            <option value="classic_wood">Warm Wood</option>
          </select>
        </div>
        <input
          type="text"
          maxLength={160}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Caption (optional)"
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] cursor-pointer inline-flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5 text-[#25D366]" />
            <span>{photoUrl ? 'Photo Attached' : 'Select Photo *'}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void compressFileToDataUrl(file).then(setPhotoUrl).catch(() => {});
              }}
            />
          </label>
          <button
            type="submit"
            disabled={saving || !title.trim() || !photoUrl}
            className="flex-1 py-2 px-4 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-[#111B21] text-xs font-bold disabled:opacity-50 min-h-[40px]"
          >
            {saving ? 'Adding...' : 'Add to Live Frame'}
          </button>
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
      </form>
    </div>
  );
};

// ===== 10. YEAR IN REVIEW =====
export const YearInReviewSection: React.FC<{
  uid: string;
  userName: string;
  friendsCount: number;
}> = ({ uid, userName, friendsCount }) => {
  const [pins, setPins] = useState<MemoryMapPin[]>([]);
  const [frames, setFrames] = useState<MemoryFrameItem[]>([]);
  const [ach, setAch] = useState<UserAchievementProgress>({ uid, unlockedIds: [], updatedAtMs: 0 });
  const [pts, setPts] = useState<UserPointsRecord>({
    uid,
    displayName: userName,
    points: 0,
    challengeProgress: {},
    completedChallengeIds: [],
    updatedAtMs: 0,
  });

  useEffect(() => {
    const u1 = subscribeMyMemoryPins(uid, setPins);
    const u2 = subscribeMyMemoryFrames(uid, setFrames);
    const u3 = subscribeUserAchievements(uid, setAch);
    const u4 = subscribeUserPoints(uid, setPts);
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [uid]);

  const year = new Date().getFullYear();

  const handleExportPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1120;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 900, 1120);
    grad.addColorStop(0, '#0B141A');
    grad.addColorStop(0.55, '#0F2922');
    grad.addColorStop(1, '#111827');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 900, 1120);

    ctx.fillStyle = '#25D366';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(`NEXUS CHAT PRO · ${year} YEAR IN REVIEW`, 64, 96);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(userName.slice(0, 26), 64, 176);

    const cards = [
      { label: 'Friendship XP', val: String(pts.points) },
      { label: 'Pinned Memories', val: String(pins.length) },
      { label: 'Live Frames', val: String(frames.length) },
      { label: 'Badges Unlocked', val: String(ach.unlockedIds.length) },
      { label: 'Connected Friends', val: String(friendsCount) },
      { label: 'Challenges Completed', val: String(pts.completedChallengeIds.length) },
    ];

    cards.forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 64 + col * 400;
      const y = 260 + row * 220;
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(x, y, 368, 180);
      ctx.fillStyle = '#25D366';
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText(c.val, x + 28, y + 92);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(c.label, x + 28, y + 144);
    });

    ctx.fillStyle = '#94A3B8';
    ctx.font = '22px sans-serif';
    ctx.fillText('Generated directly from your live NEXUS CHAT PRO milestones', 64, 1040);

    const link = document.createElement('a');
    link.download = `nexus-chat-pro-${year}-review.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    playExpansionSfx('celebration');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-gradient-to-br from-[#0B141A] via-[#0F2C23] to-[#111827] text-white p-5 border border-[#25D366]/35 space-y-4 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#25D366]">
              {year} Year in Review
            </p>
            <h3 className="text-xl font-bold">{userName}</h3>
          </div>
          <Sparkles className="w-7 h-7 text-[#25D366]" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {[
            { label: 'Total XP', val: pts.points },
            { label: 'Memory Pins', val: pins.length },
            { label: 'Live Frames', val: frames.length },
            { label: 'Badges', val: ach.unlockedIds.length },
            { label: 'Friends', val: friendsCount },
            { label: 'Challenges', val: pts.completedChallengeIds.length },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl bg-white/10 border border-white/10 p-3 text-center"
            >
              <p className="text-2xl font-extrabold text-[#25D366] tabular-nums">{stat.val}</p>
              <p className="text-[11px] text-slate-200 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={handleExportPng}
          className="w-full py-2.5 px-4 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-[#111B21] text-xs font-bold flex items-center justify-center gap-2 min-h-[42px]"
        >
          <Download className="w-4 h-4" />
          <span>Download Shareable Recap Card (.PNG)</span>
        </button>
      </div>
    </div>
  );
};
