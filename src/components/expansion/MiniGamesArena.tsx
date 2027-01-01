import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Flame, Gamepad2, Lock, Plus, RotateCcw, Trophy } from 'lucide-react';
import {
  ExpansionConfig,
  MiniGameKind,
  MiniGameSession,
  UserAchievementProgress,
  UserPointsRecord,
} from '../../types';
import {
  awardAchievementAndPoints,
  createMiniGameSession,
  playExpansionSfx,
  subscribeMiniGameSessions,
  subscribePointsLeaderboard,
  subscribeUserAchievements,
  subscribeUserPoints,
  updateMiniGameSession,
} from '../../services/expansionService';

const TTT_WINS = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkTttWinner(board: string[]): string | 'draw' | null {
  for (const [a, b, c] of TTT_WINS) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  return board.every(Boolean) ? 'draw' : null;
}

const QUIZ_QUESTIONS = [
  {
    q: 'Which gesture best strengthens a long-distance friendship?',
    options: ['Checking in spontaneously', 'Ignoring messages for weeks', 'Forgetting birthdays', 'Turning off read alerts'],
    ans: 0,
  },
  {
    q: 'What unlocks a locked Friendship Time Capsule?',
    options: ['Server timestamp reaches unlock time', 'Refreshing 10 times', 'Changing theme', 'Sending an emoji'],
    ans: 0,
  },
  {
    q: 'What makes a group playlist great?',
    options: ['Upvoting tracks everyone loves', 'Only one person choosing', 'Muted audio', 'Deleting all songs'],
    ans: 0,
  },
  {
    q: 'How does Smart Translator preserve messages?',
    options: ['Keeps original text untouched below translation', 'Overwrites history forever', 'Deletes sender name', 'Only works in English'],
    ans: 0,
  },
];

const MEMORY_EMOJIS = ['🌟', '🎮', '🎨', '🎧', '🧁', '🚀', '💎', '🦋'];

export const MiniGamesSection: React.FC<{
  uid: string;
  userName: string;
  peerUid?: string;
  peerName?: string;
  expansionConfig: ExpansionConfig;
}> = ({ uid, userName, peerUid, peerName, expansionConfig }) => {
  const [sessions, setSessions] = useState<MiniGameSession[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Quiz Battle local round state
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [quizDone, setQuizDone] = useState(false);

  // Word Chain input
  const [wordDraft, setWordDraft] = useState('');
  const [wordError, setWordError] = useState('');

  // Memory Match Rush state
  const [deck, setDeck] = useState<Array<{ id: number; emoji: string; flipped: boolean; matched: boolean }>>([]);
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [matchMoves, setMatchMoves] = useState(0);

  const resetMemoryDeck = () => {
    const pairs = [...MEMORY_EMOJIS, ...MEMORY_EMOJIS]
      .sort(() => Math.random() - 0.5)
      .map((emoji, idx) => ({ id: idx, emoji, flipped: false, matched: false }));
    setDeck(pairs);
    setFlippedIndices([]);
    setMatchMoves(0);
  };

  useEffect(() => {
    resetMemoryDeck();
  }, []);

  useEffect(() => {
    return subscribeMiniGameSessions(uid, (rows) => {
      setSessions(rows);
      setSelectedId((prev) => (prev && rows.some((r) => r.id === prev) ? prev : rows[0]?.id || null));
    });
  }, [uid]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) || null,
    [sessions, selectedId]
  );

  const startSession = async (gameKind: MiniGameKind) => {
    if (creating) return;
    setCreating(true);
    try {
      const id = await createMiniGameSession({
        gameKind,
        creatorUid: uid,
        creatorName: userName,
        peerUid,
      });
      setSelectedId(id);
      if (gameKind === 'quiz_battle') {
        setQuizIdx(0);
        setQuizScore(0);
        setQuizDone(false);
      }
      if (gameKind === 'memory_match') {
        resetMemoryDeck();
      }
    } finally {
      setCreating(false);
    }
  };

  const handleTttCell = async (idx: number) => {
    if (!activeSession || activeSession.gameKind !== 'tic_tac_toe') return;
    if (activeSession.status === 'finished') return;
    const board = [...(activeSession.board || Array(9).fill(''))];
    if (board[idx]) return;

    const mySymbol = activeSession.creatorUid === uid ? 'X' : 'O';
    const xCount = board.filter((c) => c === 'X').length;
    const oCount = board.filter((c) => c === 'O').length;
    // Allow creator solo pass-and-play if only 1 player, else alternate
    const isSolo = activeSession.playerIds.length <= 1;
    const nextSym = isSolo ? (xCount <= oCount ? 'X' : 'O') : mySymbol;
    board[idx] = nextSym;

    const winner = checkTttWinner(board);
    const nextScores = { ...(activeSession.scores || {}) };
    if (winner && winner !== 'draw') {
      nextScores[uid] = (nextScores[uid] || 0) + 1;
    }

    await updateMiniGameSession(activeSession.id, {
      board,
      status: winner ? 'finished' : 'active',
      winnerUid: winner && winner !== 'draw' ? uid : undefined,
      scores: nextScores,
    });

    if (winner) {
      playExpansionSfx('win');
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_game_winner',
        pointsDelta: 80,
        challengeId: 'chal_games',
      }).catch(() => {});
    }
  };

  const handleQuizOption = async (optIdx: number) => {
    if (quizDone) return;
    const q = QUIZ_QUESTIONS[quizIdx];
    const gained = optIdx === q.ans ? 25 : 0;
    const nextScore = quizScore + gained;
    setQuizScore(nextScore);

    if (quizIdx + 1 >= QUIZ_QUESTIONS.length) {
      setQuizDone(true);
      if (activeSession && activeSession.gameKind === 'quiz_battle') {
        await updateMiniGameSession(activeSession.id, {
          status: 'finished',
          scores: { ...(activeSession.scores || {}), [uid]: nextScore },
        });
      }
      playExpansionSfx('win');
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_game_winner',
        pointsDelta: Math.max(20, nextScore),
        challengeId: 'chal_games',
      }).catch(() => {});
    } else {
      setQuizIdx((i) => i + 1);
    }
  };

  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || activeSession.gameKind !== 'word_chain') return;
    const clean = wordDraft.trim().toLowerCase().replace(/[^a-z]/g, '');
    if (clean.length < 2) {
      setWordError('Enter a word with at least 2 letters.');
      return;
    }
    const existing = activeSession.words || [];
    if (existing.some((w) => w.word === clean)) {
      setWordError('That word was already used!');
      return;
    }
    if (existing.length > 0) {
      const lastWord = existing[existing.length - 1].word;
      const neededChar = lastWord[lastWord.length - 1];
      if (clean[0] !== neededChar) {
        setWordError(`Word must start with "${neededChar.toUpperCase()}".`);
        return;
      }
    }
    setWordError('');
    setWordDraft('');
    const nextWords = [...existing, { uid, name: userName, word: clean }];
    await updateMiniGameSession(activeSession.id, {
      words: nextWords,
      scores: { ...(activeSession.scores || {}), [uid]: ((activeSession.scores || {})[uid] || 0) + 10 },
    });
    if (nextWords.length >= 4) {
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_game_winner',
        pointsDelta: 40,
        challengeId: 'chal_games',
      }).catch(() => {});
    }
  };

  const handleFlipCard = (idx: number) => {
    if (deck[idx].flipped || deck[idx].matched || flippedIndices.length >= 2) return;
    const nextDeck = deck.map((c, i) => (i === idx ? { ...c, flipped: true } : c));
    const nextFlipped = [...flippedIndices, idx];
    setDeck(nextDeck);
    setFlippedIndices(nextFlipped);

    if (nextFlipped.length === 2) {
      setMatchMoves((m) => m + 1);
      const [a, b] = nextFlipped;
      if (nextDeck[a].emoji === nextDeck[b].emoji) {
        window.setTimeout(() => {
          setDeck((cur) => {
            const updated = cur.map((c, i) => (i === a || i === b ? { ...c, matched: true } : c));
            if (updated.every((c) => c.matched)) {
              playExpansionSfx('win');
              void awardAchievementAndPoints({
                uid,
                displayName: userName,
                achievementId: 'ach_game_winner',
                pointsDelta: 80,
                challengeId: 'chal_games',
              }).catch(() => {});
              if (activeSession && activeSession.gameKind === 'memory_match') {
                void updateMiniGameSession(activeSession.id, {
                  status: 'finished',
                  scores: { ...(activeSession.scores || {}), [uid]: 100 },
                });
              }
            }
            return updated;
          });
          setFlippedIndices([]);
        }, 320);
      } else {
        window.setTimeout(() => {
          setDeck((cur) => cur.map((c, i) => (i === a || i === b ? { ...c, flipped: false } : c)));
          setFlippedIndices([]);
        }, 650);
      }
    }
  };

  const enabledGames: Array<{ kind: MiniGameKind; label: string; emoji: string }> = [
    { kind: 'tic_tac_toe', label: 'Tic-Tac-Toe', emoji: '⭕' },
    { kind: 'quiz_battle', label: 'Quiz Battle', emoji: '❓' },
    { kind: 'word_chain', label: 'Word Chain', emoji: '🔤' },
    { kind: 'memory_match', label: 'Memory Match', emoji: '🃏' },
  ].filter((g) => expansionConfig.enabledMiniGames?.[g.kind as MiniGameKind] !== false) as Array<{
    kind: MiniGameKind;
    label: string;
    emoji: string;
  }>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500 dark:text-[#8696A0]">
          {peerName ? `Synced with ${peerName}` : 'Start a live match & earn Achievement XP'}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {enabledGames.map((g) => (
            <button
              key={g.kind}
              type="button"
              onClick={() => void startSession(g.kind)}
              disabled={creating}
              className="px-2.5 py-1.5 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#008069] dark:text-[#25D366] text-xs font-bold flex items-center gap-1"
            >
              <span>{g.emoji}</span>
              <span>New {g.label}</span>
            </button>
          ))}
        </div>
      </div>

      {sessions.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto touch-pan-x no-scrollbar pb-1">
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedId(s.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 border ${
                selectedId === s.id
                  ? 'bg-[#25D366] text-[#111B21] border-[#25D366]'
                  : 'bg-white dark:bg-[#182229] text-slate-700 dark:text-[#E9EDEF] border-slate-200 dark:border-[#2A3942]'
              }`}
            >
              {s.title}
            </button>
          ))}
        </div>
      )}

      {!activeSession ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#2A3942] p-6 text-center text-xs text-slate-500 dark:text-[#8696A0]">
          <Gamepad2 className="w-8 h-8 mx-auto mb-2 text-[#25D366]" />
          Tap any game button above to start playing!
        </div>
      ) : (
        <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">{activeSession.title}</h4>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] uppercase">
              {activeSession.status}
            </span>
          </div>

          {activeSession.gameKind === 'tic_tac_toe' && (() => {
            const board = activeSession.board || Array(9).fill('');
            const winner = checkTttWinner(board);
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 max-w-[230px] mx-auto">
                  {board.map((cell, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => void handleTttCell(i)}
                      className="h-16 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-2xl font-extrabold text-slate-900 dark:text-[#E9EDEF] flex items-center justify-center hover:border-[#25D366]"
                    >
                      {cell}
                    </button>
                  ))}
                </div>
                {winner && (
                  <p className="text-center text-xs font-bold text-[#008069] dark:text-[#25D366]">
                    {winner === 'draw' ? 'Match Drawn!' : `Player ${winner} Wins! (+80 XP)`}
                  </p>
                )}
              </div>
            );
          })()}

          {activeSession.gameKind === 'quiz_battle' && (
            <div className="space-y-3">
              {quizDone ? (
                <div className="text-center space-y-2 py-3">
                  <Trophy className="w-8 h-8 text-amber-400 mx-auto" />
                  <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                    Final Quiz Score: {quizScore} pts
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuizIdx(0);
                      setQuizScore(0);
                      setQuizDone(false);
                    }}
                    className="px-4 py-1.5 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold"
                  >
                    Play Again
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs font-semibold text-slate-500 dark:text-[#8696A0]">
                    Question {quizIdx + 1} / {QUIZ_QUESTIONS.length} · Score {quizScore}
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-[#E9EDEF]">
                    {QUIZ_QUESTIONS[quizIdx].q}
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    {QUIZ_QUESTIONS[quizIdx].options.map((opt, idx) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => void handleQuizOption(idx)}
                        className="px-3 py-2.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] hover:border-[#25D366] text-left text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {activeSession.gameKind === 'word_chain' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {(activeSession.words || []).map((w, idx) => (
                  <span
                    key={`${w.word}_${idx}`}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-bold text-slate-800 dark:text-[#E9EDEF]"
                  >
                    {w.word}
                  </span>
                ))}
                {(activeSession.words || []).length === 0 && (
                  <span className="text-xs text-slate-500 dark:text-[#8696A0]">
                    Type any starting word to launch the chain!
                  </span>
                )}
              </div>
              <form onSubmit={handleAddWord} className="flex gap-2">
                <input
                  type="text"
                  value={wordDraft}
                  onChange={(e) => setWordDraft(e.target.value)}
                  placeholder="Next word..."
                  className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>
              {wordError && <p className="text-xs text-rose-500">{wordError}</p>}
            </div>
          )}

          {activeSession.gameKind === 'memory_match' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-[#8696A0]">
                <span>Moves: {matchMoves}</span>
                <button
                  type="button"
                  onClick={resetMemoryDeck}
                  className="inline-flex items-center gap-1 text-[#008069] dark:text-[#25D366] font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Shuffle</span>
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2 max-w-[260px] mx-auto">
                {deck.map((card, i) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => handleFlipCard(i)}
                    className={`h-14 rounded-xl text-xl flex items-center justify-center border transition-all ${
                      card.flipped || card.matched
                        ? 'bg-[#25D366]/20 border-[#25D366]'
                        : 'bg-white dark:bg-[#111B21] border-slate-200 dark:border-[#2A3942]'
                    }`}
                  >
                    {card.flipped || card.matched ? card.emoji : '❔'}
                  </button>
                ))}
              </div>
              {deck.length > 0 && deck.every((c) => c.matched) && (
                <p className="text-center text-xs font-bold text-[#008069] dark:text-[#25D366]">
                  All pairs matched in {matchMoves} moves! (+80 XP)
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ===== 9 & 25. ACHIEVEMENTS & CHALLENGES + LEADERBOARD =====
export const AchievementsAndChallengesSection: React.FC<{
  uid: string;
  mode: 'achievements' | 'challenges';
  expansionConfig: ExpansionConfig;
}> = ({ uid, mode, expansionConfig }) => {
  const [ach, setAch] = useState<UserAchievementProgress>({ uid, unlockedIds: [], updatedAtMs: 0 });
  const [pts, setPts] = useState<UserPointsRecord>({
    uid,
    displayName: 'You',
    points: 0,
    challengeProgress: {},
    completedChallengeIds: [],
    updatedAtMs: 0,
  });
  const [leaders, setLeaders] = useState<UserPointsRecord[]>([]);

  useEffect(() => {
    const u1 = subscribeUserAchievements(uid, setAch);
    const u2 = subscribeUserPoints(uid, setPts);
    const u3 = subscribePointsLeaderboard(setLeaders);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [uid]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-gradient-to-r from-[#25D366]/15 to-amber-500/15 border border-[#25D366]/35 p-4 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-slate-600 dark:text-[#8696A0]">Your Friendship XP</p>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-[#E9EDEF] tabular-nums">
            {pts.points} XP
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-bold text-[#008069] dark:text-[#25D366]">
            {ach.unlockedIds.length} / {expansionConfig.achievementRules.filter((r) => r.enabled).length} Badges
          </p>
          <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
            {pts.completedChallengeIds.length} Challenges Done
          </p>
        </div>
      </div>

      {mode === 'achievements' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {expansionConfig.achievementRules
            .filter((r) => r.enabled)
            .map((rule) => {
              const unlocked = ach.unlockedIds.includes(rule.id);
              return (
                <div
                  key={rule.id}
                  className={`rounded-2xl border p-3 flex items-start gap-3 ${
                    unlocked
                      ? 'bg-[#25D366]/10 border-[#25D366]/45'
                      : 'bg-slate-50 dark:bg-[#182229] border-slate-200 dark:border-[#2A3942] opacity-80'
                  }`}
                >
                  <span className="text-2xl">{rule.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
                        {rule.title}
                      </p>
                      {unlocked ? (
                        <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-[#8696A0] mt-0.5">
                      {rule.description}
                    </p>
                    <p className="text-[10.5px] font-bold text-amber-500 mt-1">+{rule.points} XP</p>
                  </div>
                </div>
              );
            })}
        </div>
      ) : (
        <div className="space-y-3">
          {expansionConfig.challengeRules
            .filter((c) => c.enabled)
            .map((ch) => {
              const prog = Math.min(ch.targetCount, pts.challengeProgress?.[ch.id] || 0);
              const pct = Math.min(100, Math.round((prog / Math.max(1, ch.targetCount)) * 100));
              const done = pts.completedChallengeIds.includes(ch.id) || prog >= ch.targetCount;
              return (
                <div
                  key={ch.id}
                  className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xl">{ch.emoji}</span>
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">{ch.title}</p>
                        <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">{ch.description}</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 shrink-0">
                      +{ch.rewardXp} XP
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-[#2A3942] overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full transition-all ${done ? 'bg-[#25D366]' : 'bg-sky-500'}`}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-[#8696A0]">
                    <span>
                      {prog} / {ch.targetCount} · {ch.period}
                    </span>
                    <span className="font-semibold text-[#008069] dark:text-[#25D366]">
                      {done ? 'Completed!' : `${pct}%`}
                    </span>
                  </div>
                </div>
              );
            })}

          {leaders.length > 0 && (
            <div className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2">
              <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-500" />
                <span>Friendship XP Leaderboard</span>
              </p>
              <div className="space-y-1.5">
                {leaders.slice(0, 6).map((row, i) => (
                  <div
                    key={row.uid}
                    className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-slate-50 dark:bg-[#111B21]"
                  >
                    <span className="font-semibold text-slate-800 dark:text-[#E9EDEF] truncate">
                      #{i + 1} {row.displayName} {row.uid === uid ? '(You)' : ''}
                    </span>
                    <span className="font-bold text-[#008069] dark:text-[#25D366] tabular-nums">
                      <Award className="w-3 h-3 inline mr-1" />
                      {row.points} XP
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
