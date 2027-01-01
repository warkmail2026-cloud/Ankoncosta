import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  HelpCircle,
  ListChecks,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  FriendshipQuizItem,
  ListenTogetherRoom,
  SharedGoalRecord,
  SpotifyTrackItem,
} from '../../types';
import {
  createFriendshipQuiz,
  createSharedGoal,
  deleteSharedGoal,
  FRIENDSHIP_QUIZ_PROMPTS,
  submitQuizAnswer,
  toggleSharedGoal,
  updateListenTogetherRoom,
} from '../../services/friendshipHubService';
import { searchSpotifyCatalog } from '../../services/spotifyMusicService';

const AMBIENT_TRACKS = [
  {
    id: 'lofi_breeze',
    title: 'Lo-Fi Night Breeze',
    artist: 'Ambient Studio',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3?filename=lofi-study-112191.mp3',
  },
  {
    id: 'warm_piano',
    title: 'Warm Acoustic Memories',
    artist: 'Chill Collective',
    audioUrl: 'https://cdn.pixabay.com/download/audio/2022/03/15/audio_c8c8a73467.mp3?filename=relaxed-vlog-night-street-131746.mp3',
  },
];

export const ListenTogetherPanel: React.FC<{
  pairId: string;
  myUid: string;
  myName: string;
  room: ListenTogetherRoom | null;
}> = ({ pairId, myUid, myName, room }) => {
  const [searchQ, setSearchQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [spotifyResults, setSpotifyResults] = useState<SpotifyTrackItem[]>([]);
  const [customTitle, setCustomTitle] = useState('');
  const [customAudioUrl, setCustomAudioUrl] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !room?.audioUrl) return;
    if (room.isPlaying) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [room?.isPlaying, room?.audioUrl]);

  const handleSpotifySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQ.trim()) return;
    setSearching(true);
    try {
      const res = await searchSpotifyCatalog(searchQ, ['track'], 6);
      setSpotifyResults(res.tracks || []);
    } catch {
      setSpotifyResults([]);
    } finally {
      setSearching(false);
    }
  };

  const selectTrack = async (track: {
    trackTitle: string;
    artistName: string;
    audioUrl?: string;
    albumArtUrl?: string;
    spotifyUrl?: string;
  }) => {
    await updateListenTogetherRoom(pairId, {
      ...track,
      isPlaying: Boolean(track.audioUrl),
      positionSec: 0,
      updatedByUid: myUid,
      updatedByName: myName,
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-gradient-to-br from-[#1DB954]/20 via-emerald-500/10 to-sky-500/15 border border-[#1DB954]/35 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-[#1DB954]/20 border border-[#1DB954]/40 flex items-center justify-center shrink-0 overflow-hidden">
              {room?.albumArtUrl ? (
                <img src={room.albumArtUrl} alt="Cover" className="w-full h-full object-cover" />
              ) : (
                <Music2 className="w-6 h-6 text-[#1DB954]" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#00A884] dark:text-[#25D366]">
                🎵 Synced Listen Together Room
              </p>
              <h4 className="text-base font-display font-bold text-slate-900 dark:text-white truncate">
                {room?.trackTitle || 'Pick a track to listen in sync'}
              </h4>
              <p className="text-xs text-slate-600 dark:text-[#AEBAC1] truncate">
                {room?.artistName ? `${room.artistName} · Synced by ${room.updatedByName}` : 'Choose from presets, Spotify, or direct audio URL'}
              </p>
            </div>
          </div>

          {room?.audioUrl && (
            <button
              type="button"
              onClick={() =>
                void updateListenTogetherRoom(pairId, {
                  ...room,
                  isPlaying: !room.isPlaying,
                  updatedByUid: myUid,
                  updatedByName: myName,
                })
              }
              className="w-12 h-12 rounded-full bg-[#1DB954] text-white flex items-center justify-center shadow-md shrink-0"
              aria-label={room.isPlaying ? 'Pause for both' : 'Play for both'}
            >
              {room.isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </button>
          )}
        </div>

        {room?.audioUrl && (
          <audio
            ref={audioRef}
            src={room.audioUrl}
            controls
            className="w-full h-9"
          />
        )}
      </div>

      {/* Quick Presets */}
      <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-2.5">
        <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">Ready-to-Sync Chill Tracks</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {AMBIENT_TRACKS.map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() =>
                void selectTrack({
                  trackTitle: tr.title,
                  artistName: tr.artist,
                  audioUrl: tr.audioUrl,
                })
              }
              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#202C33] hover:bg-slate-100 dark:hover:bg-[#2A3942] text-left"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{tr.title}</p>
                <p className="text-[11px] text-slate-500 truncate">{tr.artist}</p>
              </div>
              <Play className="w-4 h-4 text-[#1DB954] shrink-0" />
            </button>
          ))}
        </div>
      </div>

      {/* Spotify Search */}
      <form
        onSubmit={handleSpotifySearch}
        className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
      >
        <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">Search Track on Spotify</p>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Song or artist..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="h-10 px-4 rounded-xl bg-[#1DB954] text-white text-xs font-semibold"
          >
            {searching ? '...' : 'Search'}
          </button>
        </div>
        {spotifyResults.length > 0 && (
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {spotifyResults.map((tr) => (
              <button
                key={tr.id}
                type="button"
                onClick={() =>
                  void selectTrack({
                    trackTitle: tr.name,
                    artistName: tr.artists,
                    albumArtUrl: tr.albumArtUrl,
                    audioUrl: tr.previewUrl,
                    spotifyUrl: tr.spotifyUrl,
                  })
                }
                className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-[#202C33] text-left"
              >
                {tr.albumArtUrl && (
                  <img src={tr.albumArtUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{tr.name}</p>
                  <p className="text-[11px] text-slate-500 truncate">{tr.artists}</p>
                </div>
                <span className="text-[10px] font-semibold text-[#1DB954] shrink-0">Sync Play</span>
              </button>
            ))}
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-[#2A3942] flex flex-wrap gap-2">
          <input
            type="text"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Custom track title"
            className="flex-1 min-w-[140px] h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
          />
          <input
            type="url"
            value={customAudioUrl}
            onChange={(e) => setCustomAudioUrl(e.target.value)}
            placeholder="MP3/audio URL (https://...)"
            className="flex-1 min-w-[160px] h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
          />
          <button
            type="button"
            disabled={!customTitle.trim() || !customAudioUrl.trim()}
            onClick={() => {
              void selectTrack({
                trackTitle: customTitle,
                artistName: myName,
                audioUrl: customAudioUrl,
              });
              setCustomTitle('');
              setCustomAudioUrl('');
            }}
            className="h-9 px-3 rounded-xl bg-slate-800 dark:bg-[#25D366] text-white dark:text-[#0B141A] text-xs font-semibold disabled:opacity-40"
          >
            Sync URL
          </button>
        </div>
      </form>
    </div>
  );
};

export const FriendshipQuizPanel: React.FC<{
  pairId: string;
  myUid: string;
  myName: string;
  peerName: string;
  quizzes: FriendshipQuizItem[];
}> = ({ pairId, myUid, peerName, quizzes }) => {
  const [question, setQuestion] = useState('');
  const [optionsText, setOptionsText] = useState('Option A, Option B, Option C');

  const launchDailyPrompt = async () => {
    const pick = FRIENDSHIP_QUIZ_PROMPTS[Math.floor(Math.random() * FRIENDSHIP_QUIZ_PROMPTS.length)];
    await createFriendshipQuiz({
      pairId,
      creatorUid: myUid,
      question: pick.question,
      options: pick.options,
    });
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const opts = optionsText.split(',').map((s) => s.trim()).filter(Boolean);
    if (!question.trim() || opts.length < 2) return;
    await createFriendshipQuiz({ pairId, creatorUid: myUid, question, options: opts });
    setQuestion('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <HelpCircle className="w-4 h-4 text-purple-500" />
            <span>Friendship Quiz</span>
          </div>
          <button
            type="button"
            onClick={() => void launchDailyPrompt()}
            className="px-3 py-1.5 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-300 text-xs font-semibold inline-flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Random Prompt</span>
          </button>
        </div>

        <form onSubmit={handleCreateCustom} className="space-y-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Write a fun question for both of you..."
            className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              placeholder="Comma-separated choices"
              className="flex-1 h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!question.trim()}
              className="h-9 px-4 rounded-xl bg-purple-600 text-white text-xs font-semibold disabled:opacity-45"
            >
              Ask
            </button>
          </div>
        </form>
      </div>

      <div className="space-y-3">
        {quizzes.map((qz) => {
          const myAns = qz.answersByUid?.[myUid];
          const entries = Object.entries(qz.answersByUid || {});
          const bothSubmitted = qz.revealed || entries.length >= 2;
          const allValues = entries.map(([, v]) => v);
          const isMatch = bothSubmitted && allValues.length >= 2 && allValues[0] === allValues[1];

          return (
            <div
              key={qz.id}
              className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
            >
              <h5 className="text-sm font-semibold text-slate-900 dark:text-white">{qz.question}</h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {qz.options.map((opt) => {
                  const chosen = myAns === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => void submitQuizAnswer({ pairId, quiz: qz, uid: myUid, answer: opt })}
                      className={`px-3 py-2 rounded-xl border text-xs font-medium text-left transition-colors ${
                        chosen
                          ? 'bg-purple-500/15 border-purple-500 text-purple-700 dark:text-purple-300 font-semibold'
                          : 'bg-slate-50 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1]'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              {bothSubmitted ? (
                <div
                  className={`rounded-2xl p-3 text-xs ${
                    isMatch
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <p className="font-bold">
                    {isMatch ? '🧩 Twin Minds! You both picked the same answer!' : '✨ Revealed! Both answers are in:'}
                  </p>
                  <p className="mt-1">
                    You: <strong>{myAns}</strong> · {peerName}:{' '}
                    <strong>{entries.find(([k]) => k !== myUid)?.[1] || '—'}</strong>
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                  {myAns
                    ? `Your pick is locked in! Waiting for ${peerName} to answer before revealing.`
                    : 'Answers stay hidden until both of you submit.'}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const SharedGoalsPanel: React.FC<{
  pairId: string;
  myUid: string;
  goals: SharedGoalRecord[];
}> = ({ pairId, myUid, goals }) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Bucket List');

  const doneCount = goals.filter((g) => g.completed).length;
  const pct = goals.length > 0 ? Math.round((doneCount / goals.length) * 100) : 0;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await createSharedGoal({ pairId, creatorUid: myUid, title, category });
    setTitle('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <ListChecks className="w-4 h-4 text-[#00A884]" />
            <span>Shared Bucket List &amp; Goals</span>
          </div>
          <span className="text-xs font-bold text-[#00A884] dark:text-[#25D366]">{pct}% Done</span>
        </div>
        <div className="h-2 rounded-full bg-slate-100 dark:bg-[#2A3942] overflow-hidden">
          <div className="h-full bg-[#25D366] transition-all" style={{ width: `${pct}%` }} />
        </div>
        <form onSubmit={handleAdd} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a shared goal..."
            className="flex-1 min-w-[160px] h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-white focus:outline-none"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-10 px-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-800 dark:text-white"
          >
            <option value="Bucket List">Bucket List</option>
            <option value="Travel">Travel</option>
            <option value="Fitness">Fitness</option>
            <option value="Study">Study</option>
          </select>
          <button
            type="submit"
            disabled={!title.trim()}
            className="h-10 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-45"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </form>
      </div>

      <div className="space-y-2">
        {goals.map((goal) => (
          <div
            key={goal.id}
            className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] px-4 py-3 flex items-center justify-between gap-3"
          >
            <button
              type="button"
              onClick={() => void toggleSharedGoal(pairId, goal, myUid)}
              className="flex items-center gap-3 min-w-0 flex-1 text-left"
            >
              {goal.completed ? (
                <CheckCircle2 className="w-5 h-5 text-[#25D366] shrink-0" />
              ) : (
                <Circle className="w-5 h-5 text-slate-400 shrink-0" />
              )}
              <div className="min-w-0">
                <p
                  className={`text-sm font-medium truncate ${
                    goal.completed
                      ? 'line-through text-slate-400 dark:text-[#8696A0]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {goal.title}
                </p>
                <p className="text-[11px] text-slate-500">{goal.category}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void deleteSharedGoal(pairId, goal.id)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
