import React, { useEffect, useRef, useState } from 'react';
import { Calendar, Heart, Hourglass, ImagePlus, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  FriendshipRecord,
  OurJourneyEntry,
  SpecialCountdownRecord,
} from '../../types';
import {
  addOurJourneyEntry,
  addSpecialCountdown,
  deleteOurJourneyEntry,
  deleteSpecialCountdown,
  formatDurationSince,
  updateFriendshipMeta,
  uploadFriendshipPhoto,
} from '../../services/friendshipHubService';

interface OurJourneyPanelProps {
  pairId: string;
  myUid: string;
  myName: string;
  peerName: string;
  friendship: FriendshipRecord | null;
  entries: OurJourneyEntry[];
}

export const OurJourneyPanel: React.FC<OurJourneyPanelProps> = ({
  pairId,
  myUid,
  myName,
  peerName,
  friendship,
  entries,
}) => {
  const startMs = friendship?.friendshipStartMs || Date.now();
  const duration = formatDurationSince(startMs);
  const [editingStart, setEditingStart] = useState(false);
  const [startDateInput, setStartDateInput] = useState(() =>
    new Date(startMs).toISOString().slice(0, 10)
  );
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [emoji, setEmoji] = useState('❤️');
  const [dateInput, setDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSaveStart = async () => {
    const parsed = new Date(`${startDateInput}T00:00:00`).getTime();
    if (!Number.isFinite(parsed)) return;
    await updateFriendshipMeta(pairId, { friendshipStartMs: parsed });
    setEditingStart(false);
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      let photoUrl: string | undefined;
      if (photoFile) {
        photoUrl = await uploadFriendshipPhoto(pairId, myUid, photoFile);
      }
      const milestoneAtMs = new Date(`${dateInput}T12:00:00`).getTime() || Date.now();
      await addOurJourneyEntry({
        pairId,
        authorUid: myUid,
        authorName: myName,
        title,
        note,
        emoji,
        photoUrl,
        milestoneAtMs,
      });
      setTitle('');
      setNote('');
      setPhotoFile(null);
      setPhotoPreview(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Friendship Duration Card */}
      <div className="rounded-3xl bg-gradient-to-br from-rose-500/15 via-pink-500/10 to-amber-500/15 border border-rose-300/50 dark:border-rose-500/30 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-rose-500 flex items-center gap-1.5">
              <Heart className="w-3.5 h-3.5 fill-current" />
              <span>Our Journey with {peerName}</span>
            </p>
            <h3 className="text-2xl font-display font-bold text-slate-900 dark:text-white mt-1">
              {duration.totalDays} Days Together
            </h3>
            <p className="text-xs text-slate-600 dark:text-[#AEBAC1] mt-0.5">
              {duration.label} · Since {new Date(startMs).toLocaleDateString()}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditingStart((p) => !p)}
            className="px-3 py-1.5 rounded-xl bg-white/80 dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] border border-slate-200 dark:border-[#2A3942]"
          >
            {editingStart ? 'Cancel' : 'Edit Start Date'}
          </button>
        </div>

        {editingStart && (
          <div className="mt-3 pt-3 border-t border-rose-200/40 dark:border-white/10 flex items-center gap-2">
            <input
              type="date"
              value={startDateInput}
              onChange={(e) => setStartDateInput(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#202C33] text-xs text-slate-900 dark:text-white border border-slate-200 dark:border-[#2A3942]"
            />
            <button
              type="button"
              onClick={() => void handleSaveStart()}
              className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold"
            >
              Save
            </button>
          </div>
        )}
      </div>

      {/* Add Milestone */}
      <form
        onSubmit={handleAddMilestone}
        className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
      >
        <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
          Add Friendship Milestone
        </p>
        <div className="flex items-center gap-2">
          <select
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            aria-label="Milestone icon"
            className="h-10 px-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-base"
          >
            {['❤️', '🌟', '🎉', '☕', '📸', '✈️', '🎓', '🎂'].map((em) => (
              <option key={em} value={em}>
                {em}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Milestone title (e.g., First coffee meetup)"
            className="flex-1 h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none"
          />
        </div>
        <textarea
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Memory note or story..."
          className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] resize-none focus:outline-none"
        />
        {photoPreview && (
          <div className="relative inline-block">
            <img src={photoPreview} alt="Milestone" className="max-h-32 rounded-xl object-cover" />
            <button
              type="button"
              onClick={() => {
                setPhotoFile(null);
                setPhotoPreview(null);
              }}
              className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-500 text-white flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateInput}
            onChange={(e) => setDateInput(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-800 dark:text-[#E9EDEF]"
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setPhotoFile(f);
              const r = new FileReader();
              r.onload = () => setPhotoPreview(typeof r.result === 'string' ? r.result : null);
              r.readAsDataURL(f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] inline-flex items-center gap-1.5"
          >
            <ImagePlus className="w-4 h-4 text-[#0082FB]" />
            <span>Photo</span>
          </button>
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="min-h-[40px] px-4 rounded-xl bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 ml-auto disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Add Moment'}</span>
          </button>
        </div>
      </form>

      {/* Timeline */}
      <div className="relative pl-5 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-rose-300/50 dark:before:bg-rose-500/30">
        {entries.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-[#8696A0] py-4">
            Add your first milestone to build your shared timeline!
          </p>
        ) : (
          entries.map((item) => (
            <div
              key={item.id}
              className="relative rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 shadow-xs"
            >
              <span className="absolute -left-[25px] top-4 w-5 h-5 rounded-full bg-white dark:bg-[#182229] border-2 border-rose-400 flex items-center justify-center text-[10px]">
                {item.emoji || '❤️'}
              </span>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h5 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                    {item.title}
                  </h5>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    {new Date(item.milestoneAtMs).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}{' '}
                    · Added by {item.authorName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteOurJourneyEntry(pairId, item.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {item.photoUrl && (
                <img
                  src={item.photoUrl}
                  alt={item.title}
                  className="mt-2.5 max-h-52 w-full rounded-xl object-cover"
                />
              )}
              {item.note && (
                <p className="mt-2 text-xs text-slate-700 dark:text-[#AEBAC1] whitespace-pre-wrap leading-relaxed">
                  {item.note}
                </p>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

interface SpecialCountdownPanelProps {
  pairId: string;
  myUid: string;
  countdowns: SpecialCountdownRecord[];
}

export const SpecialCountdownPanel: React.FC<SpecialCountdownPanelProps> = ({
  pairId,
  myUid,
  countdowns,
}) => {
  const [nowMs, setNowMs] = useState(Date.now());
  const [title, setTitle] = useState('');
  const [emoji, setEmoji] = useState('🎂');
  const [category, setCategory] = useState<SpecialCountdownRecord['category']>('meetup');
  const [targetDate, setTargetDate] = useState(() => {
    const dt = new Date(Date.now() + 7 * 86400_000);
    dt.setMinutes(dt.getMinutes() - dt.getTimezoneOffset());
    return dt.toISOString().slice(0, 16);
  });

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAtMs = new Date(targetDate).getTime();
    if (!title.trim() || !Number.isFinite(targetAtMs)) return;
    await addSpecialCountdown({
      pairId,
      creatorUid: myUid,
      title,
      emoji,
      targetAtMs,
      category,
    });
    setTitle('');
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleCreate}
        className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
          <Hourglass className="w-4 h-4 text-[#0082FB]" />
          <span>Create Special Countdown</span>
        </div>
        <div className="flex gap-2">
          <select
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            className="h-10 px-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-base"
          >
            {['🎂', '🎉', '✈️', '💞', '🎓', '🎤', '🌟'].map((em) => (
              <option key={em} value={em}>
                {em}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Event name (e.g., Summer Road Trip)"
            className="flex-1 h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as SpecialCountdownRecord['category'])}
            className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-800 dark:text-[#E9EDEF]"
          >
            <option value="meetup">Meetup</option>
            <option value="birthday">Birthday</option>
            <option value="anniversary">Anniversary</option>
            <option value="trip">Trip</option>
            <option value="custom">Custom</option>
          </select>
          <input
            type="datetime-local"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="flex-1 h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-800 dark:text-[#E9EDEF]"
          />
          <button
            type="submit"
            disabled={!title.trim()}
            className="h-10 px-4 rounded-xl bg-[#0082FB] text-white text-xs font-semibold disabled:opacity-50"
          >
            Start Timer
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {countdowns.map((c) => {
          const diff = Math.max(0, c.targetAtMs - nowMs);
          const reached = diff === 0;
          const d = Math.floor(diff / 86400_000);
          const h = Math.floor((diff % 86400_000) / 3600_000);
          const m = Math.floor((diff % 3600_000) / 60_000);
          const s = Math.floor((diff % 60_000) / 1000);

          return (
            <div
              key={c.id}
              className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xl">{c.emoji}</span>
                  <div className="min-w-0">
                    <h5 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {c.title}
                    </h5>
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0] flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      <span>{new Date(c.targetAtMs).toLocaleDateString()}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteSpecialCountdown(pairId, c.id)}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {reached ? (
                <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-3 text-center">
                  <p className="text-xs font-bold text-emerald-600 dark:text-emerald-300 flex items-center justify-center gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    <span>Special Day Reached!</span>
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-1.5 text-center">
                  {[
                    { val: d, lbl: 'Days' },
                    { val: h, lbl: 'Hrs' },
                    { val: m, lbl: 'Min' },
                    { val: s, lbl: 'Sec' },
                  ].map((box) => (
                    <div
                      key={box.lbl}
                      className="rounded-xl bg-slate-100 dark:bg-[#202C33] py-2 px-1"
                    >
                      <p className="text-base font-display font-bold text-slate-900 dark:text-white tabular-nums">
                        {String(box.val).padStart(2, '0')}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">{box.lbl}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
