import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw, Undo2 } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { createSeededRng } from '../../utils/seededRandom';
import { playGameSfx } from '../../utils/gameAudio';
import { RollingNumber } from '../../motion/motionPrimitives';
import { OnlineVersusHud } from './OnlineVersusHud';

type Grid = number[][];

function emptyGrid(): Grid {
  return Array.from({ length: 4 }, () => [0, 0, 0, 0]);
}

function addRandomTile(grid: Grid, rng: () => number): Grid {
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (grid[r][c] === 0) empty.push([r, c]);
    }
  }
  if (!empty.length) return grid;
  const [rr, cc] = empty[Math.floor(rng() * empty.length)];
  const next = grid.map((r) => [...r]);
  next[rr][cc] = rng() < 0.9 ? 2 : 4;
  return next;
}

function slideLine(line: number[]): { row: number[]; gained: number; moved: boolean } {
  const nonZero = line.filter((n) => n !== 0);
  const res: number[] = [];
  let gained = 0;
  for (let i = 0; i < nonZero.length; i++) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const merged = nonZero[i] * 2;
      res.push(merged);
      gained += merged;
      i++;
    } else {
      res.push(nonZero[i]);
    }
  }
  while (res.length < 4) res.push(0);
  const moved = res.some((v, idx) => v !== line[idx]);
  return { row: res, gained, moved };
}

function rotateCW(g: Grid): Grid {
  const n = emptyGrid();
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) n[c][3 - r] = g[r][c];
  return n;
}

function hasMoves(g: Grid): boolean {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (g[r][c] === 0) return true;
      if (r < 3 && g[r][c] === g[r + 1][c]) return true;
      if (c < 3 && g[r][c] === g[r][c + 1]) return true;
    }
  }
  return false;
}

const TILE_COLORS: Record<number, string> = {
  0: 'bg-[#152028] text-transparent',
  2: 'bg-[#202C33] text-slate-100',
  4: 'bg-[#2A3942] text-emerald-200',
  8: 'bg-emerald-700 text-white',
  16: 'bg-emerald-600 text-white',
  32: 'bg-teal-600 text-white',
  64: 'bg-sky-600 text-white',
  128: 'bg-amber-600 text-white',
  256: 'bg-amber-500 text-slate-900',
  512: 'bg-orange-500 text-white',
  1024: 'bg-rose-500 text-white',
  2048: 'bg-yellow-400 text-slate-950 shadow-[0_0_20px_rgba(250,204,21,0.65)]',
};

export const Game2048: React.FC<GameComponentProps> = ({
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
  const rngRef = useRef<() => number>(createSeededRng(seed ?? roomState?.seed));
  const [grid, setGrid] = useState<Grid>(() =>
    addRandomTile(addRandomTile(emptyGrid(), rngRef.current), rngRef.current)
  );
  const [prevState, setPrevState] = useState<{ grid: Grid; score: number } | null>(null);
  const [score, setScore] = useState(0);
  const [localEnded, setLocalEnded] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const doneRef = useRef(false);
  const lastSyncRef = useRef(0);

  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const oppScore = Number(
    (roomState?.boardState?.scores as Record<string, number> | undefined)?.[oppUid] || 0
  );
  const oppDone = (
    roomState?.boardState?.finishedBy as
      | Record<string, { score: number; won?: boolean; ended?: boolean }>
      | undefined
  )?.[oppUid];

  const publishOnline = useCallback(
    (scoreVal: number, maxTile: number, extra?: { won?: boolean; ended?: boolean }) => {
      if (mode !== 'online') return;
      const now = Date.now();
      if (!extra && now - lastSyncRef.current < 850) return;
      lastSyncRef.current = now;
      const patch: Record<string, unknown> = {
        scores: { [currentUid]: scoreVal },
        progress: { [currentUid]: maxTile },
        ...(extra ? { finishedBy: { [currentUid]: { score: scoreVal, ...extra } } } : {}),
      };
      if (onPatchState) void onPatchState(patch, undefined, scoreVal);
      else if (onSyncState) void onSyncState(patch);
    },
    [mode, currentUid, onPatchState, onSyncState]
  );

  // Settle online duel once opponent finishes or wins 2048
  useEffect(() => {
    if (mode !== 'online' || doneRef.current || !oppDone) return;
    if (oppDone.won) {
      doneRef.current = true;
      playGameSfx('lose');
      onFinish({
        outcome: 'loss',
        score,
        winnerUid: oppUid || 'opponent',
        scores: { [currentUid]: score, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
        summary: `${peerName || 'Opponent'} reached 2048 first!`,
      });
    } else if (oppDone.ended && localEnded) {
      doneRef.current = true;
      const won = score > oppDone.score;
      const draw = score === oppDone.score;
      playGameSfx(won ? 'win' : draw ? 'score' : 'lose');
      onFinish({
        outcome: draw ? 'draw' : won ? 'win' : 'loss',
        score,
        winnerUid: draw ? 'draw' : won ? currentUid : oppUid || 'opponent',
        scores: { [currentUid]: score, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
        summary: `Both finished! ${score} vs ${oppDone.score}`,
      });
    }
  }, [mode, oppDone, localEnded, score, oppUid, currentUid, peerName, onFinish]);

  const move = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (doneRef.current || localEnded) return;
      const rotations = dir === 'left' ? 0 : dir === 'down' ? 1 : dir === 'right' ? 2 : 3;
      let work = grid.map((r) => [...r]);
      for (let i = 0; i < rotations; i++) work = rotateCW(work);

      let totalGained = 0;
      let anyMoved = false;
      const slid = work.map((row) => {
        const res = slideLine(row);
        if (res.moved) anyMoved = true;
        totalGained += res.gained;
        return res.row;
      });
      if (!anyMoved) return;

      let restored = slid;
      for (let i = 0; i < (4 - rotations) % 4; i++) restored = rotateCW(restored);

      const finalGrid = addRandomTile(restored, rngRef.current);
      setPrevState({ grid, score });
      setGrid(finalGrid);
      const nextScore = score + totalGained;
      setScore(nextScore);
      const maxTile = Math.max(...finalGrid.flat());
      playGameSfx(totalGained > 0 ? 'score' : 'move');

      const reached2048 = maxTile >= 2048;
      if (reached2048 && !doneRef.current) {
        doneRef.current = true;
        setLocalEnded(true);
        publishOnline(nextScore, maxTile, { won: true, ended: true });
        playGameSfx('win');
        onFinish({
          outcome: 'win',
          score: nextScore,
          winnerUid: mode === 'online' ? currentUid : undefined,
          scores: mode === 'online' ? { [currentUid]: nextScore, ...(oppUid ? { [oppUid]: oppScore } : {}) } : undefined,
          summary: `Reached 2048 tile (${nextScore} pts)!`,
        });
      } else if (!hasMoves(finalGrid)) {
        setLocalEnded(true);
        if (mode === 'online') {
          publishOnline(nextScore, maxTile, { ended: true });
          if (oppDone?.ended && !doneRef.current) {
            doneRef.current = true;
            const won = nextScore > oppDone.score;
            const draw = nextScore === oppDone.score;
            playGameSfx(won ? 'win' : draw ? 'score' : 'lose');
            onFinish({
              outcome: draw ? 'draw' : won ? 'win' : 'loss',
              score: nextScore,
              winnerUid: draw ? 'draw' : won ? currentUid : oppUid || 'opponent',
              scores: { [currentUid]: nextScore, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
              summary: `No moves left — ${nextScore} vs ${oppDone.score}`,
            });
          }
        } else if (!doneRef.current) {
          doneRef.current = true;
          playGameSfx('lose');
          onFinish({
            outcome: nextScore >= 500 ? 'win' : 'loss',
            score: nextScore,
            summary: `No moves left — Final score ${nextScore}`,
          });
        }
      } else {
        publishOnline(nextScore, maxTile);
      }
    },
    [grid, score, localEnded, mode, currentUid, oppUid, oppScore, oppDone, publishOnline, onFinish]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); move('left'); }
      if (e.key === 'ArrowRight') { e.preventDefault(); move('right'); }
      if (e.key === 'ArrowUp') { e.preventDefault(); move('up'); }
      if (e.key === 'ArrowDown') { e.preventDefault(); move('down'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move]);

  const oppMaxTile = Number(
    (roomState?.boardState?.progress as Record<string, number> | undefined)?.[oppUid] || 0
  );

  return (
    <div className="w-full max-w-sm mx-auto space-y-3 py-2">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={score}
          oppScore={oppScore}
          myProgressLabel={`Max ${Math.max(...grid.flat())}`}
          oppProgressLabel={`Max ${oppMaxTile || 4}`}
          waitingMessage={
            localEnded && !doneRef.current
              ? `Board full (${score} pts)! Waiting for ${peerName || 'opponent'}...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          Score: <RollingNumber value={score} />
        </span>
        {mode !== 'online' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!prevState}
              onClick={() => {
                if (!prevState) return;
                setGrid(prevState.grid);
                setScore(prevState.score);
                setPrevState(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200 disabled:opacity-40"
            >
              <Undo2 className="w-3.5 h-3.5" /> Undo
            </button>
            <button
              type="button"
              onClick={() => {
                doneRef.current = false;
                setLocalEnded(false);
                rngRef.current = createSeededRng();
                setGrid(addRandomTile(addRandomTile(emptyGrid(), rngRef.current), rngRef.current));
                setScore(0);
                setPrevState(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
            >
              <RotateCcw className="w-3.5 h-3.5" /> New
            </button>
          </div>
        )}
      </div>

      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touchStartRef.current.x;
          const dy = t.clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
          else move(dy > 0 ? 'down' : 'up');
        }}
        className="w-full aspect-square grid grid-cols-4 grid-rows-4 gap-2 p-2.5 rounded-2xl bg-[#0B141A] border border-emerald-500/25 select-none touch-none"
      >
        {grid.flat().map((val, idx) => (
          <div
            key={idx}
            className={`rounded-xl flex items-center justify-center text-xl font-black transition-colors ${
              TILE_COLORS[val] || 'bg-purple-600 text-white'
            }`}
          >
            {val > 0 ? val : ''}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2">
        <button type="button" onClick={() => move('left')} className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex items-center justify-center"><ArrowLeft className="w-4 h-4" /></button>
        <button type="button" onClick={() => move('up')} className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex items-center justify-center"><ArrowUp className="w-4 h-4" /></button>
        <button type="button" onClick={() => move('down')} className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex items-center justify-center"><ArrowDown className="w-4 h-4" /></button>
        <button type="button" onClick={() => move('right')} className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex items-center justify-center"><ArrowRight className="w-4 h-4" /></button>
      </div>
    </div>
  );
};
