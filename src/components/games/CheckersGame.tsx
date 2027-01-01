import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';

// Pieces: '' | 'r' | 'R' (Red, bottom->top) | 'b' | 'B' (Black, top->bottom)
type CPiece = '' | 'r' | 'R' | 'b' | 'B';

interface CMove {
  fr: number;
  fc: number;
  tr: number;
  tc: number;
  capture?: [number, number];
}

function initialBoard(): CPiece[][] {
  const b: CPiece[][] = Array.from({ length: 8 }, () => Array<CPiece>(8).fill(''));
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 1) {
        if (r < 3) b[r][c] = 'b';
        else if (r > 4) b[r][c] = 'r';
      }
    }
  }
  return b;
}

function sideOf(p: CPiece): 'r' | 'b' | null {
  if (p === 'r' || p === 'R') return 'r';
  if (p === 'b' || p === 'B') return 'b';
  return null;
}

function legalMovesForSide(board: CPiece[][], side: 'r' | 'b'): CMove[] {
  const captures: CMove[] = [];
  const simples: CMove[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (sideOf(p) !== side) continue;
      const isKing = p === 'R' || p === 'B';
      const dirs: number[] = isKing ? [-1, 1] : side === 'r' ? [-1] : [1];
      for (const dr of dirs) {
        for (const dc of [-1, 1]) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
          if (!board[nr][nc]) {
            simples.push({ fr: r, fc: c, tr: nr, tc: nc });
          } else if (sideOf(board[nr][nc]) && sideOf(board[nr][nc]) !== side) {
            const jr = r + dr * 2;
            const jc = c + dc * 2;
            if (jr >= 0 && jr < 8 && jc >= 0 && jc < 8 && !board[jr][jc]) {
              captures.push({ fr: r, fc: c, tr: jr, tc: jc, capture: [nr, nc] });
            }
          }
        }
      }
    }
  }
  return captures.length > 0 ? captures : simples;
}

function applyMove(board: CPiece[][], mv: CMove): CPiece[][] {
  const next = board.map((row) => [...row]);
  let piece = next[mv.fr][mv.fc];
  next[mv.fr][mv.fc] = '';
  if (mv.capture) {
    next[mv.capture[0]][mv.capture[1]] = '';
  }
  if (piece === 'r' && mv.tr === 0) piece = 'R';
  if (piece === 'b' && mv.tr === 7) piece = 'B';
  next[mv.tr][mv.tc] = piece;
  return next;
}

export const CheckersGame: React.FC<GameComponentProps> = ({
  mode,
  difficulty,
  roomState,
  currentUid,
  isOnlineHost,
  peerName,
  onSyncState,
  onFinish,
}) => {
  const [board, setBoard] = useState<CPiece[][]>(initialBoard);
  const [turn, setTurn] = useState<'r' | 'b'>('r');
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const doneRef = useRef(false);

  const mySide: 'r' | 'b' = mode === 'online' ? (isOnlineHost ? 'r' : 'b') : 'r';

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState) return;
    const rb = roomState.boardState.board as CPiece[][] | undefined;
    const rt = roomState.boardState.turn as 'r' | 'b' | undefined;
    if (Array.isArray(rb) && rb.length === 8) setBoard(rb);
    if (rt === 'r' || rt === 'b') setTurn(rt);
  }, [mode, roomState?.boardState]);

  const legalMoves = useMemo(() => legalMovesForSide(board, turn), [board, turn]);

  const winner = useMemo(() => {
    const rCount = board.flat().filter((p) => sideOf(p) === 'r').length;
    const bCount = board.flat().filter((p) => sideOf(p) === 'b').length;
    if (rCount === 0) return 'b';
    if (bCount === 0) return 'r';
    if (legalMoves.length === 0) return turn === 'r' ? 'b' : 'r';
    return null;
  }, [board, legalMoves.length, turn]);

  useEffect(() => {
    if (!winner || doneRef.current) return;
    doneRef.current = true;
    const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
    if (winner === mySide || mode === 'pass_and_play') {
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: 100,
        winnerUid: currentUid,
        scores: { [currentUid]: 100, ...(otherUid ? { [otherUid]: 30 } : {}) },
        summary: `${winner === 'r' ? 'Red' : 'Black'} wins Checkers!`,
      });
    } else {
      playGameSfx('lose');
      onFinish({
        outcome: 'loss',
        score: 30,
        winnerUid: otherUid || 'opponent',
        scores: { [currentUid]: 30, ...(otherUid ? { [otherUid]: 100 } : {}) },
        summary: mode === 'online' ? `${peerName || 'Opponent'} won Checkers` : 'Bot won Checkers',
      });
    }
  }, [winner, mySide, mode, currentUid, peerName, roomState?.players, onFinish]);

  useEffect(() => {
    if (mode !== 'bot' || winner || turn !== 'b' || legalMoves.length === 0) return;
    const t = window.setTimeout(() => {
      const caps = legalMoves.filter((m) => Boolean(m.capture));
      const pool = caps.length > 0 ? caps : legalMoves;
      let chosen = pool[Math.floor(Math.random() * pool.length)];
      if (difficulty === 'hard' && caps.length === 0) {
        const forward = pool.filter((m) => m.tr >= 5 || board[m.fr][m.fc] === 'B');
        if (forward.length > 0) chosen = forward[Math.floor(Math.random() * forward.length)];
      }
      const next = applyMove(board, chosen);
      playGameSfx(chosen.capture ? 'hit' : 'move');
      setBoard(next);
      setTurn('r');
      setSelected(null);
    }, 450);
    return () => window.clearTimeout(t);
  }, [mode, winner, turn, legalMoves, board, difficulty]);

  const handleTap = (r: number, c: number) => {
    if (winner) return;
    if (mode === 'bot' && turn !== 'r') return;
    if (mode === 'online' && turn !== mySide) return;

    const targetMove = selected
      ? legalMoves.find((m) => m.fr === selected[0] && m.fc === selected[1] && m.tr === r && m.tc === c)
      : undefined;

    if (targetMove) {
      const next = applyMove(board, targetMove);
      const nextTurn: 'r' | 'b' = turn === 'r' ? 'b' : 'r';
      playGameSfx(targetMove.capture ? 'hit' : 'move');
      setBoard(next);
      setTurn(nextTurn);
      setSelected(null);
      if (mode === 'online' && onSyncState) {
        const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
        void onSyncState({ board: next, turn: nextTurn }, otherUid);
      }
      return;
    }

    if (sideOf(board[r][c]) === turn && legalMoves.some((m) => m.fr === r && m.fc === c)) {
      playGameSfx('click');
      setSelected([r, c]);
    } else {
      setSelected(null);
    }
  };

  const reset = () => {
    doneRef.current = false;
    const fresh = initialBoard();
    setBoard(fresh);
    setTurn('r');
    setSelected(null);
    playGameSfx('click');
    if (mode === 'online' && onSyncState) {
      void onSyncState({ board: fresh, turn: 'r' }, roomState?.hostUid);
    }
  };

  return (
    <div className="flex flex-col items-center w-full max-w-md mx-auto py-2 space-y-3">
      <div className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300">
          {winner
            ? `${winner === 'r' ? 'Red' : 'Black'} Wins!`
            : mode === 'online'
              ? turn === mySide
                ? 'Your Turn'
                : `${peerName || 'Opponent'}'s Turn`
              : turn === 'r'
                ? 'Red Turn'
                : mode === 'bot'
                  ? 'Bot Turn...'
                  : 'Black Turn'}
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

      <div className="w-full aspect-square grid grid-cols-8 grid-rows-8 rounded-2xl overflow-hidden border-2 border-[#3E2723] shadow-2xl">
        {board.map((row, r) =>
          row.map((cell, c) => {
            const dark = (r + c) % 2 === 1;
            const isSel = selected?.[0] === r && selected?.[1] === c;
            const isDest =
              selected &&
              legalMoves.some((m) => m.fr === selected[0] && m.fc === selected[1] && m.tr === r && m.tc === c);
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                onClick={() => handleTap(r, c)}
                className={`relative flex items-center justify-center ${
                  dark ? 'bg-[#1D2B36]' : 'bg-[#D7CCC8]'
                } ${isSel ? 'ring-2 ring-inset ring-emerald-400' : ''}`}
              >
                {isDest && (
                  <span className="w-3.5 h-3.5 rounded-full bg-emerald-400/75 animate-pulse" />
                )}
                {cell && (
                  <div
                    className={`w-[76%] h-[76%] rounded-full flex items-center justify-center border-2 shadow-md ${
                      sideOf(cell) === 'r'
                        ? 'bg-gradient-to-br from-rose-500 to-rose-700 border-rose-300'
                        : 'bg-gradient-to-br from-slate-700 to-slate-950 border-amber-400/70'
                    }`}
                  >
                    {(cell === 'R' || cell === 'B') && (
                      <Crown className="w-3.5 h-3.5 text-amber-300" />
                    )}
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
