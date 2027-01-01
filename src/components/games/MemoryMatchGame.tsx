import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { createSeededRng, seededShuffle } from '../../utils/seededRandom';
import { playGameSfx } from '../../utils/gameAudio';
import { RollingNumber } from '../../motion/motionPrimitives';

const SYMBOLS = ['💎', '🚀', '🔥', '👑', '🎯', '⚡', '🎧', '🌟'];

interface MemoryCard {
  id: number;
  emoji: string;
  matched: boolean;
}

function createDeck(seed?: number): MemoryCard[] {
  const base = [...SYMBOLS, ...SYMBOLS].map((emoji, idx) => ({
    id: idx,
    emoji,
    matched: false,
  }));
  return seededShuffle(base, createSeededRng(seed));
}

export const MemoryMatchGame: React.FC<GameComponentProps> = ({
  mode,
  difficulty,
  roomState,
  currentUid,
  currentName,
  peerUid,
  peerName,
  isOnlineHost,
  seed,
  onSyncState,
  onFinish,
}) => {
  const roomSeed = seed ?? roomState?.seed;
  const [cards, setCards] = useState<MemoryCard[]>(() => createDeck(roomSeed));
  const [flipped, setFlipped] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [turn, setTurn] = useState<1 | 2>(1);
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const lockedRef = useRef(false);
  const doneRef = useRef(false);

  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const mySide: 1 | 2 = mode === 'online' ? (isOnlineHost ? 1 : 2) : 1;

  // Sync online board state
  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState?.memory) return;
    const rm = roomState.boardState.memory as {
      cards?: MemoryCard[];
      flipped?: number[];
      moves?: number;
      turn?: 1 | 2;
      scores?: [number, number];
    };
    if (Array.isArray(rm.cards)) setCards(rm.cards);
    if (Array.isArray(rm.flipped)) setFlipped(rm.flipped);
    if (typeof rm.moves === 'number') setMoves(rm.moves);
    if (rm.turn === 1 || rm.turn === 2) setTurn(rm.turn);
    if (Array.isArray(rm.scores) && rm.scores.length === 2) setScores([rm.scores[0], rm.scores[1]]);
    if ((rm.flipped?.length || 0) < 2) lockedRef.current = false;
  }, [mode, roomState?.boardState]);

  const matchedCount = useMemo(() => cards.filter((c) => c.matched).length / 2, [cards]);

  useEffect(() => {
    if (matchedCount === SYMBOLS.length && !doneRef.current) {
      doneRef.current = true;
      const myPts = scores[mySide - 1];
      const oppPts = scores[mySide === 1 ? 1 : 0];
      const finalScore = Math.max(80, myPts * 45 + Math.max(0, 120 - moves * 4));
      const oppScoreVal = Math.max(40, oppPts * 45 + Math.max(0, 120 - moves * 4));
      const outcome =
        mode === 'online' || mode === 'bot' || mode === 'pass_and_play'
          ? myPts > oppPts
            ? 'win'
            : myPts < oppPts
              ? 'loss'
              : 'draw'
          : 'win';
      playGameSfx(outcome === 'loss' ? 'lose' : 'win');
      onFinish({
        outcome,
        score: finalScore,
        winnerUid:
          mode === 'online'
            ? outcome === 'draw'
              ? 'draw'
              : outcome === 'win'
                ? currentUid
                : oppUid || 'opponent'
            : undefined,
        scores:
          mode === 'online'
            ? {
                [currentUid]: finalScore,
                ...(oppUid ? { [oppUid]: oppScoreVal } : {}),
              }
            : undefined,
        summary:
          mode === 'online' || mode === 'bot'
            ? `Pairs ${myPts} - ${oppPts} (${moves} moves)`
            : `Cleared ${SYMBOLS.length} pairs in ${moves} moves!`,
      });
    }
  }, [matchedCount, moves, mode, scores, mySide, currentUid, oppUid, onFinish]);

  // Bot turn for Solo vs Bot
  useEffect(() => {
    if (mode !== 'bot' || turn !== 2 || matchedCount === SYMBOLS.length || lockedRef.current) return;
    const timer = window.setTimeout(() => {
      const avail = cards.map((c, idx) => (!c.matched ? idx : -1)).filter((i) => i >= 0);
      if (avail.length < 2) return;
      // Pick first card
      const first = avail[Math.floor(Math.random() * avail.length)];
      let second = avail.filter((i) => i !== first)[Math.floor(Math.random() * (avail.length - 1))];
      // Medium/Hard bot remembers matching pair some % of time
      const matchCandidate = avail.find((i) => i !== first && cards[i].emoji === cards[first].emoji);
      if (
        matchCandidate !== undefined &&
        ((difficulty === 'hard' && Math.random() < 0.72) || (difficulty === 'medium' && Math.random() < 0.35))
      ) {
        second = matchCandidate;
      }

      lockedRef.current = true;
      setFlipped([first, second]);
      setMoves((m) => m + 1);
      playGameSfx('flip');
      const isPair = cards[first].emoji === cards[second].emoji;
      window.setTimeout(() => {
        if (isPair) {
          playGameSfx('score');
          setCards((prev) =>
            prev.map((c, idx) => (idx === first || idx === second ? { ...c, matched: true } : c))
          );
          setScores((prev) => [prev[0], prev[1] + 1]);
        } else {
          setTurn(1);
        }
        setFlipped([]);
        lockedRef.current = false;
      }, 650);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [mode, turn, cards, matchedCount, difficulty]);

  const syncMemory = (
    nextCards: MemoryCard[],
    nextFlipped: number[],
    nextMoves: number,
    nextTurn: 1 | 2,
    nextScores: [number, number]
  ) => {
    if (mode !== 'online' || !onSyncState) return;
    const nextTurnUid = nextTurn === mySide ? currentUid : oppUid;
    void onSyncState(
      {
        memory: {
          cards: nextCards,
          flipped: nextFlipped,
          moves: nextMoves,
          turn: nextTurn,
          scores: nextScores,
        },
      },
      nextTurnUid
    );
  };

  const tapCard = (index: number) => {
    if (lockedRef.current || flipped.includes(index) || cards[index].matched) return;
    if (mode === 'bot' && turn !== 1) return;
    if (mode === 'online' && turn !== mySide) return;

    playGameSfx('flip');
    const nextFlipped = [...flipped, index];
    setFlipped(nextFlipped);

    if (nextFlipped.length === 1) {
      if (mode === 'online') {
        syncMemory(cards, nextFlipped, moves, turn, scores);
      }
      return;
    }

    if (nextFlipped.length === 2) {
      lockedRef.current = true;
      const nextMoves = moves + 1;
      setMoves(nextMoves);
      const [a, b] = nextFlipped;
      if (cards[a].emoji === cards[b].emoji) {
        const nextCards = cards.map((c, idx) =>
          idx === a || idx === b ? { ...c, matched: true } : c
        );
        const nextScores: [number, number] =
          turn === 1 ? [scores[0] + 1, scores[1]] : [scores[0], scores[1] + 1];
        if (mode === 'online') {
          syncMemory(nextCards, nextFlipped, nextMoves, turn, nextScores);
        }
        window.setTimeout(() => {
          playGameSfx('score');
          setCards(nextCards);
          setScores(nextScores);
          setFlipped([]);
          lockedRef.current = false;
          if (mode === 'online') {
            syncMemory(nextCards, [], nextMoves, turn, nextScores);
          }
        }, 320);
      } else {
        const nextTurn: 1 | 2 =
          mode === 'pass_and_play' || mode === 'bot' || mode === 'online'
            ? turn === 1
              ? 2
              : 1
            : 1;
        if (mode === 'online') {
          syncMemory(cards, nextFlipped, nextMoves, turn, scores);
        }
        window.setTimeout(() => {
          setFlipped([]);
          setTurn(nextTurn);
          lockedRef.current = false;
          if (mode === 'online') {
            syncMemory(cards, [], nextMoves, nextTurn, scores);
          }
        }, 720);
      }
    }
  };

  const myPts = scores[mySide - 1];
  const oppPts = scores[mySide === 1 ? 1 : 0];

  return (
    <div className="w-full max-w-sm mx-auto space-y-3 py-2">
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300 tabular-nums">
          Pairs: <RollingNumber value={matchedCount} />/{SYMBOLS.length} · Moves:{' '}
          <RollingNumber value={moves} />
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              lockedRef.current = false;
              setCards(createDeck());
              setFlipped([]);
              setMoves(0);
              setScores([0, 0]);
              setTurn(1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      {(mode === 'online' || mode === 'bot' || mode === 'pass_and_play') && (
        <div className="px-3 py-2 rounded-xl bg-[#0B141A] border border-emerald-500/25 flex items-center justify-between text-xs">
          <span className={turn === mySide ? 'text-emerald-300 font-bold' : 'text-slate-400'}>
            {currentName || 'You'}: <strong className="tabular-nums"><RollingNumber value={myPts} /></strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] font-bold text-sky-300">
            {mode === 'online'
              ? turn === mySide
                ? 'Your Turn'
                : `${peerName || 'Opponent'}'s Turn`
              : mode === 'bot'
                ? turn === 1
                  ? 'Your Turn'
                  : 'Bot Thinking...'
                : `Player ${turn} Turn`}
          </span>
          <span className={turn !== mySide ? 'text-amber-300 font-bold' : 'text-slate-400'}>
            {mode === 'bot' ? 'Bot' : peerName || 'P2'}:{' '}
            <strong className="tabular-nums"><RollingNumber value={oppPts} /></strong>
          </span>
        </div>
      )}

      <div className="grid grid-cols-4 gap-2.5 p-3 rounded-2xl bg-[#0B141A] border border-emerald-500/25">
        {cards.map((card, idx) => {
          const open = card.matched || flipped.includes(idx);
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => tapCard(idx)}
              className={`aspect-square rounded-2xl flex items-center justify-center text-2xl font-bold border ${
                card.matched
                  ? 'bg-emerald-500/25 border-emerald-400'
                  : open
                    ? 'bg-[#202C33] border-sky-400'
                    : 'bg-[#182229] border-[#2A3942] hover:border-emerald-500/40'
              }`}
            >
              {open ? card.emoji : '?'}
            </button>
          );
        })}
      </div>
    </div>
  );
};
