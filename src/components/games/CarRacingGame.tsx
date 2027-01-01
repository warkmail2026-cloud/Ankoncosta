import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { createSeededRng } from '../../utils/seededRandom';
import { OnlineVersusHud } from './OnlineVersusHud';

const W = 280;
const H = 380;
const LANES = [42, 108, 174, 240];

interface TrafficCar {
  lane: number;
  y: number;
  color: string;
  isBoost?: boolean;
}

export const CarRacingGame: React.FC<GameComponentProps> = ({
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
  const playerLaneRef = useRef(1);
  const carsRef = useRef<TrafficCar[]>([]);
  const speedRef = useRef(difficulty === 'easy' ? 3.2 : difficulty === 'hard' ? 5.2 : 4.2);
  const scoreRef = useRef(0);
  const aliveRef = useRef(true);
  const settledRef = useRef(false);
  const lastSyncRef = useRef(0);
  const stripeRef = useRef(0);

  const [score, setScore] = useState(0);
  const [crashed, setCrashed] = useState(false);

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

  const syncOnline = useCallback(
    (val: number, alive: boolean, force = false) => {
      if (mode !== 'online' || !onPatchRef.current) return;
      const now = Date.now();
      if (!force && now - lastSyncRef.current < 900) return;
      lastSyncRef.current = now;
      const capped = Math.min(25000, val);
      const patch: Record<string, unknown> = {
        scores: { [currentUid]: capped },
        alive: { [currentUid]: alive },
      };
      if (!alive) {
        patch.finishedBy = { [currentUid]: { score: capped } };
      }
      void onPatchRef.current(patch, undefined, capped);
    },
    [currentUid, mode]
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
        summary: `Turbo Highway Duel: You ${myFinal} vs ${peerNameRef.current || 'Opponent'} ${oppFinal}`,
      });
    },
    [currentUid]
  );

  useEffect(() => {
    if (mode !== 'online' || !crashed || settledRef.current) return;
    if (oppDone) {
      const myF = Math.min(25000, scoreRef.current);
      const oppF = oppFinished
        ? Math.min(25000, oppFinished.score)
        : Math.min(25000, oppScoreRef.current);
      settleOnlineMatch(myF, oppF);
    }
  }, [crashed, mode, oppDone, oppFinished, settleOnlineMatch]);

  const steer = useCallback((delta: -1 | 1) => {
    if (!aliveRef.current) return;
    playerLaneRef.current = Math.max(0, Math.min(3, playerLaneRef.current + delta));
    playGameSfx('click');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') steer(-1);
      if (e.key === 'ArrowRight' || e.key === 'd') steer(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steer]);

  useEffect(() => {
    let raf = 0;
    let tickCount = 0;

    const loop = () => {
      if (aliveRef.current) {
        tickCount++;
        stripeRef.current = (stripeRef.current + speedRef.current) % 40;
        if (tickCount % 32 === 0) {
          const lane = Math.floor(rngRef.current() * 4);
          const isBoost = rngRef.current() < 0.18;
          carsRef.current.push({
            lane,
            y: -45,
            isBoost,
            color: isBoost ? '#FACC15' : ['#EF4444', '#38BDF8', '#A855F7', '#F97316'][lane],
          });
          speedRef.current = Math.min(8.5, speedRef.current + 0.04);
        }

        const pLane = playerLaneRef.current;
        const nextCars: TrafficCar[] = [];
        for (const car of carsRef.current) {
          car.y += speedRef.current;
          if (car.lane === pLane && car.y > H - 96 && car.y < H - 30) {
            if (car.isBoost) {
              scoreRef.current = Math.min(25000, scoreRef.current + 25);
              setScore(scoreRef.current);
              playGameSfx('score');
              syncOnline(scoreRef.current, true);
              continue;
            } else {
              aliveRef.current = false;
              setCrashed(true);
              const capped = Math.min(25000, scoreRef.current);
              if (mode === 'online') {
                playGameSfx('lose');
                syncOnline(capped, false, true);
                if (oppDone) {
                  const oppF = oppFinished
                    ? Math.min(25000, oppFinished.score)
                    : Math.min(25000, oppScoreRef.current);
                  settleOnlineMatch(capped, oppF);
                }
              } else {
                playGameSfx('lose');
                onFinishRef.current({
                  outcome: capped >= 120 ? 'win' : 'loss',
                  score: capped,
                  summary: `Turbo Highway Score: ${capped}`,
                });
              }
              break;
            }
          }
          if (car.y < H + 50) {
            nextCars.push(car);
          } else if (!car.isBoost) {
            scoreRef.current = Math.min(25000, scoreRef.current + 5);
            setScore(scoreRef.current);
            syncOnline(scoreRef.current, true);
          }
        }
        carsRef.current = nextCars;
      }

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#111827';
        ctx.fillRect(0, 0, W, H);

        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2;
        ctx.setLineDash([18, 22]);
        ctx.lineDashOffset = -stripeRef.current;
        for (const x of [75, 141, 207]) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        for (const car of carsRef.current) {
          const cx = LANES[car.lane];
          if (car.isBoost) {
            ctx.fillStyle = '#FACC15';
            ctx.beginPath();
            ctx.arc(cx, car.y, 12, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = car.color;
            ctx.beginPath();
            ctx.roundRect(cx - 17, car.y - 24, 34, 48, 8);
            ctx.fill();
          }
        }

        const px = LANES[playerLaneRef.current];
        ctx.fillStyle = '#10B981';
        ctx.beginPath();
        ctx.roundRect(px - 17, H - 78, 34, 48, 8);
        ctx.fill();
        ctx.fillStyle = '#064E3B';
        ctx.fillRect(px - 11, H - 64, 22, 16);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode, oppDone, oppFinished, settleOnlineMatch, syncOnline]);

  return (
    <div className="w-full max-w-xs mx-auto space-y-2 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={score}
          oppScore={oppScoreRaw}
          myProgressLabel={crashed ? 'Crashed' : 'Racing'}
          oppProgressLabel={oppDone ? 'Crashed' : 'Racing'}
          waitingMessage={
            crashed && !oppDone
              ? `You crashed at ${score} pts — waiting for ${peerName || 'opponent'} to finish...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          {crashed ? `Crashed! Score: ${score}` : `Score: ${score}`}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              rngRef.current = createSeededRng(Date.now());
              carsRef.current = [];
              scoreRef.current = 0;
              speedRef.current = difficulty === 'easy' ? 3.2 : difficulty === 'hard' ? 5.2 : 4.2;
              playerLaneRef.current = 1;
              aliveRef.current = true;
              settledRef.current = false;
              setScore(0);
              setCrashed(false);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restart
          </button>
        )}
      </div>

      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        onClick={(e) => {
          const r = canvasRef.current?.getBoundingClientRect();
          if (!r) return;
          const x = e.clientX - r.left;
          steer(x < r.width / 2 ? -1 : 1);
        }}
        className="w-full rounded-2xl border-2 border-emerald-500/35 shadow-2xl"
      />

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => steer(-1)}
          className="py-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex items-center justify-center gap-1 font-bold text-xs"
        >
          <ArrowLeft className="w-4 h-4" /> Left
        </button>
        <button
          type="button"
          onClick={() => steer(1)}
          className="py-3 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex items-center justify-center gap-1 font-bold text-xs"
        >
          Right <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
