import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flag, RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { createSeededRng } from '../../utils/seededRandom';
import { playGameSfx } from '../../utils/gameAudio';
import { OnlineVersusHud } from './OnlineVersusHud';

interface MCell {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adj: number;
}

const SIZE = 9;

function makeEmpty(): MCell[][] {
  return Array.from({ length: SIZE }, () =>
    Array.from({ length: SIZE }, () => ({ mine: false, revealed: false, flagged: false, adj: 0 }))
  );
}

function populateMines(
  grid: MCell[][],
  safeR: number,
  safeC: number,
  count: number,
  seed?: number
): MCell[][] {
  const rng = createSeededRng(seed);
  const next = grid.map((row) => row.map((c) => ({ ...c })));
  let placed = 0;
  while (placed < count) {
    const r = Math.floor(rng() * SIZE);
    const c = Math.floor(rng() * SIZE);
    if ((Math.abs(r - safeR) <= 1 && Math.abs(c - safeC) <= 1) || next[r][c].mine) continue;
    next[r][c].mine = true;
    placed++;
  }
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (next[r][c].mine) continue;
      let adj = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && next[nr][nc].mine) adj++;
        }
      }
      next[r][c].adj = adj;
    }
  }
  return next;
}

function floodReveal(grid: MCell[][], sr: number, sc: number): MCell[][] {
  const next = grid.map((row) => row.map((c) => ({ ...c })));
  const queue: Array<[number, number]> = [[sr, sc]];
  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) continue;
    if (next[r][c].revealed || next[r][c].flagged) continue;
    next[r][c].revealed = true;
    if (next[r][c].adj === 0 && !next[r][c].mine) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr || dc) queue.push([r + dr, c + dc]);
        }
      }
    }
  }
  return next;
}

export const MinesweeperGame: React.FC<GameComponentProps> = ({
  difficulty,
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
  const minesCount = difficulty === 'easy' ? 8 : difficulty === 'hard' ? 16 : 11;
  const roomSeed = seed ?? roomState?.seed;

  const initOnlineGrid = () => {
    const base = populateMines(makeEmpty(), 4, 4, minesCount, roomSeed);
    return floodReveal(base, 4, 4);
  };

  const [grid, setGrid] = useState<MCell[][]>(() =>
    mode === 'online' ? initOnlineGrid() : makeEmpty()
  );
  const [initialized, setInitialized] = useState(() => mode === 'online');
  const [flagMode, setFlagMode] = useState(false);
  const [gameOver, setGameOver] = useState<'won' | 'lost' | null>(null);
  const [myScore, setMyScore] = useState(0);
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

  const totalSafe = SIZE * SIZE - minesCount;
  const revealedSafe = useMemo(
    () => grid.flat().filter((c) => !c.mine && c.revealed).length,
    [grid]
  );
  const myPct = Math.round((revealedSafe / Math.max(1, totalSafe)) * 100);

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
        summary: `${peerName || 'Opponent'} swept all mines first!`,
      });
    } else if (oppDone.busted && gameOver === 'lost') {
      doneRef.current = true;
      const won = myScore > oppDone.score;
      const draw = myScore === oppDone.score;
      onFinish({
        outcome: draw ? 'draw' : won ? 'win' : 'loss',
        score: myScore,
        winnerUid: draw ? 'draw' : won ? currentUid : oppUid || 'opponent',
        scores: { [currentUid]: myScore, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
        summary: `Both hit mines! Safe tiles cleared: ${myScore} vs ${oppDone.score}`,
      });
    }
  }, [mode, oppDone, gameOver, myScore, oppUid, currentUid, peerName, onFinish]);

  const flagsUsed = useMemo(() => grid.flat().filter((c) => c.flagged).length, [grid]);

  const handleTap = (r: number, c: number) => {
    if (gameOver || doneRef.current) return;
    if (flagMode) {
      if (grid[r][c].revealed) return;
      playGameSfx('click');
      setGrid((prev) =>
        prev.map((row, ri) =>
          row.map((cell, ci) => (ri === r && ci === c ? { ...cell, flagged: !cell.flagged } : cell))
        )
      );
      return;
    }

    let working = grid;
    if (!initialized) {
      working = populateMines(grid, r, c, minesCount);
      setInitialized(true);
    }

    if (working[r][c].flagged || working[r][c].revealed) return;

    if (working[r][c].mine) {
      const revealedAll = working.map((row) =>
        row.map((cell) => (cell.mine ? { ...cell, revealed: true } : cell))
      );
      setGrid(revealedAll);
      setGameOver('lost');
      playGameSfx('lose');
      const finalPts = revealedSafe * 5;
      setMyScore(finalPts);
      if (mode === 'online') {
        publishOnline(finalPts, myPct, { busted: true });
        if (oppDone?.busted) {
          doneRef.current = true;
          const won = finalPts > oppDone.score;
          const draw = finalPts === oppDone.score;
          onFinish({
            outcome: draw ? 'draw' : won ? 'win' : 'loss',
            score: finalPts,
            winnerUid: draw ? 'draw' : won ? currentUid : oppUid || 'opponent',
            scores: { [currentUid]: finalPts, ...(oppUid ? { [oppUid]: oppDone.score } : {}) },
            summary: `Both detonated! Score ${finalPts} vs ${oppDone.score}`,
          });
        }
      } else if (!doneRef.current) {
        doneRef.current = true;
        onFinish({ outcome: 'loss', score: 25, summary: 'Detonated a mine!' });
      }
      return;
    }

    const next = floodReveal(working, r, c);
    playGameSfx('move');
    setGrid(next);

    const safeNow = next.flat().filter((cell) => !cell.mine && cell.revealed).length;
    const safeRemaining = next.flat().filter((cell) => !cell.mine && !cell.revealed).length;
    const nextScore = safeNow * 5;
    const nextPct = Math.round((safeNow / Math.max(1, totalSafe)) * 100);
    setMyScore(nextScore);

    if (safeRemaining === 0 && !doneRef.current) {
      doneRef.current = true;
      setGameOver('won');
      const winScore = minesCount * 15 + safeNow * 5;
      setMyScore(winScore);
      publishOnline(winScore, 100, { won: true });
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: winScore,
        winnerUid: mode === 'online' ? currentUid : undefined,
        scores: mode === 'online' ? { [currentUid]: winScore, ...(oppUid ? { [oppUid]: oppScore } : {}) } : undefined,
        summary: `Cleared all ${minesCount} mines cleanly!`,
      });
    } else {
      publishOnline(nextScore, nextPct);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-2.5 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={myScore}
          oppScore={oppScore}
          myProgressLabel={`${myPct}%`}
          oppProgressLabel={`${oppPct}%`}
          waitingMessage={
            gameOver === 'lost' && !oppDone
              ? `You hit a mine (${myScore} pts). Waiting for ${peerName || 'opponent'}...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300">
          💣 {minesCount - flagsUsed} mines left
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFlagMode((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border ${
              flagMode
                ? 'bg-amber-500/25 text-amber-300 border-amber-400'
                : 'bg-[#202C33] text-slate-300 border-white/10'
            }`}
          >
            <Flag className="w-3.5 h-3.5" /> {flagMode ? 'Flag Mode' : 'Dig Mode'}
          </button>
          {mode !== 'online' && (
            <button
              type="button"
              onClick={() => {
                doneRef.current = false;
                setGrid(makeEmpty());
                setInitialized(false);
                setGameOver(null);
                setMyScore(0);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-9 gap-1 p-2 rounded-2xl bg-[#0B141A] border border-emerald-500/25">
        {grid.map((row, r) =>
          row.map((cell, c) => (
            <button
              key={`${r}-${c}`}
              type="button"
              onClick={() => handleTap(r, c)}
              className={`aspect-square rounded-md flex items-center justify-center text-xs sm:text-sm font-black transition-colors ${
                cell.revealed
                  ? cell.mine
                    ? 'bg-rose-600 text-white'
                    : 'bg-[#101B22] text-slate-200'
                  : 'bg-[#202C33] hover:bg-[#2A3942] border border-white/10'
              }`}
            >
              {cell.revealed
                ? cell.mine
                  ? '💣'
                  : cell.adj > 0
                    ? cell.adj
                    : ''
                : cell.flagged
                  ? '🚩'
                  : ''}
            </button>
          ))
        )}
      </div>
    </div>
  );
};
