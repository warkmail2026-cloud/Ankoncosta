import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { RollingNumber } from '../../motion/motionPrimitives';

const W = 320;
const H = 440;
const GOAL_W = 110;

export const AirHockeyGame: React.FC<GameComponentProps> = ({
  mode,
  difficulty,
  roomState,
  currentUid,
  peerUid,
  peerName,
  isOnlineHost,
  onPatchState,
  onFinish,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const stateRef = useRef({
    px: W / 2,
    py: H / 2,
    pvx: 3,
    pvy: 3.5,
    p1x: W / 2,
    p1y: H - 60,
    p2x: W / 2,
    p2y: 60,
  });
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const scoresRef = useRef<[number, number]>([0, 0]);
  const doneRef = useRef(false);
  const lastBroadcastRef = useRef(0);

  const resetPuck = (towardTop: boolean) => {
    stateRef.current.px = W / 2;
    stateRef.current.py = H / 2;
    stateRef.current.pvx = (Math.random() - 0.5) * 4;
    stateRef.current.pvy = towardTop ? -3.5 : 3.5;
  };

  // Sync incoming remote state (guest paddle on host, authoritative puck/scores on guest)
  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState) return;
    if (isOnlineHost) {
      const oppPad = (
        roomState.boardState.paddles as Record<string, { x: number; y: number }> | undefined
      )?.[oppUid];
      if (oppPad) {
        stateRef.current.p2x = Math.max(24, Math.min(W - 24, oppPad.x));
        stateRef.current.p2y = Math.max(28, Math.min(H / 2 - 24, oppPad.y));
      }
    } else {
      const h = roomState.boardState.hockey as
        | { px: number; py: number; p1x: number; p1y: number; p2x: number; p2y: number; s: [number, number] }
        | undefined;
      if (h) {
        stateRef.current.px = h.px;
        stateRef.current.py = h.py;
        stateRef.current.p1x = h.p1x;
        stateRef.current.p1y = h.p1y;
        // Keep guest's own responsive local paddle slightly blended or updated
        scoresRef.current = h.s;
        setScores(h.s);
        if ((h.s[0] >= 7 || h.s[1] >= 7) && !doneRef.current) {
          doneRef.current = true;
          const guestWon = h.s[1] >= 7;
          playGameSfx(guestWon ? 'win' : 'lose');
          onFinish({
            outcome: guestWon ? 'win' : 'loss',
            score: Math.min(25, h.s[1] * 3),
            winnerUid: guestWon ? currentUid : oppUid || 'opponent',
            scores: {
              [currentUid]: Math.min(25, h.s[1] * 3),
              ...(oppUid ? { [oppUid]: Math.min(25, h.s[0] * 3) } : {}),
            },
            summary: `Air Hockey Final ${h.s[1]}-${h.s[0]}`,
          });
        }
      }
    }
  }, [mode, isOnlineHost, oppUid, currentUid, roomState?.boardState, onFinish]);

  useEffect(() => {
    let raf = 0;
    const aiSpeed = difficulty === 'easy' ? 2.4 : difficulty === 'hard' ? 4.8 : 3.5;

    const tick = () => {
      const s = stateRef.current;
      const runPhysics = mode !== 'online' || isOnlineHost;

      if (runPhysics && !doneRef.current) {
        // Bot top striker AI (when vs Bot; online host reads guest paddle from roomState)
        if (mode === 'bot') {
          const targetX = Math.max(36, Math.min(W - 36, s.px));
          const dxBot = targetX - s.p2x;
          s.p2x += Math.sign(dxBot) * Math.min(aiSpeed, Math.abs(dxBot));
          s.p2y =
            s.py < H / 2
              ? Math.min(H / 2 - 36, Math.max(40, s.p2y + (s.py - s.p2y) * 0.08))
              : 56;
        }

        s.px += s.pvx;
        s.py += s.pvy;
        s.pvx *= 0.996;
        s.pvy *= 0.996;

        const inGoalX = s.px > (W - GOAL_W) / 2 && s.px < (W + GOAL_W) / 2;
        if (s.px < 16) { s.px = 16; s.pvx = Math.abs(s.pvx); playGameSfx('hit'); }
        if (s.px > W - 16) { s.px = W - 16; s.pvx = -Math.abs(s.pvx); playGameSfx('hit'); }

        if (s.py < 14) {
          if (inGoalX) {
            playGameSfx('score');
            const next: [number, number] = [scoresRef.current[0] + 1, scoresRef.current[1]];
            scoresRef.current = next;
            setScores(next);
            if (next[0] >= 7 && !doneRef.current) {
              doneRef.current = true;
              playGameSfx('win');
              if (mode === 'online' && onPatchState) {
                void onPatchState({
                  hockey: { px: W / 2, py: H / 2, p1x: s.p1x, p1y: s.p1y, p2x: s.p2x, p2y: s.p2y, s: next },
                  scores: { [currentUid]: Math.min(25, next[0] * 3), ...(oppUid ? { [oppUid]: Math.min(25, next[1] * 3) } : {}) },
                });
              }
              onFinish({
                outcome: 'win',
                score: Math.min(25, next[0] * 3),
                winnerUid: mode === 'online' ? currentUid : undefined,
                scores: mode === 'online' ? { [currentUid]: Math.min(25, next[0] * 3), ...(oppUid ? { [oppUid]: Math.min(25, next[1] * 3) } : {}) } : undefined,
                summary: `Air Hockey Victory ${next[0]}-${next[1]}`,
              });
            }
            resetPuck(false);
          } else {
            s.py = 14;
            s.pvy = Math.abs(s.pvy);
          }
        }
        if (s.py > H - 14) {
          if (inGoalX) {
            playGameSfx('error');
            const next: [number, number] = [scoresRef.current[0], scoresRef.current[1] + 1];
            scoresRef.current = next;
            setScores(next);
            if (next[1] >= 7 && !doneRef.current) {
              doneRef.current = true;
              playGameSfx('lose');
              if (mode === 'online' && onPatchState) {
                void onPatchState({
                  hockey: { px: W / 2, py: H / 2, p1x: s.p1x, p1y: s.p1y, p2x: s.p2x, p2y: s.p2y, s: next },
                  scores: { [currentUid]: Math.min(25, next[0] * 3), ...(oppUid ? { [oppUid]: Math.min(25, next[1] * 3) } : {}) },
                });
              }
              onFinish({
                outcome: 'loss',
                score: Math.min(25, next[0] * 3),
                winnerUid: mode === 'online' ? oppUid || 'opponent' : undefined,
                scores: mode === 'online' ? { [currentUid]: Math.min(25, next[0] * 3), ...(oppUid ? { [oppUid]: Math.min(25, next[1] * 3) } : {}) } : undefined,
                summary: `${mode === 'online' ? peerName || 'Opponent' : 'Bot'} won Air Hockey ${next[1]}-${next[0]}`,
              });
            }
            resetPuck(true);
          } else {
            s.py = H - 14;
            s.pvy = -Math.abs(s.pvy);
          }
        }

        for (const [mx, my] of [
          [s.p1x, s.p1y],
          [s.p2x, s.p2y],
        ]) {
          const dx = s.px - mx;
          const dy = s.py - my;
          const dist = Math.hypot(dx, dy);
          if (dist > 0 && dist < 34) {
            const nx = dx / dist;
            const ny = dy / dist;
            s.px = mx + nx * 35;
            s.py = my + ny * 35;
            const spd = Math.min(10.5, Math.max(5.5, Math.hypot(s.pvx, s.pvy) * 1.12));
            s.pvx = nx * spd;
            s.pvy = ny * spd;
            playGameSfx('hit');
          }
        }

        if (mode === 'online' && isOnlineHost && onPatchState) {
          const now = Date.now();
          if (now - lastBroadcastRef.current >= 140) {
            lastBroadcastRef.current = now;
            void onPatchState(
              {
                hockey: {
                  px: Math.round(s.px),
                  py: Math.round(s.py),
                  p1x: Math.round(s.p1x),
                  p1y: Math.round(s.p1y),
                  p2x: Math.round(s.p2x),
                  p2y: Math.round(s.p2y),
                  s: scoresRef.current,
                },
                scores: {
                  [currentUid]: Math.min(25, scoresRef.current[0] * 3),
                  ...(oppUid ? { [oppUid]: Math.min(25, scoresRef.current[1] * 3) } : {}),
                },
              },
              undefined,
              Math.min(25, scoresRef.current[0] * 3)
            );
          }
        }
      }

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#07131E';
        ctx.fillRect(0, 0, W, H);

        ctx.strokeStyle = 'rgba(56,189,248,0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, H / 2);
        ctx.lineTo(W, H / 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, 42, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#10B981';
        ctx.fillRect((W - GOAL_W) / 2, H - 6, GOAL_W, 6);
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect((W - GOAL_W) / 2, 0, GOAL_W, 6);

        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.arc(s.px, s.py, 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(s.p2x, s.p2y, 22, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#10B981';
        ctx.beginPath();
        ctx.arc(s.p1x, s.p1y, 22, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [difficulty, mode, isOnlineHost, currentUid, oppUid, peerName, onPatchState, onFinish]);

  const moveMallet = (clientX: number, clientY: number) => {
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r) return;
    const x = ((clientX - r.left) / r.width) * W;
    const y = ((clientY - r.top) / r.height) * H;
    if (mode === 'online' && !isOnlineHost) {
      const gx = Math.max(24, Math.min(W - 24, x));
      const gy = Math.max(28, Math.min(H / 2 - 24, y));
      stateRef.current.p2x = gx;
      stateRef.current.p2y = gy;
      const now = Date.now();
      if (onPatchState && now - lastBroadcastRef.current >= 110) {
        lastBroadcastRef.current = now;
        void onPatchState({ paddles: { [currentUid]: { x: Math.round(gx), y: Math.round(gy) } } });
      }
      return;
    }
    if (mode === 'pass_and_play' && y < H / 2) {
      stateRef.current.p2x = Math.max(24, Math.min(W - 24, x));
      stateRef.current.p2y = Math.max(28, Math.min(H / 2 - 24, y));
      return;
    }
    stateRef.current.p1x = Math.max(24, Math.min(W - 24, x));
    stateRef.current.p1y = Math.max(H / 2 + 24, Math.min(H - 28, y));
  };

  const myGoals = mode === 'online' && !isOnlineHost ? scores[1] : scores[0];
  const oppGoals = mode === 'online' && !isOnlineHost ? scores[0] : scores[1];

  return (
    <div className="w-full max-w-xs mx-auto space-y-2 py-1">
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          You <RollingNumber value={myGoals} /> — <RollingNumber value={oppGoals} />{' '}
          {mode === 'online' ? peerName || 'Friend' : mode === 'pass_and_play' ? 'P2' : 'Bot'} (To 7)
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              scoresRef.current = [0, 0];
              setScores([0, 0]);
              resetPuck(true);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>
      {mode === 'online' && (
        <p className="text-[11px] text-center text-sky-300">
          Control the {isOnlineHost ? 'bottom Emerald striker' : 'top Gold striker'}!
        </p>
      )}
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        onPointerMove={(e) => moveMallet(e.clientX, e.clientY)}
        onPointerDown={(e) => moveMallet(e.clientX, e.clientY)}
        className="w-full rounded-2xl border-2 border-sky-500/40 shadow-2xl touch-none"
      />
    </div>
  );
};
