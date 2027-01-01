import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Loader2, Lock, Play, RotateCcw, Trophy } from 'lucide-react';
import type { PetMiniGameId, PetMiniGameScoreRecord, PetSystemConfig } from '../../types';
import { getMergedMiniGameDefs } from '../../services/petUniverseCatalog';
import {
  fetchMiniGameHistory,
  fetchMiniGameTopScores,
  submitMiniGameScore,
} from '../../services/petEntertainmentService';

interface ViewProps {
  uid: string;
  userName?: string;
  petConfig?: PetSystemConfig;
  onNotice?: (msg: string) => void;
}

const MEMORY_EMOJIS = ['🐱', '🦊', '🐼', '🦄', '🐉', '🐧'];
const FOOD_CHOICES = [
  { id: 'berry', emoji: '🍓', label: 'Berry' },
  { id: 'pizza', emoji: '🍕', label: 'Slice' },
  { id: 'cupcake', emoji: '🧁', label: 'Treat' },
  { id: 'milk', emoji: '🥛', label: 'Milk' },
  { id: 'carrot', emoji: '🥕', label: 'Crunch' },
  { id: 'cheese', emoji: '🧀', label: 'Cheese' },
];

function createShuffledMemoryDeck() {
  const deck = [...MEMORY_EMOJIS, ...MEMORY_EMOJIS].map((emoji, idx) => ({
    uid: `${emoji}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    emoji,
    matched: false,
  }));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function createSolvablePuzzle(): number[] {
  const board = [1, 2, 3, 4, 5, 6, 7, 8, 0];
  let blank = 8;
  for (let step = 0; step < 36; step++) {
    const r = Math.floor(blank / 3);
    const c = blank % 3;
    const neighbors: number[] = [];
    if (r > 0) neighbors.push(blank - 3);
    if (r < 2) neighbors.push(blank + 3);
    if (c > 0) neighbors.push(blank - 1);
    if (c < 2) neighbors.push(blank + 1);
    const pick = neighbors[Math.floor(Math.random() * neighbors.length)];
    [board[blank], board[pick]] = [board[pick], board[blank]];
    blank = pick;
  }
  if (board.every((v, idx) => v === (idx === 8 ? 0 : idx + 1))) {
    [board[7], board[8]] = [board[8], board[7]];
  }
  return board;
}

export const PetMiniGamesView: React.FC<ViewProps> = ({ uid, userName, petConfig, onNotice }) => {
  const [activeGame, setActiveGame] = useState<PetMiniGameId | null>(null);
  const [playing, setPlaying] = useState(false);
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(20);
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState<PetMiniGameScoreRecord[]>([]);
  const [topScores, setTopScores] = useState<PetMiniGameScoreRecord[]>([]);

  // Game 1: Memory Match
  const [cards, setCards] = useState<Array<{ uid: string; emoji: string; matched: boolean }>>([]);
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [memoryMoves, setMemoryMoves] = useState(0);

  // Game 2: Catch Treats
  const [catcherLane, setCatcherLane] = useState(2);
  const [fallingDrops, setFallingDrops] = useState<
    Array<{ id: number; lane: number; y: number; emoji: string; pts: number; hazard?: boolean }>
  >([]);

  // Game 3: Sliding Puzzle
  const [puzzleTiles, setPuzzleTiles] = useState<number[]>([]);
  const [puzzleMoves, setPuzzleMoves] = useState(0);

  // Game 4: Pet Jump
  const [isJumping, setIsJumping] = useState(false);
  const [obstacles, setObstacles] = useState<Array<{ id: number; x: number; emoji: string }>>([]);

  // Game 5: Ball Bounce
  const [ballY, setBallY] = useState(35);
  const [ballStreak, setBallStreak] = useState(0);

  // Game 6: Feeding Frenzy
  const [wantedFoodIdx, setWantedFoodIdx] = useState(0);
  const [feedStreak, setFeedStreak] = useState(1);

  const scoreRef = useRef(0);
  const startMsRef = useRef(0);
  const activeGameRef = useRef<PetMiniGameId | null>(null);
  const finishingRef = useRef(false);
  const catcherLaneRef = useRef(2);
  const isJumpingRef = useRef(false);
  const ballVelRef = useRef(2.2);
  const ballYRef = useRef(35);

  const gameDefs = useMemo(() => getMergedMiniGameDefs(petConfig?.universeConfig), [petConfig?.universeConfig]);

  useEffect(() => {
    if (!uid) return;
    void fetchMiniGameHistory(uid).then(setHistory);
    void fetchMiniGameTopScores().then(setTopScores);
  }, [uid]);

  useEffect(() => {
    scoreRef.current = score;
  }, [score]);
  useEffect(() => {
    activeGameRef.current = activeGame;
  }, [activeGame]);
  useEffect(() => {
    catcherLaneRef.current = catcherLane;
  }, [catcherLane]);
  useEffect(() => {
    isJumpingRef.current = isJumping;
  }, [isJumping]);

  const handleFinishGame = async () => {
    const game = activeGameRef.current;
    if (!game || finishingRef.current) return;
    finishingRef.current = true;
    setSubmitting(true);
    try {
      const elapsedSec = Math.max(4, Math.round((Date.now() - startMsRef.current) / 1000));
      const finalScore = Math.max(0, Math.round(scoreRef.current));
      if (finalScore <= 0) {
        onNotice?.('Game ended with 0 points — score some points to earn Pet XP!');
        return;
      }
      const res = await submitMiniGameScore({
        uid,
        displayName: userName,
        gameId: game,
        score: finalScore,
        durationSec: elapsedSec,
        config: petConfig,
      });
      onNotice?.(
        `Finished! Score: ${res.validatedScore} · Earned +${res.xpAwarded} Pet XP${
          res.abilityBonusPct ? ` (+${res.abilityBonusPct}% Ability Bonus)` : ''
        }!`
      );
      const [h, t] = await Promise.all([fetchMiniGameHistory(uid), fetchMiniGameTopScores()]);
      setHistory(h);
      setTopScores(t);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not submit mini-game score.');
    } finally {
      finishingRef.current = false;
      setSubmitting(false);
      setPlaying(false);
      setActiveGame(null);
    }
  };

  // Global countdown timer
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(t);
          void handleFinishGame();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [playing]);

  // Game loop for Catch Treats
  useEffect(() => {
    if (!playing || activeGame !== 'pet_catch') return;
    let tick = 0;
    const id = window.setInterval(() => {
      tick += 1;
      setFallingDrops((prev) => {
        const next: typeof prev = [];
        for (const item of prev) {
          const ny = item.y + 11;
          if (ny >= 84 && ny <= 98 && item.lane === catcherLaneRef.current) {
            setScore((s) => Math.max(0, s + item.pts));
            continue;
          }
          if (ny < 102) next.push({ ...item, y: ny });
        }
        if (tick % 3 === 0) {
          const isHazard = Math.random() < 0.2;
          const treats = [
            { emoji: '🍓', pts: 60 },
            { emoji: '🐟', pts: 80 },
            { emoji: '⭐', pts: 120 },
          ];
          const chosen = treats[Math.floor(Math.random() * treats.length)];
          next.push({
            id: Date.now() + Math.random(),
            lane: Math.floor(Math.random() * 5),
            y: 5,
            emoji: isHazard ? '💣' : chosen.emoji,
            pts: isHazard ? -90 : chosen.pts,
            hazard: isHazard,
          });
        }
        return next;
      });
    }, 170);
    return () => window.clearInterval(id);
  }, [playing, activeGame]);

  // Game loop for Pet Jump
  useEffect(() => {
    if (!playing || activeGame !== 'pet_jump') return;
    let tick = 0;
    const id = window.setInterval(() => {
      tick += 1;
      setObstacles((prev) => {
        const next: typeof prev = [];
        for (const ob of prev) {
          const nx = ob.x - 9;
          if (nx <= 22 && nx >= 12 && !isJumpingRef.current) {
            setScore((s) => Math.max(0, s - 35));
            continue;
          }
          if (nx < 5) {
            setScore((s) => s + 75);
            continue;
          }
          next.push({ ...ob, x: nx });
        }
        if (tick % 6 === 0) {
          const icons = ['🪨', '🌵', '🪵'];
          next.push({
            id: Date.now() + Math.random(),
            x: 96,
            emoji: icons[Math.floor(Math.random() * icons.length)],
          });
        }
        return next;
      });
    }, 140);
    return () => window.clearInterval(id);
  }, [playing, activeGame]);

  // Game loop for Ball Bounce
  useEffect(() => {
    if (!playing || activeGame !== 'pet_ball') return;
    const id = window.setInterval(() => {
      ballVelRef.current = Math.min(7.5, ballVelRef.current + 0.65);
      const ny = ballYRef.current + ballVelRef.current;
      if (ny >= 88) {
        ballYRef.current = 40;
        ballVelRef.current = -2.5;
        setBallStreak(0);
      } else if (ny < 6) {
        ballYRef.current = 6;
        ballVelRef.current = 1.5;
      } else {
        ballYRef.current = ny;
      }
      setBallY(ballYRef.current);
    }, 70);
    return () => window.clearInterval(id);
  }, [playing, activeGame]);

  const startGame = (gameId: PetMiniGameId) => {
    finishingRef.current = false;
    scoreRef.current = 0;
    startMsRef.current = Date.now();
    activeGameRef.current = gameId;
    setActiveGame(gameId);
    setPlaying(true);
    setScore(0);

    if (gameId === 'memory_match') {
      setTimeLeft(45);
      setCards(createShuffledMemoryDeck());
      setFlippedIndices([]);
      setMemoryMoves(0);
    } else if (gameId === 'pet_catch') {
      setTimeLeft(20);
      setCatcherLane(2);
      setFallingDrops([]);
    } else if (gameId === 'pet_puzzle') {
      setTimeLeft(55);
      setPuzzleTiles(createSolvablePuzzle());
      setPuzzleMoves(0);
    } else if (gameId === 'pet_jump') {
      setTimeLeft(20);
      setIsJumping(false);
      setObstacles([]);
    } else if (gameId === 'pet_ball') {
      setTimeLeft(20);
      ballYRef.current = 35;
      ballVelRef.current = 1.5;
      setBallY(35);
      setBallStreak(0);
    } else {
      setTimeLeft(20);
      setWantedFoodIdx(Math.floor(Math.random() * FOOD_CHOICES.length));
      setFeedStreak(1);
    }
  };

  // Memory Flip handler
  const handleFlipCard = (idx: number) => {
    if (flippedIndices.length >= 2 || cards[idx]?.matched || flippedIndices.includes(idx)) return;
    const nextFlipped = [...flippedIndices, idx];
    setFlippedIndices(nextFlipped);
    if (nextFlipped.length === 2) {
      setMemoryMoves((m) => m + 1);
      const [a, b] = nextFlipped;
      if (cards[a].emoji === cards[b].emoji) {
        const updated = cards.map((c, i) => (i === a || i === b ? { ...c, matched: true } : c));
        setCards(updated);
        setScore((s) => s + 130);
        setFlippedIndices([]);
        if (updated.every((c) => c.matched)) {
          const bonus = Math.max(80, timeLeft * 8);
          scoreRef.current = scoreRef.current + 130 + bonus;
          setScore(scoreRef.current);
          window.setTimeout(() => void handleFinishGame(), 350);
        }
      } else {
        window.setTimeout(() => setFlippedIndices([]), 520);
      }
    }
  };

  // Sliding Puzzle handler
  const handleSlideTile = (idx: number) => {
    const blank = puzzleTiles.indexOf(0);
    const r1 = Math.floor(idx / 3);
    const c1 = idx % 3;
    const r2 = Math.floor(blank / 3);
    const c2 = blank % 3;
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;
    const next = [...puzzleTiles];
    [next[idx], next[blank]] = [next[blank], next[idx]];
    setPuzzleTiles(next);
    setPuzzleMoves((m) => m + 1);
    setScore((s) => s + 15);
    if (next.every((v, i) => v === (i === 8 ? 0 : i + 1))) {
      const solveBonus = 600 + timeLeft * 6;
      scoreRef.current = scoreRef.current + 15 + solveBonus;
      setScore(scoreRef.current);
      window.setTimeout(() => void handleFinishGame(), 300);
    }
  };

  const triggerJump = () => {
    if (isJumpingRef.current) return;
    setIsJumping(true);
    window.setTimeout(() => setIsJumping(false), 540);
  };

  const handleBounceBall = () => {
    ballVelRef.current = -6.2;
    const nextStreak = ballStreak + 1;
    setBallStreak(nextStreak);
    setScore((s) => s + 45 + Math.min(80, nextStreak * 8));
  };

  const handleFeedPick = (idx: number) => {
    if (idx === wantedFoodIdx) {
      const gain = 70 + Math.min(80, feedStreak * 10);
      setScore((s) => s + gain);
      setFeedStreak((st) => st + 1);
      setWantedFoodIdx(Math.floor(Math.random() * FOOD_CHOICES.length));
    } else {
      setFeedStreak(1);
      setScore((s) => Math.max(0, s - 25));
    }
  };

  const activeDef = gameDefs.find((g) => g.id === activeGame);

  return (
    <div className="space-y-5">
      {playing && activeGame ? (
        <div className="p-4 sm:p-6 rounded-3xl bg-[#111B21] border border-[#25D366] space-y-4 animate-fade-in">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#25D366] uppercase">
              {activeDef?.emoji || '🎮'} {activeDef?.name || activeGame.replace('_', ' ')}
            </span>
            <div className="flex items-center gap-3">
              <span className="text-sm font-mono font-bold text-[#E9EDEF]">Score: {score}</span>
              <span className="text-sm font-mono font-bold text-amber-300">⏱️ {timeLeft}s</span>
            </div>
          </div>

          {/* GAME 1: MEMORY MATCH */}
          {activeGame === 'memory_match' && (
            <div className="space-y-3">
              <p className="text-[11px] text-[#8696A0] text-center">
                Match all 6 companion pairs! Moves: {memoryMoves}
              </p>
              <div className="grid grid-cols-4 gap-2 max-w-xs mx-auto">
                {cards.map((card, idx) => {
                  const revealed = card.matched || flippedIndices.includes(idx);
                  return (
                    <button
                      key={card.uid}
                      type="button"
                      onClick={() => handleFlipCard(idx)}
                      className={`h-14 rounded-xl border text-2xl flex items-center justify-center transition-all ${
                        card.matched
                          ? 'bg-[#25D366]/20 border-[#25D366]'
                          : revealed
                            ? 'bg-[#202C33] border-[#53BDEB]'
                            : 'bg-[#182229] border-[#2A3942] hover:border-[#25D366]/50'
                      }`}
                    >
                      {revealed ? card.emoji : '❓'}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* GAME 2: CATCH TREATS */}
          {activeGame === 'pet_catch' && (
            <div className="space-y-3">
              <div className="relative h-56 rounded-2xl bg-[#0D161C] border border-[#2A3942] overflow-hidden">
                {fallingDrops.map((drop) => (
                  <span
                    key={drop.id}
                    className="absolute text-xl -translate-x-1/2"
                    style={{ left: `${drop.lane * 20 + 10}%`, top: `${drop.y}%` }}
                  >
                    {drop.emoji}
                  </span>
                ))}
                <div
                  className="absolute bottom-2 -translate-x-1/2 text-3xl transition-all duration-100"
                  style={{ left: `${catcherLane * 20 + 10}%` }}
                >
                  🧺
                </div>
              </div>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setCatcherLane((l) => Math.max(0, l - 1))}
                  className="px-6 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-white text-xs font-bold"
                >
                  ← Move Left
                </button>
                <button
                  type="button"
                  onClick={() => setCatcherLane((l) => Math.min(4, l + 1))}
                  className="px-6 py-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-white text-xs font-bold"
                >
                  Move Right →
                </button>
              </div>
            </div>
          )}

          {/* GAME 3: SLIDING TILE PUZZLE */}
          {activeGame === 'pet_puzzle' && (
            <div className="space-y-3">
              <p className="text-[11px] text-[#8696A0] text-center">
                Arrange tiles 1–8 in order! Moves: {puzzleMoves}
              </p>
              <div className="grid grid-cols-3 gap-2 max-w-[230px] mx-auto">
                {puzzleTiles.map((tile, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={tile === 0}
                    onClick={() => handleSlideTile(idx)}
                    className={`h-16 rounded-xl font-mono text-lg font-extrabold flex items-center justify-center ${
                      tile === 0
                        ? 'bg-[#0D161C] border border-dashed border-[#2A3942]'
                        : 'bg-[#182229] hover:bg-[#202C33] border border-[#25D366]/45 text-[#E9EDEF]'
                    }`}
                  >
                    {tile === 0 ? '' : tile}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* GAME 4: PET JUMP RUNNER */}
          {activeGame === 'pet_jump' && (
            <div className="space-y-3">
              <div className="relative h-40 rounded-2xl bg-[#0D161C] border border-[#2A3942] overflow-hidden">
                <div className="absolute bottom-6 inset-x-0 border-b-2 border-[#25D366]/40" />
                <span
                  className="absolute left-[16%] text-3xl transition-all duration-150"
                  style={{ bottom: isJumping ? '68px' : '24px' }}
                >
                  🐾
                </span>
                {obstacles.map((ob) => (
                  <span
                    key={ob.id}
                    className="absolute bottom-6 text-2xl"
                    style={{ left: `${ob.x}%` }}
                  >
                    {ob.emoji}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={triggerJump}
                className="w-full py-3 rounded-2xl bg-sky-500 hover:bg-sky-400 text-[#0B141A] text-sm font-extrabold"
              >
                ⬆️ JUMP OBSTACLE!
              </button>
            </div>
          )}

          {/* GAME 5: BALL BOUNCE JUGGLE */}
          {activeGame === 'pet_ball' && (
            <div className="space-y-3">
              <div className="relative h-56 rounded-2xl bg-[#0D161C] border border-[#2A3942] overflow-hidden">
                <span className="absolute top-2 left-3 text-[11px] font-bold text-amber-300">
                  Juggle Streak: x{ballStreak}
                </span>
                <button
                  type="button"
                  onClick={handleBounceBall}
                  className="absolute left-1/2 -translate-x-1/2 text-4xl cursor-pointer active:scale-110 transition-transform"
                  style={{ top: `${ballY}%` }}
                >
                  ⚽
                </button>
              </div>
              <button
                type="button"
                onClick={handleBounceBall}
                className="w-full py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-[#0B141A] text-xs font-extrabold"
              >
                ⚽ BOUNCE UP!
              </button>
            </div>
          )}

          {/* GAME 6: FEEDING FRENZY */}
          {activeGame === 'pet_feeding' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#0D161C] border border-[#2A3942] text-center space-y-1">
                <p className="text-[11px] text-[#8696A0]">Your Companion Craves:</p>
                <p className="text-4xl">{FOOD_CHOICES[wantedFoodIdx].emoji}</p>
                <p className="text-xs font-bold text-[#25D366]">
                  {FOOD_CHOICES[wantedFoodIdx].label} · Combo x{feedStreak}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {FOOD_CHOICES.map((f, idx) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handleFeedPick(idx)}
                    className="p-3 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] flex flex-col items-center gap-1"
                  >
                    <span className="text-2xl">{f.emoji}</span>
                    <span className="text-[11px] font-semibold text-[#E9EDEF]">{f.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setPlaying(false);
                setActiveGame(null);
              }}
              className="px-4 py-2.5 rounded-xl bg-[#202C33] text-[#AEBAC1] text-xs font-semibold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Quit
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleFinishGame()}
              className="flex-1 min-h-[42px] rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-2"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Submit Score &amp; Claim Pet XP</span>}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {gameDefs.map((g) => (
              <div
                key={g.id}
                className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <span className="w-12 h-12 rounded-xl bg-[#182229] border border-[#2A3942] flex items-center justify-center text-2xl shrink-0">
                    {g.emoji}
                  </span>
                  <div className="min-w-0">
                    <h5 className="text-xs font-bold text-[#E9EDEF] truncate">{g.name}</h5>
                    <p className="text-[11px] text-[#8696A0] line-clamp-2 mt-0.5">{g.description}</p>
                    <p className="text-[10px] text-amber-300 mt-1 capitalize">
                      {g.difficulty} · Cap {g.dailyPlayLimit}/day
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#2A3942]">
                  <span className="text-[10px] font-semibold text-[#25D366]">
                    +{g.baseXpReward} to +{g.baseXpReward + g.bonusXpMax} Pet XP
                  </span>
                  {g.enabled ? (
                    <button
                      type="button"
                      onClick={() => startGame(g.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold flex items-center gap-1"
                    >
                      <Play className="w-3 h-3 fill-current" /> Play
                    </button>
                  ) : (
                    <span className="px-2.5 py-1 rounded-xl bg-[#202C33] text-[#8696A0] text-[10px] flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Paused
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Leaderboards & History */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#2A3942]">
            <div className="space-y-2">
              <h5 className="text-xs font-bold uppercase tracking-wider text-[#8696A0] flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                <span>Top Mini-Game Scores</span>
              </h5>
              <div className="space-y-1.5">
                {topScores.slice(0, 5).map((row) => (
                  <div
                    key={row.id}
                    className="p-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between text-xs"
                  >
                    <span className="font-semibold text-[#E9EDEF] truncate">{row.displayName || 'Player'}</span>
                    <span className="font-mono font-bold text-[#25D366] tabular-nums">{row.score} pts</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h5 className="text-xs font-bold uppercase tracking-wider text-[#8696A0] flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Your Recent Plays</span>
              </h5>
              <div className="space-y-1.5">
                {history.slice(0, 5).map((h) => (
                  <div
                    key={h.id}
                    className="p-2.5 rounded-xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between text-xs"
                  >
                    <span className="capitalize text-[#E9EDEF]">{h.gameId.replace('_', ' ')}</span>
                    <span className="font-mono text-[#25D366]">
                      +{h.xpAwarded ?? 8} XP · {h.score} pts
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
