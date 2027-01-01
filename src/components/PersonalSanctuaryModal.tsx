import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookHeart,
  Brain,
  CalendarDays,
  ImagePlus,
  KeyRound,
  Lock,
  Mic,
  Plus,
  Search,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  Conversation,
  FeatureFlagsConfig,
  MemoryAlbumRecord,
  MemoryBookmarkRecord,
  MoodCalendarEntry,
  MoodType,
  PasskeyCredentialRecord,
  SecretDiaryEntry,
  VoiceDiaryEntry,
} from '../types';
import { canUseFeature } from '../services/featureService';
import { hashAppLockPin } from '../services/firebaseUserService';
import { verifyPasskeyAssertion } from '../services/securityCenterService';
import {
  addItemToMemoryAlbum,
  createMemoryAlbum,
  deleteMemoryAlbum,
  deleteSecretDiaryEntry,
  deleteVoiceDiaryEntry,
  fetchFriendLatestSharedMoods,
  getSecretDiaryPinStorageKey,
  MOOD_OPTIONS,
  saveMoodCalendarEntry,
  saveSecretDiaryEntry,
  saveVoiceDiaryRecording,
  searchMemoriesWithAi,
  subscribeMemoryAlbums,
  subscribeMoodCalendar,
  subscribeSecretDiary,
  subscribeVoiceDiary,
  updateMemoryAlbumSharing,
} from '../services/personalSpacesService';

export type PersonalSanctuaryTab =
  | 'scrapbook'
  | 'moodCalendar'
  | 'secretDiary'
  | 'voiceDiary'
  | 'aiMemorySearch';

interface PersonalSanctuaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: PersonalSanctuaryTab;
  uid: string;
  userName: string;
  conversations: Conversation[];
  bookmarks?: MemoryBookmarkRecord[];
  passkeys?: PasskeyCredentialRecord[];
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
}

export const PersonalSanctuaryModal: React.FC<PersonalSanctuaryModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'scrapbook',
  uid,
  conversations,
  bookmarks = [],
  passkeys = [],
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
}) => {
  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const tabDefs: Array<{
    id: PersonalSanctuaryTab;
    flagKey: keyof FeatureFlagsConfig['friendship'];
    label: string;
    emoji: string;
  }> = [
    { id: 'scrapbook', flagKey: 'memoryScrapbook', label: 'Scrapbook', emoji: '📖' },
    { id: 'moodCalendar', flagKey: 'moodCalendar', label: 'Mood Calendar', emoji: '📅' },
    { id: 'secretDiary', flagKey: 'secretDiary', label: 'Secret Diary', emoji: '🔒' },
    { id: 'voiceDiary', flagKey: 'voiceDiary', label: 'Voice Diary', emoji: '🎙️' },
    { id: 'aiMemorySearch', flagKey: 'aiMemorySearch', label: 'AI Memory', emoji: '🧠' },
  ];

  const visibleTabs = tabDefs.filter(
    (t) => canUseFeature(featureFlags, 'friendship', t.flagKey, fCtx).visible
  );

  const [activeTab, setActiveTab] = useState<PersonalSanctuaryTab>(initialTab);
  const [albums, setAlbums] = useState<MemoryAlbumRecord[]>([]);
  const [moods, setMoods] = useState<MoodCalendarEntry[]>([]);
  const [friendMoods, setFriendMoods] = useState<Array<MoodCalendarEntry & { friendUid: string }>>([]);
  const [diaryEntries, setDiaryEntries] = useState<SecretDiaryEntry[]>([]);
  const [voiceEntries, setVoiceEntries] = useState<VoiceDiaryEntry[]>([]);

  // Scrapbook state
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [newAlbumTitle, setNewAlbumTitle] = useState('');
  const [itemTitle, setItemTitle] = useState('');
  const [itemText, setItemText] = useState('');
  const [itemPhoto, setItemPhoto] = useState<File | null>(null);

  // Mood Calendar state
  const todayKey = new Date().toISOString().slice(0, 10);
  const [pickedDateKey, setPickedDateKey] = useState(todayKey);
  const [pickedMood, setPickedMood] = useState<MoodType>('happy');
  const [moodNote, setMoodNote] = useState('');
  const [shareMood, setShareMood] = useState(false);

  // Secret Diary lock & entry state
  const [storedPinHash, setStoredPinHash] = useState<string | null>(() => {
    try {
      return localStorage.getItem(getSecretDiaryPinStorageKey(uid));
    } catch {
      return null;
    }
  });
  const [diaryUnlocked, setDiaryUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [diaryTitle, setDiaryTitle] = useState('');
  const [diaryBody, setDiaryBody] = useState('');
  const [diaryMood, setDiaryMood] = useState<MoodType>('calm');
  const [diaryPhoto, setDiaryPhoto] = useState<File | null>(null);
  const [diarySearch, setDiarySearch] = useState('');

  // Voice Diary recorder state
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [voiceTitle, setVoiceTitle] = useState('');
  const [voiceDesc, setVoiceDesc] = useState('');
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const [voiceErr, setVoiceErr] = useState<string | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // AI Memory Search state
  const [aiQuery, setAiQuery] = useState('');
  const [aiSearching, setAiSearching] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [aiModelLabel, setAiModelLabel] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const peerMap = useMemo(() => {
    const map = new Map<string, string>();
    conversations.forEach((c) => {
      if (!c.isGroup && c.peerUid) map.set(c.peerUid, c.name);
    });
    return map;
  }, [conversations]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen || !uid) return;
    try {
      setStoredPinHash(localStorage.getItem(getSecretDiaryPinStorageKey(uid)));
    } catch {
      // ignore
    }
    const unsubs = [
      subscribeMemoryAlbums(uid, setAlbums),
      subscribeMoodCalendar(uid, setMoods),
      subscribeSecretDiary(uid, setDiaryEntries),
      subscribeVoiceDiary(uid, setVoiceEntries),
    ];
    const friendUids = Array.from(peerMap.keys());
    if (friendUids.length > 0) {
      void fetchFriendLatestSharedMoods(friendUids).then(setFriendMoods);
    }
    return () => unsubs.forEach((u) => u());
  }, [isOpen, uid, peerMap]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        mediaRecRef.current.stop();
      }
    };
  }, []);

  if (!isOpen) return null;

  const selectedAlbum = albums.find((a) => a.id === selectedAlbumId) || albums[0] || null;
  const moodMap = new Map(moods.map((m) => [m.dateKey, m]));

  // Calendar grid for current month
  const nowDt = new Date();
  const year = nowDt.getFullYear();
  const month = nowDt.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();

  const handleDiaryPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim().length < 4) {
      setPinError('Enter at least 4 digits/characters.');
      return;
    }
    const hashed = await hashAppLockPin(pinInput.trim(), uid);
    if (!storedPinHash) {
      localStorage.setItem(getSecretDiaryPinStorageKey(uid), hashed);
      setStoredPinHash(hashed);
      setDiaryUnlocked(true);
      setPinInput('');
      setPinError(null);
      return;
    }
    if (hashed === storedPinHash) {
      setDiaryUnlocked(true);
      setPinInput('');
      setPinError(null);
    } else {
      setPinError('Incorrect Secret Diary PIN.');
    }
  };

  const handleBiometricUnlock = async () => {
    setPinError(null);
    try {
      await verifyPasskeyAssertion(passkeys);
      setDiaryUnlocked(true);
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Biometric unlock cancelled or unavailable.');
    }
  };

  const startVoiceRecording = async () => {
    setVoiceErr(null);
    setRecordedBlob(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        setRecordedBlob(blob);
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecordSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      setVoiceErr('Microphone permission required to record Voice Diary notes.');
    }
  };

  const stopVoiceRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    }
  };

  const handleUploadVoice = async () => {
    if (!recordedBlob || !voiceTitle.trim()) return;
    setUploadingVoice(true);
    setVoiceErr(null);
    try {
      await saveVoiceDiaryRecording({
        uid,
        title: voiceTitle,
        description: voiceDesc,
        audioBlob: recordedBlob,
        durationSec: Math.max(1, recordSec),
      });
      setRecordedBlob(null);
      setVoiceTitle('');
      setVoiceDesc('');
      setRecordSec(0);
    } catch (err) {
      setVoiceErr(err instanceof Error ? err.message : 'Failed to save voice note.');
    } finally {
      setUploadingVoice(false);
    }
  };

  const handleRunAiMemorySearch = async (mode: 'search' | 'summarize') => {
    if (mode === 'search' && !aiQuery.trim()) return;
    setAiSearching(true);
    setAiError(null);
    try {
      const memories: Array<{ source: string; title: string; snippet: string; dateLabel?: string }> = [];
      conversations.slice(0, 12).forEach((conv) => {
        (conv.messages || []).slice(-18).forEach((m) => {
          if (m.text?.trim()) {
            memories.push({
              source: `Chat with ${conv.name}`,
              title: `${m.senderName || conv.name}`,
              snippet: m.text.slice(0, 280),
              dateLabel: m.createdAtMs ? new Date(m.createdAtMs).toLocaleDateString() : undefined,
            });
          }
        });
      });
      bookmarks.slice(0, 20).forEach((bm) => {
        memories.push({
          source: 'Saved Bookmark',
          title: bm.note || 'Saved Bookmark',
          snippet: bm.preview.slice(0, 280),
          dateLabel: new Date(bm.createdAtMs).toLocaleDateString(),
        });
      });
      albums.forEach((alb) => {
        (alb.items || []).forEach((it) => {
          memories.push({
            source: `Scrapbook: ${alb.title}`,
            title: it.title,
            snippet: it.text.slice(0, 280),
            dateLabel: new Date(it.capturedAtMs).toLocaleDateString(),
          });
        });
      });
      if (diaryUnlocked) {
        diaryEntries.slice(0, 15).forEach((d) => {
          memories.push({
            source: 'Secret Diary',
            title: d.title,
            snippet: d.content.slice(0, 280),
            dateLabel: new Date(d.updatedAtMs).toLocaleDateString(),
          });
        });
      }

      const res = await searchMemoriesWithAi({
        query: mode === 'summarize' ? 'Summarize highlights across my saved chats, scrapbook, and memories.' : aiQuery,
        mode,
        memories: memories.slice(0, 60),
      });
      setAiAnswer(res.answer);
      setAiModelLabel(res.model || null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to search memories right now.');
    } finally {
      setAiSearching(false);
    }
  };

  const filteredDiary = diaryEntries.filter((entry) => {
    const q = diarySearch.trim().toLowerCase();
    if (!q) return true;
    return entry.title.toLowerCase().includes(q) || entry.content.toLowerCase().includes(q);
  });

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-[92dvh] sm:h-[86dvh] bg-[#F6F8FA] dark:bg-[#0B141A] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] shadow-2xl flex flex-col overflow-hidden animate-sheet-up"
      >
        <div className="bg-white dark:bg-[#202C33] border-b border-slate-200 dark:border-[#2A3942] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#25D366]" />
              <span>Personal Sanctuary &amp; Memories</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Your private scrapbook, moods, locked diary, voice notes &amp; AI memory search
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Personal Sanctuary"
            className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-slate-500 dark:text-[#AEBAC1] hover:bg-slate-100 dark:hover:bg-[#2A3942]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="bg-white dark:bg-[#182229] border-b border-slate-200 dark:border-[#2A3942] px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                activeTab === t.id
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#AEBAC1]'
              }`}
            >
              <span>{t.emoji}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto ios-scroll custom-scrollbar p-4 sm:p-5 space-y-4">
          {/* 1. MEMORY SCRAPBOOK */}
          {activeTab === 'scrapbook' && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
                <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <BookHeart className="w-4 h-4 text-pink-500" />
                  <span>Create Memory Scrapbook Album</span>
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newAlbumTitle}
                    onChange={(e) => setNewAlbumTitle(e.target.value)}
                    placeholder="Album name (e.g., Summer 2026 Highlights)"
                    className="flex-1 h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!newAlbumTitle.trim()}
                    onClick={async () => {
                      const created = await createMemoryAlbum({ uid, title: newAlbumTitle });
                      setNewAlbumTitle('');
                      setSelectedAlbumId(created.id);
                    }}
                    className="h-10 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold disabled:opacity-45"
                  >
                    Create
                  </button>
                </div>

                {albums.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {albums.map((alb) => (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => setSelectedAlbumId(alb.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                          selectedAlbum?.id === alb.id
                            ? 'bg-pink-500 text-white'
                            : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#AEBAC1]'
                        }`}
                      >
                        📖 {alb.title} ({alb.items?.length || 0})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {selectedAlbum && (
                <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">{selectedAlbum.title}</h4>
                    <button
                      type="button"
                      onClick={() => void deleteMemoryAlbum(uid, selectedAlbum.id)}
                      className="text-xs text-rose-500 hover:underline inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Album</span>
                    </button>
                  </div>

                  {/* Add Scrapbook Memory */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={itemTitle}
                      onChange={(e) => setItemTitle(e.target.value)}
                      placeholder="Memory caption..."
                      className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <input
                      type="text"
                      value={itemText}
                      onChange={(e) => setItemText(e.target.value)}
                      placeholder="Story or quote..."
                      className="h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] inline-flex items-center gap-1.5 cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-[#0082FB]" />
                      <span>{itemPhoto ? itemPhoto.name.slice(0, 18) : 'Add Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setItemPhoto(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={!itemTitle.trim() && !itemText.trim() && !itemPhoto}
                      onClick={async () => {
                        await addItemToMemoryAlbum({
                          uid,
                          album: selectedAlbum,
                          title: itemTitle || 'Memory',
                          text: itemText,
                          type: itemPhoto ? 'photo' : 'note',
                          photoFile: itemPhoto,
                        });
                        setItemTitle('');
                        setItemText('');
                        setItemPhoto(null);
                      }}
                      className="min-h-[38px] px-4 rounded-xl bg-pink-500 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-45"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save to Album</span>
                    </button>
                  </div>

                  {/* Optional Share with Friends */}
                  {peerMap.size > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-[#2A3942] space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                        <Share2 className="w-3 h-3" />
                        <span>Share this album with selected friends:</span>
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from(peerMap.entries()).slice(0, 10).map(([pUid, pName]) => {
                          const shared = selectedAlbum.sharedWithUids?.includes(pUid);
                          return (
                            <button
                              key={pUid}
                              type="button"
                              onClick={() => {
                                const next = shared
                                  ? selectedAlbum.sharedWithUids.filter((x) => x !== pUid)
                                  : [...(selectedAlbum.sharedWithUids || []), pUid];
                                void updateMemoryAlbumSharing(uid, selectedAlbum, next);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                                shared
                                  ? 'bg-[#25D366]/20 text-[#00A884] dark:text-[#25D366]'
                                  : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#AEBAC1]'
                              }`}
                            >
                              {shared ? '✓ ' : ''}
                              {pName}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Album Items */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    {(selectedAlbum.items || []).map((it) => (
                      <div
                        key={it.itemId}
                        className="rounded-2xl bg-slate-50 dark:bg-[#202C33] p-3 space-y-2 border border-slate-200/70 dark:border-[#2A3942]"
                      >
                        {it.mediaUrl && (
                          <img src={it.mediaUrl} alt={it.title} className="w-full max-h-40 object-cover rounded-xl" />
                        )}
                        <h5 className="text-xs font-bold text-slate-900 dark:text-white">{it.title}</h5>
                        {it.text && <p className="text-xs text-slate-600 dark:text-[#AEBAC1]">{it.text}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. MOOD CALENDAR */}
          {activeTab === 'moodCalendar' && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-[#0082FB]" />
                    <span>Log Mood ({pickedDateKey})</span>
                  </p>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-[#AEBAC1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shareMood}
                      onChange={(e) => setShareMood(e.target.checked)}
                      className="rounded"
                    />
                    <span>Share with friends</span>
                  </label>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {MOOD_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPickedMood(m.id)}
                      className={`p-2 rounded-xl border text-xs font-semibold flex flex-col items-center gap-1 ${
                        pickedMood === m.id
                          ? 'bg-[#25D366]/15 border-[#25D366] text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-600 dark:text-[#AEBAC1]'
                      }`}
                    >
                      <span className="text-lg">{m.emoji}</span>
                      <span>{m.label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={moodNote}
                    onChange={(e) => setMoodNote(e.target.value)}
                    placeholder="Short mood reflection..."
                    className="flex-1 h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void saveMoodCalendarEntry({
                        uid,
                        dateKey: pickedDateKey,
                        mood: pickedMood,
                        note: moodNote,
                        sharedWithFriends: shareMood,
                      }).then(() => setMoodNote(''))
                    }
                    className="h-10 px-4 rounded-xl bg-[#0082FB] text-white text-xs font-semibold"
                  >
                    Save Mood
                  </button>
                </div>
              </div>

              {/* Monthly Calendar Grid */}
              <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-2.5">
                <p className="text-xs font-bold text-slate-700 dark:text-[#AEBAC1] uppercase tracking-wider">
                  {nowDt.toLocaleDateString([], { month: 'long', year: 'numeric' })}
                </p>
                <div className="grid grid-cols-7 gap-1.5 text-center text-[11px]">
                  {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((wd, idx) => (
                    <span key={idx} className="font-bold text-slate-400">
                      {wd}
                    </span>
                  ))}
                  {Array.from({ length: firstWeekday }).map((_, i) => (
                    <div key={`pad_${i}`} />
                  ))}
                  {Array.from({ length: daysInMonth }, (_, idx) => {
                    const day = idx + 1;
                    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const entry = moodMap.get(key);
                    const selected = pickedDateKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPickedDateKey(key)}
                        className={`min-h-[38px] rounded-xl border flex flex-col items-center justify-center transition-colors ${
                          selected
                            ? 'border-[#25D366] bg-[#25D366]/15 font-bold'
                            : 'border-slate-100 dark:border-[#2A3942] bg-slate-50 dark:bg-[#202C33]'
                        }`}
                      >
                        <span className="text-[10px] text-slate-600 dark:text-[#AEBAC1]">{day}</span>
                        <span className="text-xs leading-none">{entry ? entry.emoji : '·'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {friendMoods.length > 0 && (
                <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-2">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Friends&apos; Shared Moods
                  </p>
                  <div className="space-y-1.5">
                    {friendMoods.map((fm) => (
                      <div
                        key={fm.friendUid}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#202C33] text-xs"
                      >
                        <span className="font-semibold text-slate-800 dark:text-white">
                          {fm.emoji} {peerMap.get(fm.friendUid) || 'Friend'} feels {fm.mood}
                        </span>
                        <span className="text-slate-500 truncate max-w-[160px]">{fm.note || fm.dateKey}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. SECRET DIARY */}
          {activeTab === 'secretDiary' && (
            <div className="space-y-4">
              {!diaryUnlocked ? (
                <form
                  onSubmit={handleDiaryPinSubmit}
                  className="max-w-sm mx-auto rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-6 text-center space-y-4"
                >
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center">
                    <Lock className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-base font-display font-bold text-slate-900 dark:text-white">
                      {storedPinHash ? 'Unlock Secret Diary' : 'Create Secret Diary PIN'}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
                      Strictly private to your account. Locked behind your PIN or Passkey.
                    </p>
                  </div>
                  <input
                    type="password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder={storedPinHash ? 'Enter PIN' : 'Set a 4+ char PIN'}
                    className="w-full h-11 px-4 rounded-xl bg-slate-100 dark:bg-[#202C33] text-center text-sm text-slate-900 dark:text-white focus:outline-none"
                  />
                  {pinError && <p className="text-xs text-rose-500">{pinError}</p>}
                  <button
                    type="submit"
                    className="w-full min-h-[44px] rounded-xl bg-indigo-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <Unlock className="w-4 h-4" />
                    <span>{storedPinHash ? 'Unlock Diary' : 'Save PIN & Open'}</span>
                  </button>
                  {storedPinHash && passkeys.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleBiometricUnlock()}
                      className="w-full min-h-[42px] rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-semibold text-slate-800 dark:text-white inline-flex items-center justify-center gap-2"
                    >
                      <KeyRound className="w-4 h-4 text-[#25D366]" />
                      <span>Unlock with Passkey / Biometrics</span>
                    </button>
                  )}
                </form>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={diarySearch}
                        onChange={(e) => setDiarySearch(e.target.value)}
                        placeholder="Search secret entries..."
                        className="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setDiaryUnlocked(false)}
                      className="h-10 px-3 rounded-xl bg-slate-200 dark:bg-[#202C33] text-xs font-semibold text-slate-800 dark:text-white inline-flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Lock</span>
                    </button>
                  </div>

                  <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
                    <input
                      type="text"
                      value={diaryTitle}
                      onChange={(e) => setDiaryTitle(e.target.value)}
                      placeholder="Diary entry title..."
                      className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-white focus:outline-none"
                    />
                    <textarea
                      rows={3}
                      value={diaryBody}
                      onChange={(e) => setDiaryBody(e.target.value)}
                      placeholder="Write privately..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-white resize-none focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2 items-center">
                      <select
                        value={diaryMood}
                        onChange={(e) => setDiaryMood(e.target.value as MoodType)}
                        className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-800 dark:text-white"
                      >
                        {MOOD_OPTIONS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.emoji} {m.label}
                          </option>
                        ))}
                      </select>
                      <label className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] inline-flex items-center gap-1.5 cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5 text-[#0082FB]" />
                        <span>{diaryPhoto ? 'Photo Ready' : 'Photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => setDiaryPhoto(e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={!diaryTitle.trim() || !diaryBody.trim()}
                        onClick={async () => {
                          await saveSecretDiaryEntry({
                            uid,
                            title: diaryTitle,
                            content: diaryBody,
                            mood: diaryMood,
                            photoFile: diaryPhoto,
                          });
                          setDiaryTitle('');
                          setDiaryBody('');
                          setDiaryPhoto(null);
                        }}
                        className="h-9 px-4 rounded-xl bg-indigo-600 text-white text-xs font-semibold ml-auto disabled:opacity-45"
                      >
                        Save Entry
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {filteredDiary.map((e) => (
                      <div
                        key={e.id}
                        className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h5 className="text-sm font-bold text-slate-900 dark:text-white">{e.title}</h5>
                            <p className="text-[11px] text-slate-500">
                              {new Date(e.updatedAtMs).toLocaleString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void deleteSecretDiaryEntry(uid, e.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        {e.photoUrl && (
                          <img src={e.photoUrl} alt={e.title} className="max-h-48 rounded-xl object-cover" />
                        )}
                        <p className="text-xs text-slate-700 dark:text-[#AEBAC1] whitespace-pre-wrap">
                          {e.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* 4. VOICE DIARY */}
          {activeTab === 'voiceDiary' && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
                <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Mic className="w-4 h-4 text-rose-500" />
                  <span>Record Private Voice Diary Note</span>
                </p>

                <div className="flex items-center gap-3">
                  {!recording ? (
                    <button
                      type="button"
                      onClick={() => void startVoiceRecording()}
                      className="min-h-[44px] px-4 rounded-2xl bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-sm"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Start Recording</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopVoiceRecording}
                      className="min-h-[44px] px-4 rounded-2xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-2 animate-pulse"
                    >
                      <Square className="w-4 h-4 fill-current text-rose-500" />
                      <span>Stop ({recordSec}s)</span>
                    </button>
                  )}
                  {recordedBlob && !recording && (
                    <span className="text-xs font-medium text-[#00A884]">
                      Recorded {recordSec}s ready to save
                    </span>
                  )}
                </div>

                {recordedBlob && (
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-[#2A3942]">
                    <input
                      type="text"
                      value={voiceTitle}
                      onChange={(e) => setVoiceTitle(e.target.value)}
                      placeholder="Voice note title (required)"
                      className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <input
                      type="text"
                      value={voiceDesc}
                      onChange={(e) => setVoiceDesc(e.target.value)}
                      placeholder="Optional description..."
                      className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={uploadingVoice || !voiceTitle.trim()}
                      onClick={() => void handleUploadVoice()}
                      className="min-h-[40px] px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold disabled:opacity-45"
                    >
                      {uploadingVoice ? 'Saving Voice Note...' : 'Save Voice Note'}
                    </button>
                  </div>
                )}
                {voiceErr && <p className="text-xs text-rose-500">{voiceErr}</p>}
              </div>

              <div className="space-y-2.5">
                {voiceEntries.map((v) => (
                  <div
                    key={v.id}
                    className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h5 className="text-sm font-bold text-slate-900 dark:text-white">{v.title}</h5>
                        <p className="text-[11px] text-slate-500">
                          {new Date(v.recordedAtMs).toLocaleString()} · {v.durationSec}s
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteVoiceDiaryEntry(uid, v)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {v.description && (
                      <p className="text-xs text-slate-600 dark:text-[#AEBAC1]">{v.description}</p>
                    )}
                    <audio src={v.audioUrl} controls className="w-full h-9" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. AI MEMORY SEARCH */}
          {activeTab === 'aiMemorySearch' && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Brain className="w-4 h-4 text-[#0082FB]" />
                  <span>AI Memory Search &amp; Summary</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-[#8696A0] leading-relaxed">
                  Opt-in private search across your own chats, saved bookmarks, and scrapbook albums
                  {diaryUnlocked ? ' (plus unlocked Secret Diary entries)' : ''}. Nothing is shared with other users.
                </p>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={aiQuery}
                    onChange={(e) => setAiQuery(e.target.value)}
                    placeholder="Ask: What did we plan for our trip? Or summarize funny moments..."
                    className="flex-1 min-w-[200px] h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={aiSearching || !aiQuery.trim()}
                    onClick={() => void handleRunAiMemorySearch('search')}
                    className="h-10 px-4 rounded-xl bg-[#0082FB] text-white text-xs font-semibold disabled:opacity-45"
                  >
                    {aiSearching ? 'Searching...' : 'Search'}
                  </button>
                  <button
                    type="button"
                    disabled={aiSearching}
                    onClick={() => void handleRunAiMemorySearch('summarize')}
                    className="h-10 px-3.5 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-300 text-xs font-semibold disabled:opacity-45"
                  >
                    Summarize Highlights
                  </button>
                </div>
                {aiError && <p className="text-xs text-rose-500">{aiError}</p>}
              </div>

              {aiAnswer && (
                <div className="rounded-3xl bg-white dark:bg-[#182229] border border-[#0082FB]/35 p-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#0082FB]">
                    <span>AI Memory Insight</span>
                    {aiModelLabel && <span className="font-mono">{aiModelLabel}</span>}
                  </div>
                  <p className="text-sm text-slate-800 dark:text-[#E9EDEF] whitespace-pre-wrap leading-relaxed">
                    {aiAnswer}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
