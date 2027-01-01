import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';

interface PoolBall {
  num: number; // 0 = cue ball, 8 = 8-ball, 1..7 solids, 9..15 stripes
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  pocketed: boolean;
}

const W = 380;
const H = 240;
const BALL_R = 8;
const POCKETS = [
  { x: 18, y: 18 },
  { x: W / 2, y: 14 },
  { x: W - 18, y: 18 },
  { x: 18, y: H - 18 },
  { x: W / 2, y: H - 14 },
  { x: W - 18, y: H - 18 },
];

function createPoolRack(): PoolBall[] {
  const balls: PoolBall[] = [
    { num: 0, x: 86, y: H / 2, vx: 0, vy: 0, color: '#FFFFFF', pocketed: false },
  ];
  const palette = [
    '#FACC15', '#2563EB', '#EF4444', '#7C3AED', '#F97316', '#16A34A', '#991B1B', '#111827',
    '#FDE047', '#60A5FA', '#F87171', '#A78BFA', '#FB923C', '#4ADE80', '#DC2626',
  ];
  const nums = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
  let idx = 0;
  for (let col = 0; col < 5; col++) {
    for (let row = 0; row <= col; row++) {
      const n = nums[idx++];
      balls.push({
        num: n,
        x: 248 + col * (BALL_R * 1.85),
        y: H / 2 - (col * BALL_R) + row * (BALL_R * 2.05),
        vx: 0,
        vy: 0,
        color: palette[(n - 1) % palette.length],
        pocketed: false,
      });
    }
  }
  return balls;
}

export const Pool8BallGame: React.FC<GameComponentProps> = ({
  mode,
  isOnlineHost,
  peerName,
  roomState,
  currentUid,
  onSyncState,
  onFinish,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ballsRef = useRef<PoolBall[]>(createPoolRack());
  const movingRef = useRef(false);
  const aimRef = useRef<{ x: number; y: number } | null>(null);
  const scoredThisTurnRef = useRef(false);
  const doneRef = useRef(false);

  const [turn, setTurn] = useState<'p1' | 'p2'>('p1');
  const [pocketedCounts, setPocketedCounts] = useState<{ p1: number; p2: number }>({ p1: 0, p2: 0 });
  const [status, setStatus] = useState('Drag back from cue ball to shoot!');

  const mySide: 'p1' | 'p2' = mode === 'online' ? (isOnlineHost ? 'p1' : 'p2') : 'p1';
  const turnRef = useRef(turn);
  turnRef.current = turn;
  const countsRef = useRef(pocketedCounts);
  countsRef.current = pocketedCounts;

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState?.pool) return;
    const rp = roomState.boardState.pool as {
      balls: PoolBall[];
      turn: 'p1' | 'p2';
      counts: { p1: number; p2: number };
    };
    if (Array.isArray(rp.balls) && !movingRef.current) ballsRef.current = rp.balls;
    if (rp.turn) setTurn(rp.turn);
    if (rp.counts) setPocketedCounts(rp.counts);
  }, [mode, roomState?.boardState]);

  useEffect(() => {
    let raf = 0;
    const step = () => {
      const balls = ballsRef.current;
      let anyMoving = false;

      if (movingRef.current) {
        for (const b of balls) {
          if (b.pocketed) continue;
          b.x += b.vx;
          b.y += b.vy;
          b.vx *= 0.982;
          b.vy *= 0.982;
          if (Math.hypot(b.vx, b.vy) < 0.08) {
            b.vx = 0;
            b.vy = 0;
          } else {
            anyMoving = true;
          }

          if (b.x - BALL_R < 16) { b.x = 16 + BALL_R; b.vx = Math.abs(b.vx) * 0.88; }
          if (b.x + BALL_R > W - 16) { b.x = W - 16 - BALL_R; b.vx = -Math.abs(b.vx) * 0.88; }
          if (b.y - BALL_R < 16) { b.y = 16 + BALL_R; b.vy = Math.abs(b.vy) * 0.88; }
          if (b.y + BALL_R > H - 16) { b.y = H - 16 - BALL_R; b.vy = -Math.abs(b.vy) * 0.88; }

          for (const p of POCKETS) {
            if (Math.hypot(b.x - p.x, b.y - p.y) < 15) {
              b.vx = 0;
              b.vy = 0;
              if (b.num === 0) {
                // Scratch — respawn cue ball
                b.x = 86;
                b.y = H / 2;
                playGameSfx('error');
                setStatus('Scratch! Cue ball reset.');
              } else {
                b.pocketed = true;
                scoredThisTurnRef.current = true;
                playGameSfx('score');
                const cur = countsRef.current;
                setPocketedCounts({ ...cur, [turnRef.current]: cur[turnRef.current] + 1 });
                if (b.num === 8 && !doneRef.current) {
                  doneRef.current = true;
                  const shooterCounts = cur[turnRef.current] + 1;
                  const validWin = shooterCounts >= 4;
                  const p1Won = turnRef.current === 'p1' ? validWin : !validWin;
                  const wonByMe = mySide === 'p1' ? p1Won : !p1Won;
                  const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
                  const myScoreVal = Math.min(200, (mySide === 'p1' ? cur.p1 : cur.p2) * 20 + (wonByMe ? 60 : 0));
                  const oppScoreVal = Math.min(200, (mySide === 'p1' ? cur.p2 : cur.p1) * 20 + (!wonByMe ? 60 : 0));
                  playGameSfx(p1Won ? 'win' : 'lose');
                  onFinish({
                    outcome: wonByMe ? 'win' : 'loss',
                    score: myScoreVal,
                    winnerUid: wonByMe ? currentUid : otherUid || 'opponent',
                    scores: {
                      [currentUid]: myScoreVal,
                      ...(otherUid ? { [otherUid]: oppScoreVal } : {}),
                    },
                    summary: validWin ? '8-Ball cleanly sunk!' : 'Early 8-Ball sink!',
                  });
                }
              }
            }
          }
        }

        for (let i = 0; i < balls.length; i++) {
          const a = balls[i];
          if (a.pocketed) continue;
          for (let j = i + 1; j < balls.length; j++) {
            const b = balls[j];
            if (b.pocketed) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d = Math.hypot(dx, dy);
            if (d > 0 && d < BALL_R * 2) {
              const nx = dx / d;
              const ny = dy / d;
              const ov = (BALL_R * 2 - d) * 0.5;
              a.x -= nx * ov;
              a.y -= ny * ov;
              b.x += nx * ov;
              b.y += ny * ov;
              const p = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
              if (p > 0) {
                a.vx -= p * nx * 0.94;
                a.vy -= p * ny * 0.94;
                b.vx += p * nx * 0.94;
                b.vy += p * ny * 0.94;
                if (p > 0.9) playGameSfx('hit');
              }
            }
          }
        }

        if (!anyMoving) {
          movingRef.current = false;
          const nextTurn: 'p1' | 'p2' = scoredThisTurnRef.current
            ? turnRef.current
            : turnRef.current === 'p1'
              ? 'p2'
              : 'p1';
          scoredThisTurnRef.current = false;
          setTurn(nextTurn);
          setStatus(nextTurn === 'p1' ? 'Your Shot!' : mode === 'bot' ? 'Bot Lining Up...' : `${peerName || 'P2'} Turn`);
          if (mode === 'online' && onSyncState) {
            const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
            void onSyncState(
              { pool: { balls: ballsRef.current, turn: nextTurn, counts: countsRef.current } },
              nextTurn === mySide ? currentUid : otherUid
            );
          }
        }
      }

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#451A03';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#065F46';
        ctx.fillRect(14, 14, W - 28, H - 28);

        for (const p of POCKETS) {
          ctx.fillStyle = '#090D11';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
          ctx.fill();
        }

        const cue = balls[0];
        if (aimRef.current && cue && !movingRef.current) {
          const dx = cue.x - aimRef.current.x;
          const dy = cue.y - aimRef.current.y;
          ctx.strokeStyle = '#FCD34D';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(cue.x, cue.y);
          ctx.lineTo(cue.x + dx * 2.2, cue.y + dy * 2.2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        for (const b of balls) {
          if (b.pocketed) continue;
          ctx.beginPath();
          ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
          ctx.fillStyle = b.color;
          ctx.fill();
          if (b.num > 8) {
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          if (b.num > 0) {
            ctx.fillStyle = b.num === 8 ? '#FFFFFF' : '#0F172A';
            ctx.font = 'bold 7px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(b.num), b.x, b.y);
          }
        }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [mode, mySide, currentUid, peerName, roomState?.players, onSyncState, onFinish]);

  useEffect(() => {
    if (mode !== 'bot' || turn !== 'p2' || doneRef.current) return;
    const t = window.setTimeout(() => {
      if (movingRef.current) return;
      const cue = ballsRef.current[0];
      const obj = ballsRef.current.find((b) => b.num > 0 && !b.pocketed);
      if (!cue || !obj) return;
      const dx = obj.x - cue.x;
      const dy = obj.y - cue.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      cue.vx = (dx / d) * 11.5;
      cue.vy = (dy / d) * 11.5;
      movingRef.current = true;
      playGameSfx('hit');
    }, 850);
    return () => window.clearTimeout(t);
  }, [mode, turn]);

  const canShoot =
    !movingRef.current &&
    !doneRef.current &&
    (mode === 'pass_and_play' || (mode === 'bot' && turn === 'p1') || (mode === 'online' && turn === mySide));

  return (
    <div className="w-full max-w-md mx-auto space-y-2.5 py-2">
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300">
          Pocketed · P1: {pocketedCounts.p1} · {mode === 'bot' ? 'Bot' : 'P2'}: {pocketedCounts.p2}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              ballsRef.current = createPoolRack();
              movingRef.current = false;
              setTurn('p1');
              setPocketedCounts({ p1: 0, p2: 0 });
              setStatus('Rack reset! Break shot ready!');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Rack
          </button>
        )}
      </div>

      <p className="text-[11px] text-center text-amber-300">{status}</p>

      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        onPointerDown={(e) => {
          if (!canShoot) return;
          const r = canvasRef.current?.getBoundingClientRect();
          if (!r) return;
          aimRef.current = {
            x: ((e.clientX - r.left) / r.width) * W,
            y: ((e.clientY - r.top) / r.height) * H,
          };
        }}
        onPointerMove={(e) => {
          if (!aimRef.current) return;
          const r = canvasRef.current?.getBoundingClientRect();
          if (!r) return;
          aimRef.current = {
            x: ((e.clientX - r.left) / r.width) * W,
            y: ((e.clientY - r.top) / r.height) * H,
          };
        }}
        onPointerUp={() => {
          if (!aimRef.current || !canShoot) {
            aimRef.current = null;
            return;
          }
          const cue = ballsRef.current[0];
          const dx = cue.x - aimRef.current.x;
          const dy = cue.y - aimRef.current.y;
          const mag = Math.hypot(dx, dy);
          if (mag > 10) {
            const pwr = Math.min(15, mag * 0.14);
            cue.vx = (dx / mag) * pwr;
            cue.vy = (dy / mag) * pwr;
            movingRef.current = true;
            playGameSfx('hit');
          }
          aimRef.current = null;
        }}
        className="w-full rounded-2xl shadow-2xl border-2 border-[#78350F] touch-none cursor-crosshair"
      />
    </div>
  );
};
