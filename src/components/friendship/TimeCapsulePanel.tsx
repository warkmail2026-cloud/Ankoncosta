import React, { useEffect, useRef, useState } from 'react';
import { Bell, CalendarClock, ImagePlus, Lock, MailOpen, Send, Trash2, Unlock, X } from 'lucide-react';
import { TimeCapsuleRecord } from '../../types';
import {
  createTimeCapsule,
  deleteTimeCapsule,
  openTimeCapsule,
  uploadFriendshipPhoto,
} from '../../services/friendshipHubService';

interface TimeCapsulePanelProps {
  pairId: string;
  myUid: string;
  myName: string;
  peerUid: string;
  peerName: string;
  capsules: TimeCapsuleRecord[];
}

function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return 'Ready to open!';
  const totalSec = Math.floor(msRemaining / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

export const TimeCapsulePanel: React.FC<TimeCapsulePanelProps> = ({
  pairId,
  myUid,
  myName,
  peerUid,
  peerName,
  capsules,
}) => {
  const [nowMs, setNowMs] = useState(Date.now());
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [openAtInput, setOpenAtInput] = useState(() => {
    const dt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    dt.setMinutes(dt.getMinutes() - dt.getTimezoneOffset());
    return dt.toISOString().slice(0, 16);
  });
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openingCapsule, setOpeningCapsule] = useState<TimeCapsuleRecord | null>(null);
  const [envelopePhase, setEnvelopePhase] = useState<'sealed' | 'opening' | 'opened'>('sealed');
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const readyToOpenCount = capsules.filter(
    (c) => !c.openedAtMs && nowMs >= c.openAtMs
  ).length;

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setPhotoFile(f);
    const reader = new FileReader();
    reader.onload = () => setPhotoPreview(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(f);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (!message.trim() && !photoFile)) {
      setErrorMsg('Add a capsule title and a message or photo.');
      return;
    }
    const targetMs = new Date(openAtInput).getTime();
    if (!Number.isFinite(targetMs) || targetMs <= Date.now() + 10_000) {
      setErrorMsg('Please select a future date & time at least 1 minute from now.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let photoUrl: string | undefined;
      if (photoFile) {
        photoUrl = await uploadFriendshipPhoto(pairId, myUid, photoFile);
      }
      await createTimeCapsule({
        pairId,
        senderUid: myUid,
        senderName: myName,
        recipientUid: peerUid,
        title,
        message,
        photoUrl,
        openAtMs: targetMs,
      });
      setTitle('');
      setMessage('');
      setPhotoFile(null);
      setPhotoPreview(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not seal Time Capsule.');
    } finally {
      setSubmitting(false);
    }
  };

  const triggerOpenAnimation = async (capsule: TimeCapsuleRecord) => {
    if (nowMs < capsule.openAtMs) return;
    setOpeningCapsule(capsule);
    if (capsule.openedAtMs) {
      setEnvelopePhase('opened');
      return;
    }
    setEnvelopePhase('sealed');
    window.setTimeout(() => setEnvelopePhase('opening'), 220);
    window.setTimeout(() => {
      setEnvelopePhase('opened');
      void openTimeCapsule(pairId, capsule).catch(() => {});
    }, 900);
  };

  return (
    <div className="space-y-5">
      {readyToOpenCount > 0 && (
        <div className="rounded-2xl bg-gradient-to-r from-amber-500/15 via-rose-500/15 to-purple-500/15 border border-amber-400/40 px-4 py-3 flex items-center gap-3">
          <Bell className="w-5 h-5 text-amber-500 shrink-0 animate-bounce" />
          <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-[#E9EDEF]">
            {readyToOpenCount} Time Capsule{readyToOpenCount > 1 ? 's have' : ' has'} unlocked! Tap Open to break the seal.
          </p>
        </div>
      )}

      {/* Seal New Time Capsule */}
      <form
        onSubmit={handleCreate}
        className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3 shadow-xs"
      >
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
              💌 Seal a Future Time Capsule for {peerName}
            </h4>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Locked cleanly until your chosen future date &amp; time.
            </p>
          </div>
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={100}
          placeholder="Capsule title (e.g., Open on our 1-year friendship day)"
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
        />

        <textarea
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Write a heartfelt message for the future..."
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
        />

        {photoPreview && (
          <div className="relative inline-block">
            <img
              src={photoPreview}
              alt="Capsule preview"
              className="max-h-36 rounded-xl object-cover border border-slate-200 dark:border-[#2A3942]"
            />
            <button
              type="button"
              onClick={() => {
                setPhotoFile(null);
                setPhotoPreview(null);
              }}
              aria-label="Remove photo"
              className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-500 text-white flex items-center justify-center shadow"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#202C33]">
            <CalendarClock className="w-4 h-4 text-[#00A884] shrink-0" />
            <input
              type="datetime-local"
              value={openAtInput}
              onChange={(e) => setOpenAtInput(e.target.value)}
              className="bg-transparent text-xs font-medium text-slate-800 dark:text-[#E9EDEF] focus:outline-none w-full"
            />
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={handlePhotoSelect}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="min-h-[42px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-200 dark:hover:bg-[#2A3942]"
          >
            <ImagePlus className="w-4 h-4 text-[#0082FB]" />
            <span>Photo</span>
          </button>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'Sealing...' : 'Seal Capsule'}</span>
          </button>
        </div>
        {errorMsg && <p className="text-xs text-rose-500 font-medium">{errorMsg}</p>}
      </form>

      {/* Capsules List */}
      <div className="space-y-2.5">
        {capsules.length === 0 ? (
          <div className="text-center py-8 rounded-3xl bg-slate-50 dark:bg-[#182229]/60 border border-dashed border-slate-200 dark:border-[#2A3942]">
            <p className="text-sm font-medium text-slate-600 dark:text-[#AEBAC1]">
              No Time Capsules yet. Send your first memory into the future!
            </p>
          </div>
        ) : (
          capsules.map((cap) => {
            const isUnlockedByTime = nowMs >= cap.openAtMs;
            const isOpened = Boolean(cap.openedAtMs);
            const remaining = cap.openAtMs - nowMs;

            return (
              <div
                key={cap.id}
                className={`rounded-2xl border p-4 transition-all ${
                  isUnlockedByTime && !isOpened
                    ? 'bg-gradient-to-r from-amber-500/10 to-rose-500/10 border-amber-400/50 shadow-sm'
                    : 'bg-white dark:bg-[#182229] border-slate-200 dark:border-[#2A3942]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {isUnlockedByTime ? (
                        <Unlock className="w-4 h-4 text-[#25D366] shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <h5 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {cap.title}
                      </h5>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
                      From <strong className="text-slate-700 dark:text-[#AEBAC1]">{cap.senderName}</strong> · Opens{' '}
                      {new Date(cap.openAtMs).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isUnlockedByTime ? (
                      <button
                        type="button"
                        onClick={() => void triggerOpenAnimation(cap)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
                      >
                        <MailOpen className="w-3.5 h-3.5" />
                        <span>{isOpened ? 'Read' : 'Open Now'}</span>
                      </button>
                    ) : (
                      <span className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[11px] font-semibold tabular-nums">
                        {formatCountdown(remaining)}
                      </span>
                    )}
                    {cap.senderUid === myUid && (
                      <button
                        type="button"
                        onClick={() => void deleteTimeCapsule(pairId, cap.id)}
                        aria-label="Delete capsule"
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Animated Envelope Opening Modal */}
      {openingCapsule && (
        <div
          onClick={() => setOpeningCapsule(null)}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-gradient-to-b from-amber-50 via-white to-rose-50 dark:from-[#231F20] dark:via-[#182229] dark:to-[#1F1A24] border border-amber-300/60 dark:border-amber-500/30 p-6 shadow-2xl text-center space-y-4 animate-sheet-up"
          >
            {envelopePhase !== 'opened' ? (
              <div className="py-10 space-y-4">
                <div
                  className={`w-24 h-20 mx-auto rounded-2xl bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center text-white shadow-xl transition-all duration-700 ${
                    envelopePhase === 'opening' ? 'scale-110 -translate-y-2 rotate-3' : 'scale-100'
                  }`}
                >
                  <MailOpen className="w-10 h-10 animate-pulse" />
                </div>
                <p className="text-base font-display font-bold text-slate-900 dark:text-white">
                  Unsealing Time Capsule...
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                    💌 Time Capsule Unsealed
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpeningCapsule(null)}
                    className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white text-left">
                  {openingCapsule.title}
                </h3>
                {openingCapsule.photoUrl && (
                  <img
                    src={openingCapsule.photoUrl}
                    alt="Capsule memory"
                    className="w-full max-h-60 rounded-2xl object-cover border border-amber-200/60 dark:border-white/10"
                  />
                )}
                <p className="text-sm text-slate-700 dark:text-[#E9EDEF] whitespace-pre-wrap text-left leading-relaxed bg-white/80 dark:bg-black/25 p-4 rounded-2xl border border-amber-200/50 dark:border-white/10">
                  {openingCapsule.message}
                </p>
                <p className="text-xs text-slate-500 dark:text-[#8696A0] text-left">
                  Sealed by {openingCapsule.senderName} on{' '}
                  {new Date(openingCapsule.createdAtMs).toLocaleDateString()}
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
