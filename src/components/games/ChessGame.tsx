import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';

type Color = 'w' | 'b';
type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
type ChessPiece = `${Color}${PieceType}` | '';

interface ChessMove {
  fr: number;
  fc: number;
  tr: number;
  tc: number;
  promo?: PieceType;
}

const UNICODE_PIECES: Record<string, string> = {
  wp: '♙',
  wn: '♘',
  wb: '♗',
  wr: '♖',
  wq: '♕',
  wk: '♔',
  bp: '♟',
  bn: '♞',
  bb: '♝',
  br: '♜',
  bq: '♛',
  bk: '♚',
};

const PIECE_VALUES: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

function startBoard(): ChessPiece[][] {
  return [
    ['br', 'bn', 'bb', 'bq', 'bk', 'bb', 'bn', 'br'],
    ['bp', 'bp', 'bp', 'bp', 'bp', 'bp', 'bp', 'bp'],
    ['', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', ''],
    ['wp', 'wp', 'wp', 'wp', 'wp', 'wp', 'wp', 'wp'],
    ['wr', 'wn', 'wb', 'wq', 'wk', 'wb', 'wn', 'wr'],
  ];
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function pseudoMoves(board: ChessPiece[][], side: Color): ChessMove[] {
  const moves: ChessMove[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p[0] !== side) continue;
      const type = p[1] as PieceType;

      if (type === 'p') {
        const dir = side === 'w' ? -1 : 1;
        const startRow = side === 'w' ? 6 : 1;
        const promoRow = side === 'w' ? 0 : 7;
        if (inBounds(r + dir, c) && !board[r + dir][c]) {
          moves.push({ fr: r, fc: c, tr: r + dir, tc: c, promo: r + dir === promoRow ? 'q' : undefined });
          if (r === startRow && !board[r + dir * 2][c]) {
            moves.push({ fr: r, fc: c, tr: r + dir * 2, tc: c });
          }
        }
        for (const dc of [-1, 1]) {
          if (inBounds(r + dir, c + dc) && board[r + dir][c + dc] && board[r + dir][c + dc][0] !== side) {
            moves.push({ fr: r, fc: c, tr: r + dir, tc: c + dc, promo: r + dir === promoRow ? 'q' : undefined });
          }
        }
      } else if (type === 'n') {
        for (const [dr, dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
          const nr = r + dr, nc = c + dc;
          if (inBounds(nr, nc) && (!board[nr][nc] || board[nr][nc][0] !== side)) {
            moves.push({ fr: r, fc: c, tr: nr, tc: nc });
          }
        }
      } else if (type === 'k') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const nr = r + dr, nc = c + dc;
            if (inBounds(nr, nc) && (!board[nr][nc] || board[nr][nc][0] !== side)) {
              moves.push({ fr: r, fc: c, tr: nr, tc: nc });
            }
          }
        }
      } else {
        const rays: Array<[number, number]> =
          type === 'b'
            ? [[-1,-1],[-1,1],[1,-1],[1,1]]
            : type === 'r'
              ? [[-1,0],[1,0],[0,-1],[0,1]]
              : [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]];
        for (const [dr, dc] of rays) {
          let nr = r + dr, nc = c + dc;
          while (inBounds(nr, nc)) {
            if (!board[nr][nc]) {
              moves.push({ fr: r, fc: c, tr: nr, tc: nc });
            } else {
              if (board[nr][nc][0] !== side) moves.push({ fr: r, fc: c, tr: nr, tc: nc });
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      }
    }
  }
  return moves;
}

function makeMove(board: ChessPiece[][], m: ChessMove): ChessPiece[][] {
  const next = board.map((row) => [...row]);
  const piece = next[m.fr][m.fc];
  next[m.fr][m.fc] = '';
  if (piece && m.promo) {
    next[m.tr][m.tc] = `${piece[0] as Color}${m.promo}` as ChessPiece;
  } else {
    next[m.tr][m.tc] = piece;
  }
  return next;
}

function isKingInCheck(board: ChessPiece[][], side: Color): boolean {
  let kr = -1, kc = -1;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] === `${side}k`) {
        kr = r;
        kc = c;
      }
    }
  }
  if (kr < 0) return true;
  const opp: Color = side === 'w' ? 'b' : 'w';
  return pseudoMoves(board, opp).some((m) => m.tr === kr && m.tc === kc);
}

function legalMovesFor(board: ChessPiece[][], side: Color): ChessMove[] {
  return pseudoMoves(board, side).filter((m) => !isKingInCheck(makeMove(board, m), side));
}

function evalBoard(board: ChessPiece[][]): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const val = PIECE_VALUES[p[1] as PieceType];
      score += p[0] === 'b' ? val : -val;
    }
  }
  return score;
}

function pickBotChessMove(board: ChessPiece[][], difficulty: 'easy' | 'medium' | 'hard'): ChessMove | null {
  const moves = legalMovesFor(board, 'b');
  if (!moves.length) return null;
  if (difficulty === 'easy') return moves[Math.floor(Math.random() * moves.length)];

  let bestScore = -999999;
  let bestMove = moves[0];
  for (const m of moves) {
    const b1 = makeMove(board, m);
    let score = evalBoard(b1);
    if (difficulty === 'hard') {
      const wReplies = legalMovesFor(b1, 'w');
      let worstReply = 999999;
      for (const wr of wReplies.slice(0, 18)) {
        worstReply = Math.min(worstReply, evalBoard(makeMove(b1, wr)));
      }
      if (wReplies.length === 0) {
        score = isKingInCheck(b1, 'w') ? 50000 : 0;
      } else {
        score = worstReply;
      }
    } else {
      score += Math.random() * 15;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
  }
  return bestMove;
}

export const ChessGame: React.FC<GameComponentProps> = ({
  mode,
  difficulty,
  roomState,
  currentUid,
  isOnlineHost,
  peerName,
  onSyncState,
  onFinish,
}) => {
  const [board, setBoard] = useState<ChessPiece[][]>(startBoard);
  const [turn, setTurn] = useState<Color>('w');
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [statusLabel, setStatusLabel] = useState<string>('');
  const doneRef = useRef(false);

  const myColor: Color = mode === 'online' ? (isOnlineHost ? 'w' : 'b') : 'w';

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState) return;
    const rb = roomState.boardState.board as ChessPiece[][] | undefined;
    const rt = roomState.boardState.turn as Color | undefined;
    if (Array.isArray(rb) && rb.length === 8) setBoard(rb);
    if (rt === 'w' || rt === 'b') setTurn(rt);
  }, [mode, roomState?.boardState]);

  const legalMoves = useMemo(() => legalMovesFor(board, turn), [board, turn]);
  const inCheck = useMemo(() => isKingInCheck(board, turn), [board, turn]);

  useEffect(() => {
    if (legalMoves.length > 0) {
      setStatusLabel(inCheck ? `${turn === 'w' ? 'White' : 'Black'} in Check!` : '');
      return;
    }
    if (doneRef.current) return;
    doneRef.current = true;
    const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
    if (inCheck) {
      const winColor: Color = turn === 'w' ? 'b' : 'w';
      setStatusLabel(`Checkmate! ${winColor === 'w' ? 'White' : 'Black'} wins`);
      if (winColor === myColor || mode === 'pass_and_play') {
        playGameSfx('win');
        onFinish({
          outcome: 'win',
          score: 250,
          winnerUid: currentUid,
          scores: { [currentUid]: 250, ...(otherUid ? { [otherUid]: 45 } : {}) },
          summary: 'Checkmate Victory!',
        });
      } else {
        playGameSfx('lose');
        onFinish({
          outcome: 'loss',
          score: 45,
          winnerUid: otherUid || 'opponent',
          scores: { [currentUid]: 45, ...(otherUid ? { [otherUid]: 250 } : {}) },
          summary: 'Checkmated',
        });
      }
    } else {
      setStatusLabel('Stalemate Draw');
      playGameSfx('score');
      onFinish({
        outcome: 'draw',
        score: 90,
        winnerUid: 'draw',
        scores: { [currentUid]: 90, ...(otherUid ? { [otherUid]: 90 } : {}) },
        summary: 'Stalemate Draw',
      });
    }
  }, [legalMoves.length, inCheck, turn, myColor, mode, currentUid, roomState?.players, onFinish]);

  useEffect(() => {
    if (mode !== 'bot' || legalMoves.length === 0 || turn !== 'b') return;
    const t = window.setTimeout(() => {
      const m = pickBotChessMove(board, difficulty);
      if (!m) return;
      const captured = Boolean(board[m.tr][m.tc]);
      const next = makeMove(board, m);
      playGameSfx(captured ? 'hit' : 'move');
      setBoard(next);
      setTurn('w');
      setSelected(null);
    }, 450);
    return () => window.clearTimeout(t);
  }, [mode, legalMoves.length, turn, board, difficulty]);

  const handleSquare = (r: number, c: number) => {
    if (legalMoves.length === 0) return;
    if (mode === 'bot' && turn !== 'w') return;
    if (mode === 'online' && turn !== myColor) return;

    const mv = selected
      ? legalMoves.find((m) => m.fr === selected[0] && m.fc === selected[1] && m.tr === r && m.tc === c)
      : undefined;

    if (mv) {
      const captured = Boolean(board[mv.tr][mv.tc]);
      const next = makeMove(board, mv);
      const nextTurn: Color = turn === 'w' ? 'b' : 'w';
      playGameSfx(captured ? 'hit' : 'move');
      setBoard(next);
      setTurn(nextTurn);
      setSelected(null);
      if (mode === 'online' && onSyncState) {
        const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
        void onSyncState({ board: next, turn: nextTurn }, otherUid);
      }
      return;
    }

    if (board[r][c] && board[r][c][0] === turn) {
      playGameSfx('click');
      setSelected([r, c]);
    } else {
      setSelected(null);
    }
  };

  const reset = () => {
    doneRef.current = false;
    const fresh = startBoard();
    setBoard(fresh);
    setTurn('w');
    setSelected(null);
    setStatusLabel('');
    playGameSfx('click');
    if (mode === 'online' && onSyncState) {
      void onSyncState({ board: fresh, turn: 'w' }, roomState?.hostUid);
    }
  };

  return (
    <div className="flex flex-col items-center w-full max-w-md mx-auto py-2 space-y-2.5">
      <div className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-emerald-300">
            {mode === 'online'
              ? turn === myColor
                ? `Your Turn (${myColor === 'w' ? 'White' : 'Black'})`
                : `${peerName || 'Opponent'} Turn`
              : turn === 'w'
                ? 'White Turn'
                : mode === 'bot'
                  ? 'Bot Thinking...'
                  : 'Black Turn'}
          </span>
          {statusLabel && (
            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
              {statusLabel}
            </span>
          )}
        </div>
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

      <div className="w-full aspect-square grid grid-cols-8 grid-rows-8 rounded-2xl overflow-hidden border-2 border-emerald-500/30 shadow-2xl">
        {board.map((row, r) =>
          row.map((cell, c) => {
            const dark = (r + c) % 2 === 1;
            const isSel = selected?.[0] === r && selected?.[1] === c;
            const isLegalDest =
              selected &&
              legalMoves.some((m) => m.fr === selected[0] && m.fc === selected[1] && m.tr === r && m.tc === c);
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                onClick={() => handleSquare(r, c)}
                className={`relative flex items-center justify-center text-2xl sm:text-3xl leading-none select-none ${
                  dark ? 'bg-[#1F3A32]' : 'bg-[#DCE8E3]'
                } ${isSel ? 'ring-2 ring-inset ring-amber-400 bg-amber-400/30' : ''}`}
              >
                {isLegalDest && (
                  <span
                    className={`absolute rounded-full pointer-events-none ${
                      cell
                        ? 'inset-1 border-2 border-emerald-400'
                        : 'w-3 h-3 bg-emerald-500/70'
                    }`}
                  />
                )}
                {cell && (
                  <span
                    className={
                      cell[0] === 'w'
                        ? 'text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]'
                        : 'text-slate-900 drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)]'
                    }
                  >
                    {UNICODE_PIECES[cell]}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
