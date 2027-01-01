import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';

const ROWS = 6;
const COLS = 7;
type Disc = 0 | 1 | 2; // 1 = Emerald/Red, 2 = Gold/Yellow

function emptyGrid(): Disc[][] {
  return Array.from({ length: ROWS }, () => Array<Disc>(COLS).fill(0));
}

function dropRow(grid: Disc[][], col: number): number {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (grid[r][col] === 0) return r;
  }
  return -1;
}

function detectWinner(grid: Disc[][]): { winner: Disc | 'draw' | null; cells: string[] } {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const player = grid[r][c];
      if (!player) continue;
      for (const [dr, dc] of dirs) {
        const coords: string[] = [`${r},${c}`];
        let ok = true;
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS || grid[nr][nc] !== player) {
            ok = false;
            break;
          }
          coords.push(`${nr},${nc}`);
        }
        if (ok) return { winner: player, cells: coords };
      }
    }
  }
  if (grid[0].every((v) => v !== 0)) return { winner: 'draw', cells: [] };
  return { winner: null, cells: [] };
}

function chooseBotCol(grid: Disc[][], difficulty: 'easy' | 'medium' | 'hard'): number {
  const validCols = Array.from({ length: COLS }, (_, c) => c).filter((c) => dropRow(grid, c) >= 0);
  if (!validCols.length) return -1;

  if (difficulty !== 'easy') {
    // 1) Immediate win
    for (const c of validCols) {
      const r = dropRow(grid, c);
      const copy = grid.map((row) => [...row]);
      copy[r][c] = 2;
      if (detectWinner(copy).winner === 2) return c;
    }
    // 2) Block opponent immediate win
    for (const c of validCols) {
      const r = dropRow(grid, c);
      const copy = grid.map((row) => [...row]);
      copy[r][c] = 1;
      if (detectWinner(copy).winner === 1) return c;
    }
  }
  // 3) Center column preference for hard
  if (difficulty === 'hard') {
    const pref = [3, 2, 4, 1, 5, 0, 6];
    for (const c of pref) {
      if (validCols.includes(c)) return c;
    }
  }
  return validCols[Math.floor(Math.random() * validCols.length)];
}

export const ConnectFourGame: React.FC<GameComponentProps> = ({
  mode,
  difficulty,
  roomState,
  currentUid,
  isOnlineHost,
  peerName,
  onSyncState,
  onFinish,
}) => {
  const [grid, setGrid] = useState<Disc[][]>(emptyGrid);
  const [turn, setTurn] = useState<1 | 2>(1);
  const doneRef = useRef(false);

  const myDisc: 1 | 2 = mode === 'online' ? (isOnlineHost ? 1 : 2) : 1;

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState) return;
    const rg = roomState.boardState.grid as Disc[][] | undefined;
    const rt = roomState.boardState.turn as 1 | 2 | undefined;
    if (Array.isArray(rg) && rg.length === ROWS) setGrid(rg);
    if (rt === 1 || rt === 2) setTurn(rt);
  }, [mode, roomState?.boardState]);

  const result = detectWinner(grid);

  useEffect(() => {
    if (!result.winner || doneRef.current) return;
    doneRef.current = true;
    const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
    if (result.winner === 'draw') {
      playGameSfx('score');
      onFinish({
        outcome: 'draw',
        score: 25,
        winnerUid: 'draw',
        scores: { [currentUid]: 25, ...(otherUid ? { [otherUid]: 25 } : {}) },
        summary: 'Board filled — Draw!',
      });
    } else if (result.winner === myDisc || mode === 'pass_and_play') {
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: 50,
        winnerUid: currentUid,
        scores: { [currentUid]: 50, ...(otherUid ? { [otherUid]: 15 } : {}) },
        summary: `Player ${result.winner} connected 4!`,
      });
    } else {
      playGameSfx('lose');
      onFinish({
        outcome: 'loss',
        score: 15,
        winnerUid: otherUid || 'opponent',
        scores: { [currentUid]: 15, ...(otherUid ? { [otherUid]: 50 } : {}) },
        summary: mode === 'online' ? `${peerName || 'Opponent'} connected 4!` : 'Bot connected 4!',
      });
    }
  }, [result.winner, myDisc, mode, currentUid, peerName, roomState?.players, onFinish]);

  useEffect(() => {
    if (mode !== 'bot' || result.winner || turn !== 2) return;
    const t = window.setTimeout(() => {
      const c = chooseBotCol(grid, difficulty);
      if (c >= 0) {
        const r = dropRow(grid, c);
        if (r >= 0) {
          const next = grid.map((row) => [...row]);
          next[r][c] = 2;
          playGameSfx('move');
          setGrid(next);
          setTurn(1);
        }
      }
    }, 450);
    return () => window.clearTimeout(t);
  }, [mode, turn, grid, difficulty, result.winner]);

  const handleCol = (col: number) => {
    if (result.winner) return;
    if (mode === 'bot' && turn !== 1) return;
    if (mode === 'online' && turn !== myDisc) return;

    const r = dropRow(grid, col);
    if (r < 0) {
      playGameSfx('error');
      return;
    }
    const next = grid.map((row) => [...row]);
    next[r][col] = turn;
    const nextTurn: 1 | 2 = turn === 1 ? 2 : 1;
    playGameSfx('move');
    setGrid(next);
    setTurn(nextTurn);

    if (mode === 'online' && onSyncState) {
      const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
      void onSyncState({ grid: next, turn: nextTurn }, otherUid);
    }
  };

  const reset = () => {
    doneRef.current = false;
    const fresh = emptyGrid();
    setGrid(fresh);
    setTurn(1);
    playGameSfx('click');
    if (mode === 'online' && onSyncState) {
      void onSyncState({ grid: fresh, turn: 1 }, roomState?.hostUid);
    }
  };

  return (
    <div className="flex flex-col items-center w-full max-w-md mx-auto py-2 space-y-3">
      <div className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300">
          {result.winner
            ? result.winner === 'draw'
              ? 'Draw Game'
              : `Player ${result.winner} Wins!`
            : mode === 'online'
              ? turn === myDisc
                ? 'Your Turn'
                : `${peerName || 'Opponent'}'s Turn`
              : mode === 'bot'
                ? turn === 1
                  ? 'Your Turn (Emerald)'
                  : 'Bot Turn (Gold)...'
                : `Player ${turn} Turn`}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-slate-200 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      <div className="w-full p-2.5 rounded-2xl bg-[#0F2A45] border-2 border-[#1E4B78] shadow-xl">
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {grid.map((row, rIdx) =>
            row.map((val, cIdx) => {
              const highlight = result.cells.includes(`${rIdx},${cIdx}`);
              return (
                <button
                  key={`${rIdx}-${cIdx}`}
                  type="button"
                  onClick={() => handleCol(cIdx)}
                  className={`aspect-square rounded-full flex items-center justify-center transition-transform active:scale-95 border ${
                    highlight
                      ? 'border-white ring-2 ring-white'
                      : 'border-black/40'
                  } ${
                    val === 1
                      ? 'bg-gradient-to-br from-emerald-400 to-emerald-600 shadow-inner'
                      : val === 2
                        ? 'bg-gradient-to-br from-amber-300 to-amber-500 shadow-inner'
                        : 'bg-[#091522]'
                  }`}
                />
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
