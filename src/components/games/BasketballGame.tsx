import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { createSeededRng } from '../../utils/seededRandom';
import { OnlineVersusHud } from './OnlineVersusHud';

const W = 320;
const H = 360;
const TOTAL_SHOTS = 12;

export const BasketballGame: React.FC<GameComponentProps> = ({
  mode,
  roomState,
  currentUid,
  currentName,
  peerUid,
  peerName,
  seed,
  onPatchState,
  onFinish,
}) => {
  const roomSeed = seed ?? roomState?.seed;
  const rngRef = useRef<() => number>(createSeededRng(roomSeed));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ballRef = useRef({ x: W / 2, y: H - 46, vx: 0, vy: 0, airborne: false, scoredThisShot: false });
  const hoopRef = useRef({ x: W / 2, y: 92, dir: rngRef.current() < 0.5 ? 1 : -1 });
  const dragRef = useRef<{ x: number; y: number } | null>(null);

  const [score, setScore] = useState(0);
  const [shotsLeft, setShotsLeft] = useState(TOTAL_SHOTS);
  const [localDone, setLocalDone] = useState(false);

  const scoreRef = useRef(0);
  const shotsLeftRef = useRef(TOTAL_SHOTS);
  const localDoneRef = useRef(false);
  const settledRef = useRef(false);
  const lastSyncRef = useRef(0);

  const oppUid =
    peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const oppScoreRaw = Number(
    (roomState?.boardState?.scores as Record<string, number> | undefined)?.[oppUid] || 0
  );
  const oppShotsLeft = (
    roomState?.boardState?.progress as Record<string, number> | undefined
  )?.[oppUid];
  const oppAlive = (
    roomState?.boardState?.alive as Record<string, boolean> | undefined
  )?.[oppUid];
  const oppFinished = (
    roomState?.boardState?.finishedBy as Record<string, { score: number }> | undefined
  )?.[oppUid];
  const oppDone = Boolean(oppFinished) || oppAlive === false;

  const oppUidRef = useRef(oppUid);
  const oppScoreRef = useRef(oppScoreRaw);
  const peerNameRef = useRef(peerName);
  const onPatchRef = useRef(onPatchState);
  const onFinishRef = useRef(onFinish);
  oppUidRef.current = oppUid;
  oppScoreRef.current = oppScoreRaw;
  peerNameRef.current = peerName;
  onPatchRef.current = onPatchState;
  onFinishRef.current = onFinish;

  const boundedOnlineScore = useCallback((rawPts: number) => Math.min(500, rawPts * 12), []);

  const syncOnline = useCallback(
    (rawPts: number, leftShots: number, isFinished: boolean, force = false) => {
      if (mode !== 'online' || !onPatchRef.current) return;
      const now = Date.now();
      if (!force && now - lastSyncRef.current < 850) return;
      lastSyncRef.current = now;
      const bScore = boundedOnlineScore(rawPts);
      const patch: Record<string, unknown> = {
        scores: { [currentUid]: bScore },
        progress: { [currentUid]: leftShots },
        alive: { [currentUid]: !isFinished },
      };
      if (isFinished) {
        patch.finishedBy = { [currentUid]: { score: bScore } };
      }
      void onPatchRef.current(patch, undefined, bScore);
    },
    [boundedOnlineScore, currentUid, mode]
  );

  const settleOnlineMatch = useCallback(
    (myFinalBounded: number, oppFinalBounded: number) => {
      if (settledRef.current) return;
      settledRef.current = true;
      const outcome: 'win' | 'loss' | 'draw' =
        myFinalBounded > oppFinalBounded
          ? 'win'
          : myFinalBounded < oppFinalBounded
            ? 'loss'
            : 'draw';
      const winnerUid =
        outcome === 'draw'
          ? 'draw'
          : outcome === 'win'
            ? currentUid
            : oppUidRef.current || 'opponent';
      playGameSfx(outcome === 'loss' ? 'lose' : 'win');
      onFinishRef.current({
        outcome,
        score: myFinalBounded,
        winnerUid,
        scores: {
          [currentUid]: myFinalBounded,
          ...(oppUidRef.current ? { [oppUidRef.current]: oppFinalBounded } : {}),
        },
        summary: `Basketball Duel: You ${myFinalBounded} pts vs ${peerNameRef.current || 'Opponent'} ${oppFinalBounded} pts`,
      });
    },
    [currentUid]
  );

  useEffect(() => {
    if (mode !== 'online' || !localDone || settledRef.current) return;
    if (oppDone) {
      const myB = boundedOnlineScore(scoreRef.current);
      const oppB = oppFinished ? Math.min(500, oppFinished.score) : Math.min(500, oppScoreRef.current);
      settleOnlineMatch(myB, oppB);
    }
  }, [boundedOnlineScore, localDone, mode, oppDone, oppFinished, settleOnlineMatch]);

  useEffect(() => {
    let raf = 0;
    const step = () => {
      const b = ballRef.current;
      const hoop = hoopRef.current;

      if (scoreRef.current >= 6) {
        hoop.x += hoop.dir * 0.9;
        if (hoop.x < 75 || hoop.x > W - 75) hoop.dir *= -1;
      }

      if (b.airborne && !localDoneRef.current) {
        b.x += b.vx;
        b.y += b.vy;
        b.vy += 0.38;

        const distToRim = Math.hypot(b.x - hoop.x, b.y - hoop.y);
        if (!b.scoredThisShot && b.vy > 0 && distToRim < 21) {
          b.scoredThisShot = true;
          playGameSfx('score');
          const nextPts = scoreRef.current + 2;
          scoreRef.current = nextPts;
          setScore(nextPts);
          syncOnline(nextPts, shotsLeftRef.current, false, true);
        }

        if (b.y > H + 25 || b.x < -25 || b.x > W + 25) {
          b.airborne = false;
          b.x = W / 2;
          b.y = H - 46;
          b.vx = 0;
          b.vy = 0;
          const nextLeft = Math.max(0, shotsLeftRef.current - 1);
          shotsLeftRef.current = nextLeft;
          setShotsLeft(nextLeft);

          if (nextLeft <= 0 && !localDoneRef.current) {
            localDoneRef.current = true;
            setLocalDone(true);
            const finalScore = boundedOnlineScore(scoreRef.current);
            if (mode === 'online') {
              syncOnline(scoreRef.current, 0, true, true);
              if (oppDone) {
                const oppB = oppFinished ? Math.min(500, oppFinished.score) : Math.min(500, oppScoreRef.current);
                settleOnlineMatch(finalScore, oppB);
              }
            } else {
              playGameSfx('win');
              onFinishRef.current({
                outcome: scoreRef.current >= 10 ? 'win' : 'loss',
                score: finalScore,
                summary: `Scored ${scoreRef.current} points in ${TOTAL_SHOTS} shots!`,
              });
            }
          } else if (mode === 'online') {
            syncOnline(scoreRef.current, nextLeft, false, true);
          }
        }
      }

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(0, 0, W, H);

        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(hoop.x - 36, hoop.y - 36, 72, 42);
        ctx.strokeStyle = '#F97316';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(hoop.x - 24, hoop.y);
        ctx.lineTo(hoop.x + 24, hoop.y);
        ctx.stroke();

        if (dragRef.current && !b.airborne && !localDoneRef.current) {
          const vx = (b.x - dragRef.current.x) * 0.16;
          const vy = (b.y - dragRef.current.y) * 0.22;
          ctx.fillStyle = 'rgba(52,211,153,0.75)';
          for (let t = 2; t <= 16; t += 2) {
            ctx.beginPath();
            ctx.arc(b.x + vx * t, b.y + vy * t + 0.5 * 0.38 * t * t, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.fillStyle = '#EA580C';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#7C2D12';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [boundedOnlineScore, mode, oppDone, oppFinished, settleOnlineMatch, syncOnline]);

  const myBoundedScore = boundedOnlineScore(score);

  return (
    <div className="w-full max-w-xs mx-auto space-y-2 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={myBoundedScore}
          oppScore={oppScoreRaw}
          myProgressLabel={localDone ? 'Done' : `${shotsLeft} left`}
          oppProgressLabel={
            oppDone
              ? 'Done'
              : oppShotsLeft !== undefined
                ? `${oppShotsLeft} left`
                : 'Shooting'
          }
          waitingMessage={
            localDone && !oppDone
              ? `You finished all ${TOTAL_SHOTS} shots (${myBoundedScore} pts)! Waiting for ${peerName || 'opponent'}...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          Score: {score} · Shots Left: {shotsLeft}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              localDoneRef.current = false;
              settledRef.current = false;
              scoreRef.current = 0;
              shotsLeftRef.current = TOTAL_SHOTS;
              setLocalDone(false);
              setScore(0);
              setShotsLeft(TOTAL_SHOTS);
              ballRef.current = {
                x: W / 2,
                y: H - 46,
                vx: 0,
                vy: 0,
                airborne: false,
                scoredThisShot: false,
              };
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      <p className="text-[11px] text-center text-amber-300">
        Drag downward from ball to aim arc &amp; release!
      </p>

      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        onPointerDown={(e) => {
          if (ballRef.current.airborne || localDoneRef.current) return;
          const r = canvasRef.current?.getBoundingClientRect();
          if (!r) return;
          dragRef.current = {
            x: ((e.clientX - r.left) / r.width) * W,
            y: ((e.clientY - r.top) / r.height) * H,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const r = canvasRef.current?.getBoundingClientRect();
          if (!r) return;
          dragRef.current = {
            x: ((e.clientX - r.left) / r.width) * W,
            y: ((e.clientY - r.top) / r.height) * H,
          };
        }}
        onPointerUp={() => {
          if (!dragRef.current || ballRef.current.airborne || localDoneRef.current) {
            dragRef.current = null;
            return;
          }
          const b = ballRef.current;
          const vx = (b.x - dragRef.current.x) * 0.16;
          const vy = Math.min(-6, (b.y - dragRef.current.y) * 0.22);
          b.vx = vx;
          b.vy = vy;
          b.airborne = true;
          b.scoredThisShot = false;
          dragRef.current = null;
          playGameSfx('move');
        }}
        className="w-full rounded-2xl border-2 border-orange-500/35 shadow-2xl touch-none"
      />
    </div>
  );
};
