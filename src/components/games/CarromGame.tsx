import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';

interface Coin {
  id: string;
  kind: 'white' | 'black' | 'queen' | 'striker';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  pocketed: boolean;
}

const SIZE = 360;
const POCKET_R = 20;
const POCKETS = [
  { x: 24, y: 24 },
  { x: SIZE - 24, y: 24 },
  { x: 24, y: SIZE - 24 },
  { x: SIZE - 24, y: SIZE - 24 },
];

function createInitialCoins(): Coin[] {
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  const coins: Coin[] = [
    { id: 'queen', kind: 'queen', x: cx, y: cy, vx: 0, vy: 0, r: 10, pocketed: false },
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    coins.push({
      id: `c1_${i}`,
      kind: i % 2 === 0 ? 'white' : 'black',
      x: cx + Math.cos(a) * 23,
      y: cy + Math.sin(a) * 23,
      vx: 0,
      vy: 0,
      r: 10,
      pocketed: false,
    });
  }
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    coins.push({
      id: `c2_${i}`,
      kind: i % 2 === 0 ? 'white' : 'black',
      x: cx + Math.cos(a) * 44,
      y: cy + Math.sin(a) * 44,
      vx: 0,
      vy: 0,
      r: 10,
      pocketed: false,
    });
  }
  coins.push({
    id: 'striker',
    kind: 'striker',
    x: cx,
    y: SIZE - 62,
    vx: 0,
    vy: 0,
    r: 13,
    pocketed: false,
  });
  return coins;
}

export const CarromGame: React.FC<GameComponentProps> = ({
  mode,
  isOnlineHost,
  peerName,
  roomState,
  currentUid,
  onSyncState,
  onFinish,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const coinsRef = useRef<Coin[]>(createInitialCoins());
  const movingRef = useRef(false);
  const dragRef = useRef<{ sx: number; sy: number; cx: number; cy: number } | null>(null);
  const turnPocketedRef = useRef(false);
  const doneRef = useRef(false);

  const [turn, setTurn] = useState<'p1' | 'p2'>('p1');
  const [strikerX, setStrikerX] = useState(SIZE / 2);
  const [scores, setScores] = useState<{ p1: number; p2: number }>({ p1: 0, p2: 0 });
  const [status, setStatus] = useState('Position striker slider & drag back to shoot!');

  const mySide: 'p1' | 'p2' = mode === 'online' ? (isOnlineHost ? 'p1' : 'p2') : 'p1';
  const turnRef = useRef(turn);
  turnRef.current = turn;
  const scoresRef = useRef(scores);
  scoresRef.current = scores;

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState?.carrom) return;
    const rc = roomState.boardState.carrom as {
      coins: Coin[];
      turn: 'p1' | 'p2';
      scores: { p1: number; p2: number };
    };
    if (Array.isArray(rc.coins) && !movingRef.current) {
      coinsRef.current = rc.coins;
    }
    if (rc.turn) setTurn(rc.turn);
    if (rc.scores) setScores(rc.scores);
  }, [mode, roomState?.boardState]);

  const placeStriker = (side: 'p1' | 'p2', xPos: number) => {
    const striker = coinsRef.current.find((c) => c.kind === 'striker');
    if (!striker) return;
    striker.pocketed = false;
    striker.vx = 0;
    striker.vy = 0;
    striker.x = Math.max(70, Math.min(SIZE - 70, xPos));
    striker.y = side === 'p1' ? SIZE - 62 : 62;
  };

  useEffect(() => {
    placeStriker(turn, strikerX);
  }, [strikerX, turn]);

  // Physics + Render Loop
  useEffect(() => {
    let raf = 0;
    const step = () => {
      const coins = coinsRef.current;
      let anyMoving = false;

      if (movingRef.current) {
        for (const c of coins) {
          if (c.pocketed) continue;
          c.x += c.vx;
          c.y += c.vy;
          c.vx *= 0.975;
          c.vy *= 0.975;
          if (Math.hypot(c.vx, c.vy) < 0.08) {
            c.vx = 0;
            c.vy = 0;
          } else {
            anyMoving = true;
          }

          // Wall bounce
          if (c.x - c.r < 14) { c.x = 14 + c.r; c.vx = Math.abs(c.vx) * 0.86; }
          if (c.x + c.r > SIZE - 14) { c.x = SIZE - 14 - c.r; c.vx = -Math.abs(c.vx) * 0.86; }
          if (c.y - c.r < 14) { c.y = 14 + c.r; c.vy = Math.abs(c.vy) * 0.86; }
          if (c.y + c.r > SIZE - 14) { c.y = SIZE - 14 - c.r; c.vy = -Math.abs(c.vy) * 0.86; }

          // Pockets
          for (const p of POCKETS) {
            if (Math.hypot(c.x - p.x, c.y - p.y) < POCKET_R - 2) {
              c.pocketed = true;
              c.vx = 0;
              c.vy = 0;
              if (c.kind === 'striker') {
                playGameSfx('error');
                setStatus('Striker Foul! (-1 pt)');
                const curS = scoresRef.current;
                setScores({ ...curS, [turnRef.current]: Math.max(0, curS[turnRef.current] - 1) });
              } else {
                playGameSfx('score');
                turnPocketedRef.current = true;
                const pts = c.kind === 'queen' ? 3 : 1;
                const curS = scoresRef.current;
                setScores({ ...curS, [turnRef.current]: curS[turnRef.current] + pts });
              }
            }
          }
        }

        // Elastic pairwise collisions
        for (let i = 0; i < coins.length; i++) {
          const a = coins[i];
          if (a.pocketed) continue;
          for (let j = i + 1; j < coins.length; j++) {
            const b = coins[j];
            if (b.pocketed) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy);
            const minD = a.r + b.r;
            if (dist > 0 && dist < minD) {
              const nx = dx / dist;
              const ny = dy / dist;
              const overlap = (minD - dist) * 0.5;
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              b.x += nx * overlap;
              b.y += ny * overlap;
              const dvx = a.vx - b.vx;
              const dvy = a.vy - b.vy;
              const p = dvx * nx + dvy * ny;
              if (p > 0) {
                a.vx -= p * nx * 0.92;
                a.vy -= p * ny * 0.92;
                b.vx += p * nx * 0.92;
                b.vy += p * ny * 0.92;
                if (p > 1.2) playGameSfx('hit');
              }
            }
          }
        }

        if (!anyMoving) {
          movingRef.current = false;
          const remaining = coins.filter((c) => c.kind !== 'striker' && !c.pocketed);
          if (remaining.length === 0 && !doneRef.current) {
            doneRef.current = true;
            const s = scoresRef.current;
            const p1Won = s.p1 >= s.p2;
            playGameSfx(p1Won ? 'win' : 'lose');
            const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
            const myRaw = (mySide === 'p1' ? s.p1 : s.p2) * 15;
            const oppRaw = (mySide === 'p1' ? s.p2 : s.p1) * 15;
            const wonByMe = mySide === 'p1' ? p1Won : !p1Won;
            const winUid = s.p1 === s.p2 ? 'draw' : wonByMe ? currentUid : otherUid || 'opponent';
            onFinish({
              outcome: s.p1 === s.p2 ? 'draw' : wonByMe ? 'win' : 'loss',
              score: Math.min(200, Math.max(0, myRaw)),
              winnerUid: winUid,
              scores: {
                [currentUid]: Math.min(200, Math.max(0, myRaw)),
                ...(otherUid ? { [otherUid]: Math.min(200, Math.max(0, oppRaw)) } : {}),
              },
              summary: `Final Board Score: P1 ${s.p1} - P2 ${s.p2}`,
            });
          } else {
            const nextTurn: 'p1' | 'p2' = turnPocketedRef.current
              ? turnRef.current
              : turnRef.current === 'p1'
                ? 'p2'
                : 'p1';
            turnPocketedRef.current = false;
            setTurn(nextTurn);
            placeStriker(nextTurn, SIZE / 2);
            setStrikerX(SIZE / 2);
            setStatus(nextTurn === 'p1' ? 'Your Turn!' : mode === 'bot' ? 'Bot Aiming...' : `${peerName || 'P2'} Turn`);
            if (mode === 'online' && onSyncState) {
              const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
              void onSyncState(
                { carrom: { coins: coinsRef.current, turn: nextTurn, scores: scoresRef.current } },
                nextTurn === mySide ? currentUid : otherUid
              );
            }
          }
        }
      }

      // Draw Board
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#3E2723';
        ctx.fillRect(0, 0, SIZE, SIZE);
        ctx.fillStyle = '#F5E6C8';
        ctx.fillRect(14, 14, SIZE - 28, SIZE - 28);

        // Center ring & baselines
        ctx.strokeStyle = '#991B1B';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(SIZE / 2, SIZE / 2, 46, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(64, 52, SIZE - 128, 20);
        ctx.strokeRect(64, SIZE - 72, SIZE - 128, 20);

        // Pockets
        for (const p of POCKETS) {
          ctx.fillStyle = '#111827';
          ctx.beginPath();
          ctx.arc(p.x, p.y, POCKET_R, 0, Math.PI * 2);
          ctx.fill();
        }

        // Aim guide when dragging striker
        if (dragRef.current && !movingRef.current) {
          const striker = coins.find((c) => c.kind === 'striker');
          if (striker) {
            const dx = striker.x - dragRef.current.cx;
            const dy = striker.y - dragRef.current.cy;
            ctx.strokeStyle = '#059669';
            ctx.lineWidth = 2.5;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(striker.x, striker.y);
            ctx.lineTo(striker.x + dx * 2, striker.y + dy * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // Coins
        for (const c of coins) {
          if (c.pocketed) continue;
          ctx.beginPath();
          ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
          ctx.fillStyle =
            c.kind === 'white'
              ? '#FEF3C7'
              : c.kind === 'black'
                ? '#1F2937'
                : c.kind === 'queen'
                  ? '#E11D48'
                  : '#10B981';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = c.kind === 'striker' ? '#F59E0B' : '#92400E';
          ctx.stroke();
        }
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [mode, mySide, currentUid, peerName, roomState?.players, onSyncState, onFinish]);

  // Bot automatic shot
  useEffect(() => {
    if (mode !== 'bot' || turn !== 'p2' || doneRef.current) return;
    const t = window.setTimeout(() => {
      if (movingRef.current) return;
      const striker = coinsRef.current.find((c) => c.kind === 'striker');
      const target = coinsRef.current.find((c) => c.kind !== 'striker' && !c.pocketed);
      if (!striker || !target) return;
      striker.x = Math.max(85, Math.min(SIZE - 85, target.x + (Math.random() - 0.5) * 40));
      striker.y = 62;
      const dx = target.x - striker.x;
      const dy = target.y - striker.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const power = 12.5;
      striker.vx = (dx / dist) * power;
      striker.vy = (dy / dist) * power;
      movingRef.current = true;
      playGameSfx('hit');
    }, 800);
    return () => window.clearTimeout(t);
  }, [mode, turn]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * SIZE,
      y: ((clientY - rect.top) / rect.height) * SIZE,
    };
  };

  const canShootNow =
    !movingRef.current &&
    !doneRef.current &&
    (mode === 'pass_and_play' || (mode === 'bot' && turn === 'p1') || (mode === 'online' && turn === mySide));

  return (
    <div className="w-full max-w-sm mx-auto space-y-2.5 py-1">
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300">P1: {scores.p1} · {mode === 'bot' ? 'Bot' : 'P2'}: {scores.p2}</span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              coinsRef.current = createInitialCoins();
              movingRef.current = false;
              setTurn('p1');
              setScores({ p1: 0, p2: 0 });
              setStatus('New Carrom rack ready!');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      <p className="text-[11px] text-center text-amber-300 font-medium">{status}</p>

      <canvas
        ref={canvasRef}
        width={SIZE}
        height={SIZE}
        onPointerDown={(e) => {
          if (!canShootNow) return;
          const pt = toCanvasCoords(e.clientX, e.clientY);
          dragRef.current = { sx: pt.x, sy: pt.y, cx: pt.x, cy: pt.y };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const pt = toCanvasCoords(e.clientX, e.clientY);
          dragRef.current.cx = pt.x;
          dragRef.current.cy = pt.y;
        }}
        onPointerUp={() => {
          if (!dragRef.current || !canShootNow) {
            dragRef.current = null;
            return;
          }
          const striker = coinsRef.current.find((c) => c.kind === 'striker');
          if (striker) {
            const dx = striker.x - dragRef.current.cx;
            const dy = striker.y - dragRef.current.cy;
            const mag = Math.hypot(dx, dy);
            if (mag > 12) {
              const clamped = Math.min(17, mag * 0.16);
              striker.vx = (dx / mag) * clamped;
              striker.vy = (dy / mag) * clamped;
              movingRef.current = true;
              playGameSfx('hit');
            }
          }
          dragRef.current = null;
        }}
        className="w-full aspect-square rounded-2xl shadow-2xl border-2 border-[#5D4037] touch-none cursor-crosshair"
      />

      <div className="px-2">
        <label className="text-[11px] text-slate-400 block mb-1">Slide Striker Position:</label>
        <input
          type="range"
          min={70}
          max={SIZE - 70}
          value={strikerX}
          disabled={!canShootNow}
          onChange={(e) => setStrikerX(Number(e.target.value))}
          className="w-full accent-emerald-500"
        />
      </div>
    </div>
  );
};
