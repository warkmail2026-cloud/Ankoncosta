import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { createSeededRng } from '../../utils/seededRandom';
import { OnlineVersusHud } from './OnlineVersusHud';

const W = 320;
const H = 400;

interface PipeGate {
  x: number;
  gapY: number;
  gapH: number;
  passed: boolean;
}

export const FlappyArcadeGame: React.FC<GameComponentProps> = ({
  difficulty,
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
  const gliderRef = useRef({ y: H / 2, vy: 0 });
  const gatesRef = useRef<PipeGate[]>([]);
  const scoreRef = useRef(0);
  const runningRef = useRef(false);
  const deadRef = useRef(false);
  const settledRef = useRef(false);
  const lastSyncRef = useRef(0);

  const [score, setScore] = useState(0);
  const [dead, setDead] = useState(false);

  const oppUid =
    peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const oppScoreRaw = Number(
    (roomState?.boardState?.scores as Record<string, number> | undefined)?.[oppUid] || 0
  );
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

  const boundedScore = useCallback((gatesCleared: number) => Math.min(2000, gatesCleared * 20), []);

  const syncOnline = useCallback(
    (gatesCleared: number, alive: boolean, force = false) => {
      if (mode !== 'online' || !onPatchRef.current) return;
      const now = Date.now();
      if (!force && now - lastSyncRef.current < 850) return;
      lastSyncRef.current = now;
      const capped = boundedScore(gatesCleared);
      const patch: Record<string, unknown> = {
        scores: { [currentUid]: capped },
        progress: { [currentUid]: gatesCleared },
        alive: { [currentUid]: alive },
      };
      if (!alive) {
        patch.finishedBy = { [currentUid]: { score: capped } };
      }
      void onPatchRef.current(patch, undefined, capped);
    },
    [boundedScore, currentUid, mode]
  );

  const settleOnlineMatch = useCallback(
    (myFinal: number, oppFinal: number) => {
      if (settledRef.current) return;
      settledRef.current = true;
      const outcome: 'win' | 'loss' | 'draw' =
        myFinal > oppFinal ? 'win' : myFinal < oppFinal ? 'loss' : 'draw';
      const winnerUid =
        outcome === 'draw'
          ? 'draw'
          : outcome === 'win'
            ? currentUid
            : oppUidRef.current || 'opponent';
      playGameSfx(outcome === 'loss' ? 'lose' : 'win');
      onFinishRef.current({
        outcome,
        score: myFinal,
        winnerUid,
        scores: {
          [currentUid]: myFinal,
          ...(oppUidRef.current ? { [oppUidRef.current]: oppFinal } : {}),
        },
        summary: `Nexus Sky Flap Duel: You ${myFinal} vs ${peerNameRef.current || 'Opponent'} ${oppFinal}`,
      });
    },
    [currentUid]
  );

  useEffect(() => {
    if (mode !== 'online' || !dead || settledRef.current) return;
    if (oppDone) {
      const myF = boundedScore(scoreRef.current);
      const oppF = oppFinished
        ? Math.min(2000, oppFinished.score)
        : Math.min(2000, oppScoreRef.current);
      settleOnlineMatch(myF, oppF);
    }
  }, [boundedScore, dead, mode, oppDone, oppFinished, settleOnlineMatch]);

  const pulseUp = useCallback(() => {
    if (deadRef.current) return;
    if (!runningRef.current) runningRef.current = true;
    gliderRef.current.vy = -5.8;
    playGameSfx('click');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'ArrowUp') {
        e.preventDefault();
        pulseUp();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pulseUp]);

  useEffect(() => {
    let raf = 0;
    let tick = 0;
    const gapH = difficulty === 'easy' ? 132 : difficulty === 'hard' ? 98 : 114;

    const triggerCrash = () => {
      if (deadRef.current) return;
      deadRef.current = true;
      setDead(true);
      const capped = boundedScore(scoreRef.current);
      playGameSfx('lose');
      if (mode === 'online') {
        syncOnline(scoreRef.current, false, true);
        if (oppDone) {
          const oppF = oppFinished
            ? Math.min(2000, oppFinished.score)
            : Math.min(2000, oppScoreRef.current);
          settleOnlineMatch(capped, oppF);
        }
      } else {
        onFinishRef.current({
          outcome: scoreRef.current >= 5 ? 'win' : 'loss',
          score: capped,
          summary: `Nexus Sky Flap cleared ${scoreRef.current} plasma gates!`,
        });
      }
    };

    const loop = () => {
      const g = gliderRef.current;
      if (runningRef.current && !deadRef.current) {
        tick++;
        g.vy += 0.28;
        g.y += g.vy;

        if (tick % 88 === 0) {
          gatesRef.current.push({
            x: W + 30,
            gapY: 75 + rngRef.current() * (H - 160),
            gapH,
            passed: false,
          });
        }

        const nextGates: PipeGate[] = [];
        for (const p of gatesRef.current) {
          p.x -= 2.4;
          if (!p.passed && p.x + 22 < 78) {
            p.passed = true;
            scoreRef.current += 1;
            setScore(scoreRef.current);
            playGameSfx('score');
            syncOnline(scoreRef.current, true);
          }
          const hitX = 78 + 11 > p.x && 78 - 11 < p.x + 42;
          const hitY = g.y - 11 < p.gapY - p.gapH / 2 || g.y + 11 > p.gapY + p.gapH / 2;
          if (hitX && hitY) {
            triggerCrash();
          }
          if (p.x > -50) nextGates.push(p);
        }
        gatesRef.current = nextGates;

        if (g.y < 10 || g.y > H - 10) {
          triggerCrash();
        }
      }

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#041219');
        bg.addColorStop(1, '#09222E');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        for (const p of gatesRef.current) {
          ctx.fillStyle = '#059669';
          ctx.fillRect(p.x, 0, 42, p.gapY - p.gapH / 2);
          ctx.fillRect(p.x, p.gapY + p.gapH / 2, 42, H - (p.gapY + p.gapH / 2));
          ctx.strokeStyle = '#34D399';
          ctx.lineWidth = 2;
          ctx.strokeRect(p.x, 0, 42, p.gapY - p.gapH / 2);
          ctx.strokeRect(p.x, p.gapY + p.gapH / 2, 42, H - (p.gapY + p.gapH / 2));
        }

        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(78, g.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (!runningRef.current && !deadRef.current) {
          ctx.fillStyle = '#ECFDF5';
          ctx.font = 'bold 14px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Tap or Press Space to Fly!', W / 2, H / 2 - 36);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [boundedScore, difficulty, mode, oppDone, oppFinished, settleOnlineMatch, syncOnline]);

  const myBoundedScore = boundedScore(score);

  return (
    <div className="w-full max-w-xs mx-auto space-y-2 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={myBoundedScore}
          oppScore={oppScoreRaw}
          myProgressLabel={dead ? 'Crashed' : `${score} gates`}
          oppProgressLabel={oppDone ? 'Crashed' : 'Flying'}
          waitingMessage={
            dead && !oppDone
              ? `Crashed after ${score} gates (${myBoundedScore} pts) — waiting for ${peerName || 'opponent'}...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          {dead ? `Crashed! Gates: ${score}` : `Gates Cleared: ${score}`}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              rngRef.current = createSeededRng(Date.now());
              gliderRef.current = { y: H / 2, vy: 0 };
              gatesRef.current = [];
              scoreRef.current = 0;
              runningRef.current = false;
              deadRef.current = false;
              settledRef.current = false;
              setScore(0);
              setDead(false);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry
          </button>
        )}
      </div>

      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        onPointerDown={pulseUp}
        className="w-full rounded-2xl border-2 border-emerald-500/35 shadow-2xl touch-none"
      />
    </div>
  );
};
