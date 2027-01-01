import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';

type Cell = 'X' | 'O' | '';

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkWinner(board: Cell[]): { winner: Cell | 'draw' | null; line: number[] } {
  for (const [a, b, c] of LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a, b, c] };
    }
  }
  if (board.every((c) => c !== '')) return { winner: 'draw', line: [] };
  return { winner: null, line: [] };
}

function minimax(board: Cell[], isMax: boolean, depth: number): number {
  const { winner } = checkWinner(board);
  if (winner === 'O') return 10 - depth;
  if (winner === 'X') return depth - 10;
  if (winner === 'draw') return 0;

  let best = isMax ? -100 : 100;
  for (let i = 0; i < 9; i++) {
    if (!board[i]) {
      board[i] = isMax ? 'O' : 'X';
      const val = minimax(board, !isMax, depth + 1);
      board[i] = '';
      best = isMax ? Math.max(best, val) : Math.min(best, val);
    }
  }
  return best;
}

function pickBotMove(board: Cell[], difficulty: 'easy' | 'medium' | 'hard'): number {
  const empty = board.map((c, idx) => (c === '' ? idx : -1)).filter((i) => i >= 0);
  if (empty.length === 0) return -1;
  if (difficulty === 'easy' || (difficulty === 'medium' && Math.random() < 0.35)) {
    return empty[Math.floor(Math.random() * empty.length)];
  }
  let bestScore = -999;
  let bestMove = empty[0];
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'O';
    const score = minimax(copy, false, 0);
    if (score > bestScore) {
      bestScore = score;
      bestMove = idx;
    }
  }
  return bestMove;
}

export const TicTacToeGame: React.FC<GameComponentProps> = ({
  mode,
  difficulty,
  roomState,
  currentUid,
  isOnlineHost,
  peerName,
  onSyncState,
  onFinish,
}) => {
  const [board, setBoard] = useState<Cell[]>(Array(9).fill(''));
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const finishedReportedRef = useRef(false);

  const myMark: 'X' | 'O' = mode === 'online' ? (isOnlineHost ? 'X' : 'O') : 'X';

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState) return;
    const remoteBoard = roomState.boardState.cells as Cell[] | undefined;
    const remoteTurn = roomState.boardState.turn as 'X' | 'O' | undefined;
    if (Array.isArray(remoteBoard) && remoteBoard.length === 9) {
      setBoard(remoteBoard);
    }
    if (remoteTurn === 'X' || remoteTurn === 'O') {
      setTurn(remoteTurn);
    }
  }, [mode, roomState?.boardState]);

  const result = useMemo(() => checkWinner(board), [board]);

  useEffect(() => {
    if (!result.winner || finishedReportedRef.current) return;
    finishedReportedRef.current = true;
    const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
    if (result.winner === 'draw') {
      playGameSfx('score');
      onFinish({
        outcome: 'draw',
        score: 25,
        winnerUid: 'draw',
        scores: { [currentUid]: 25, ...(otherUid ? { [otherUid]: 25 } : {}) },
        summary: 'Draw game',
      });
    } else if (result.winner === myMark) {
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: 50,
        winnerUid: currentUid,
        scores: { [currentUid]: 50, ...(otherUid ? { [otherUid]: 10 } : {}) },
        summary: `${myMark} won!`,
      });
    } else if (mode === 'pass_and_play') {
      playGameSfx('win');
      onFinish({ outcome: 'win', score: 40, summary: `Player ${result.winner} won!` });
    } else {
      playGameSfx('lose');
      onFinish({
        outcome: 'loss',
        score: 10,
        winnerUid: otherUid || 'opponent',
        scores: { [currentUid]: 10, ...(otherUid ? { [otherUid]: 50 } : {}) },
        summary: `${result.winner} won`,
      });
    }
  }, [result.winner, myMark, mode, currentUid, roomState?.players, onFinish]);

  // Bot move
  useEffect(() => {
    if (mode !== 'bot' || result.winner || turn !== 'O') return;
    const timer = window.setTimeout(() => {
      const idx = pickBotMove(board, difficulty);
      if (idx >= 0) {
        const next = [...board];
        next[idx] = 'O';
        playGameSfx('move');
        setBoard(next);
        setTurn('X');
      }
    }, 380);
    return () => window.clearTimeout(timer);
  }, [mode, turn, board, difficulty, result.winner]);

  const handleCellClick = (idx: number) => {
    if (result.winner || board[idx]) return;
    if (mode === 'bot' && turn !== 'X') return;
    if (mode === 'online') {
      if (turn !== myMark) return;
    }

    const next = [...board];
    next[idx] = turn;
    const nextTurn = turn === 'X' ? 'O' : 'X';
    playGameSfx('move');
    setBoard(next);
    setTurn(nextTurn);

    if (mode === 'online' && onSyncState) {
      const playerIds = Object.keys(roomState?.players || {});
      const otherUid = playerIds.find((p) => p !== currentUid);
      void onSyncState({ cells: next, turn: nextTurn }, otherUid);
    }
  };

  const reset = () => {
    finishedReportedRef.current = false;
    const empty = Array(9).fill('') as Cell[];
    setBoard(empty);
    setTurn('X');
    playGameSfx('click');
    if (mode === 'online' && onSyncState) {
      void onSyncState({ cells: empty, turn: 'X' }, roomState?.hostUid);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center w-full max-w-sm mx-auto py-3 space-y-4">
      <div className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300">
          {result.winner
            ? result.winner === 'draw'
              ? 'Draw!'
              : `${result.winner} Wins!`
            : mode === 'online'
              ? turn === myMark
                ? `Your Turn (${myMark})`
                : `${peerName || 'Opponent'}'s Turn (${turn})`
              : mode === 'bot'
                ? turn === 'X'
                  ? 'Your Turn (X)'
                  : 'Bot Thinking (O)...'
                : `Player ${turn}'s Turn`}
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

      <div className="grid grid-cols-3 gap-2.5 w-full aspect-square p-3 rounded-2xl bg-[#0B141A] border border-emerald-500/25 shadow-inner">
        {board.map((cell, idx) => {
          const isWinCell = result.line.includes(idx);
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleCellClick(idx)}
              className={`rounded-2xl flex items-center justify-center text-4xl font-black transition-all active:scale-95 ${
                isWinCell
                  ? 'bg-emerald-500/30 border-2 border-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.4)]'
                  : 'bg-[#182229] hover:bg-[#202C33] border border-[#2A3942]'
              }`}
            >
              <span className={cell === 'X' ? 'text-emerald-400' : 'text-amber-400'}>
                {cell}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
