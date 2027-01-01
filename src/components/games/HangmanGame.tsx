import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { createSeededRng } from '../../utils/seededRandom';
import { playGameSfx } from '../../utils/gameAudio';
import { OnlineVersusHud } from './OnlineVersusHud';

const WORD_CLUES = [
  { word: 'PASSKEY', hint: 'Hardware biometric sign-in' },
  { word: 'FIREWALL', hint: 'Network traffic defense' },
  { word: 'CARROM', hint: 'Pocket coins with a striker' },
  { word: 'EMERALD', hint: 'Nexus green signature jewel' },
  { word: 'QUANTUM', hint: 'Next-gen physics computing' },
  { word: 'MULTIPLAYER', hint: 'Play live with friends' },
  { word: 'TOURNAMENT', hint: 'Bracket championship event' },
  { word: 'GALAXY', hint: 'Billions of orbiting stars' },
];

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export const HangmanGame: React.FC<GameComponentProps> = ({
  mode,
  roomState,
  currentUid,
  currentName,
  peerUid,
  peerName,
  seed,
  onPatchState,
  onSyncState,
  onFinish,
}) => {
  const roomSeed = seed ?? roomState?.seed;
  const [idx, setIdx] = useState(() => {
    const rng = createSeededRng(roomSeed);
    return Math.floor(rng() * WORD_CLUES.length);
  });
  const target = WORD_CLUES[idx % WORD_CLUES.length];
  const [guessed, setGuessed] = useState<string[]>([]);
  const doneRef = useRef(false);

  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const oppScore = Number(
    (roomState?.boardState?.scores as Record<string, number> | undefined)?.[oppUid] || 0
  );
  const oppPct = Number(
    (roomState?.boardState?.progress as Record<string, number> | undefined)?.[oppUid] || 0
  );
  const oppDone = (
    roomState?.boardState?.finishedBy as
      | Record<string, { score: number; won?: boolean; busted?: boolean }>
      | undefined
  )?.[oppUid];

  const misses = useMemo(
    () => guessed.filter((ch) => !target.word.includes(ch)).length,
    [guessed, target.word]
  );

  const solved = useMemo(
    () => target.word.split('').every((ch) => guessed.includes(ch)),
    [guessed, target.word]
  );

  const lost = misses >= 6;
  const hitsCount = target.word.split('').filter((ch) => guessed.includes(ch)).length;
  const myPct = Math.round((hitsCount / target.word.length) * 100);
  const myScore = Math.max(0, hitsCount * 20 - misses * 10);

  const publishOnline = (scoreVal: number, pctVal: number, extra?: { won?: boolean; busted?: boolean }) => {
    if (mode !== 'online') return;
    const patch: Record<string, unknown> = {
      scores: { [currentUid]: scoreVal },
      progress: { [currentUid]: pctVal },
      ...(extra ? { finishedBy: { [currentUid]: { score: scoreVal, ...extra } } } : {}),
    };
    if (onPatchState) void onPatchState(patch, undefined, scoreVal);
    else if (onSyncState) void onSyncState(patch);
  };

  useEffect(() => {
    if (mode !== 'online' || doneRef.current || !oppDone) return;
    if (oppDone.won) {
      doneRef.current = true;
      playGameSfx('lose');
      onFinish({
        outcome: 'loss',
        score: myScore,
        winnerUid: oppUid || 'opponent',
        scores: { [currentUid]: myScore, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
        summary: `${peerName || 'Opponent'} solved "${target.word}" first!`,
      });
    } else if (oppDone.busted && lost) {
      doneRef.current = true;
      const won = myScore > oppDone.score;
      const draw = myScore === oppDone.score;
      onFinish({
        outcome: draw ? 'draw' : won ? 'win' : 'loss',
        score: myScore,
        winnerUid: draw ? 'draw' : won ? currentUid : oppUid || 'opponent',
        scores: { [currentUid]: myScore, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
        summary: `Both ran out of tries — ${target.word}`,
      });
    }
  }, [mode, oppDone, lost, myScore, oppUid, currentUid, peerName, target.word, onFinish]);

  const guess = (ch: string) => {
    if (guessed.includes(ch) || solved || lost || doneRef.current) return;
    const next = [...guessed, ch];
    setGuessed(next);
    const hit = target.word.includes(ch);
    playGameSfx(hit ? 'score' : 'error');

    const nowSolved = target.word.split('').every((letter) => next.includes(letter));
    const nowMisses = next.filter((l) => !target.word.includes(l)).length;
    const nowHits = target.word.split('').filter((l) => next.includes(l)).length;
    const nowPct = Math.round((nowHits / target.word.length) * 100);
    const curPts = Math.max(0, nowHits * 20 - nowMisses * 10);

    if (nowSolved && !doneRef.current) {
      doneRef.current = true;
      const winPts = Math.max(60, 160 - nowMisses * 20);
      publishOnline(winPts, 100, { won: true });
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: winPts,
        winnerUid: mode === 'online' ? currentUid : undefined,
        scores: mode === 'online' ? { [currentUid]: winPts, ...(oppUid ? { [oppUid]: oppScore } : {}) } : undefined,
        summary: `Guessed "${target.word}" with ${nowMisses}/6 misses!`,
      });
    } else if (nowMisses >= 6 && !doneRef.current) {
      playGameSfx('lose');
      if (mode === 'online') {
        publishOnline(curPts, nowPct, { busted: true });
        if (oppDone?.busted) {
          doneRef.current = true;
          const won = curPts > oppDone.score;
          const draw = curPts === oppDone.score;
          onFinish({
            outcome: draw ? 'draw' : won ? 'win' : 'loss',
            score: curPts,
            winnerUid: draw ? 'draw' : won ? currentUid : oppUid || 'opponent',
            scores: { [currentUid]: curPts, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
            summary: `Word was ${target.word}`,
          });
        }
      } else {
        doneRef.current = true;
        onFinish({
          outcome: 'loss',
          score: 20,
          summary: `Out of tries — word was ${target.word}`,
        });
      }
    } else {
      publishOnline(curPts, nowPct);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-3 py-2">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={myScore}
          oppScore={oppScore}
          myProgressLabel={`${myPct}%`}
          oppProgressLabel={`${oppPct}%`}
          waitingMessage={
            lost && !oppDone
              ? `Out of guesses (${myScore} pts). Waiting for ${peerName || 'opponent'}...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300">Hint: {target.hint}</span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              setGuessed([]);
              setIdx((i) => i + 1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Next Word
          </button>
        )}
      </div>

      {/* SVG Figure */}
      <div className="p-4 rounded-2xl bg-[#0B141A] border border-emerald-500/25 flex flex-col items-center">
        <svg viewBox="0 0 120 110" className="w-32 h-28 stroke-emerald-300" fill="none" strokeWidth="3">
          <line x1="15" y1="100" x2="75" y2="100" />
          <line x1="35" y1="100" x2="35" y2="12" />
          <line x1="35" y1="12" x2="82" y2="12" />
          <line x1="82" y1="12" x2="82" y2="24" />
          {misses >= 1 && <circle cx="82" cy="33" r="9" className="stroke-amber-300" />}
          {misses >= 2 && <line x1="82" y1="42" x2="82" y2="68" className="stroke-amber-300" />}
          {misses >= 3 && <line x1="82" y1="50" x2="68" y2="60" className="stroke-amber-300" />}
          {misses >= 4 && <line x1="82" y1="50" x2="96" y2="60" className="stroke-amber-300" />}
          {misses >= 5 && <line x1="82" y1="68" x2="70" y2="85" className="stroke-rose-400" />}
          {misses >= 6 && <line x1="82" y1="68" x2="94" y2="85" className="stroke-rose-400" />}
        </svg>

        <div className="flex flex-wrap justify-center gap-1.5 mt-2">
          {target.word.split('').map((ch, i) => (
            <span
              key={i}
              className="w-7 h-9 rounded-lg bg-[#182229] border border-[#2A3942] flex items-center justify-center text-base font-black text-white"
            >
              {guessed.includes(ch) || lost ? ch : ''}
            </span>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 mt-2">Misses: {misses} / 6</p>
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {ALPHABET.map((ch) => {
          const used = guessed.includes(ch);
          const ok = used && target.word.includes(ch);
          return (
            <button
              key={ch}
              type="button"
              disabled={used || solved || lost}
              onClick={() => guess(ch)}
              className={`py-2 rounded-lg text-xs font-bold border ${
                ok
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                  : used
                    ? 'bg-rose-500/15 border-rose-500/30 text-rose-300 opacity-50'
                    : 'bg-[#182229] hover:bg-[#202C33] border-[#2A3942] text-white'
              }`}
            >
              {ch}
            </button>
          );
        })}
      </div>
    </div>
  );
};
