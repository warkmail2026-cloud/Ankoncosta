import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { createSeededRng } from '../../utils/seededRandom';
import { OnlineVersusHud } from './OnlineVersusHud';

const W = 320;
const H = 360;

interface FlyingItem {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  isBomb: boolean;
  emoji: string;
  sliced: boolean;
}

const FRUITS = ['🍉', '🍊', '🍋', '🍎', '🥝', '🍓', '🍍'];

export const FruitSliceGame: React.FC<GameComponentProps> = ({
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
  const itemsRef = useRef<FlyingItem[]>([]);
  const trailRef = useRef<Array<{ x: number; y: number }>>([]);
  const pointerDownRef = useRef(false);
  const scoreRef = useRef(0);
  const livesRef = useRef(3);
  const aliveRef = useRef(true);
  const settledRef = useRef(false);
  const lastSyncRef = useRef(0);

  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [dead, setDead] = useState(false);

  const oppUid =
    peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const oppScoreRaw = Number(
    (roomState?.boardState?.scores as Record<string, number> | undefined)?.[oppUid] || 0
  );
  const oppLivesLeft = (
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

  const syncOnline = useCallback(
    (val: number, curLives: number, alive: boolean, force = false) => {
      if (mode !== 'online' || !onPatchRef.current) return;
      const now = Date.now();
      if (!force && now - lastSyncRef.current < 850) return;
      lastSyncRef.current = now;
      const capped = Math.min(10000, val);
      const patch: Record<string, unknown> = {
        scores: { [currentUid]: capped },
        progress: { [currentUid]: Math.max(0, curLives) },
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
        summary: `Fruit Slice Duel: You ${myFinal} vs ${peerNameRef.current || 'Opponent'} ${oppFinal}`,
      });
    },
    [currentUid]
  );

  useEffect(() => {
    if (mode !== 'online' || !dead || settledRef.current) return;
    if (oppDone) {
      const myF = Math.min(10000, scoreRef.current);
      const oppF = oppFinished
        ? Math.min(10000, oppFinished.score)
        : Math.min(10000, oppScoreRef.current);
      settleOnlineMatch(myF, oppF);
    }
  }, [dead, mode, oppDone, oppFinished, settleOnlineMatch]);

  useEffect(() => {
    let raf = 0;
    let frame = 0;

    const tick = () => {
      if (aliveRef.current) {
        frame++;
        if (frame % 48 === 0) {
          const count = 1 + Math.floor(rngRef.current() * 2);
          for (let i = 0; i < count; i++) {
            const isBomb = rngRef.current() < 0.2;
            itemsRef.current.push({
              x: 45 + rngRef.current() * (W - 90),
              y: H + 20,
              vx: (rngRef.current() - 0.5) * 3.4,
              vy: -(9.5 + rngRef.current() * 2.5),
              r: 20,
              isBomb,
              emoji: isBomb ? '💣' : FRUITS[Math.floor(rngRef.current() * FRUITS.length)],
              sliced: false,
            });
          }
        }

        const next: FlyingItem[] = [];
        for (const it of itemsRef.current) {
          it.x += it.vx;
          it.y += it.vy;
          it.vy += 0.22;
          if (!it.sliced && it.y < H + 40) next.push(it);
        }
        itemsRef.current = next;
      }

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#1C140D';
        ctx.fillRect(0, 0, W, H);

        for (const it of itemsRef.current) {
          ctx.font = '28px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(it.emoji, it.x, it.y);
        }

        if (trailRef.current.length > 1) {
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(trailRef.current[0].x, trailRef.current[0].y);
          for (let i = 1; i < trailRef.current.length; i++) {
            ctx.lineTo(trailRef.current[i].x, trailRef.current[i].y);
          }
          ctx.stroke();
          trailRef.current = trailRef.current.slice(-6);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const swipeAt = (clientX: number, clientY: number) => {
    if (!aliveRef.current) return;
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r) return;
    const x = ((clientX - r.left) / r.width) * W;
    const y = ((clientY - r.top) / r.height) * H;
    trailRef.current.push({ x, y });

    for (const it of itemsRef.current) {
      if (it.sliced) continue;
      if (Math.hypot(x - it.x, y - it.y) <= it.r + 10) {
        it.sliced = true;
        if (it.isBomb) {
          playGameSfx('error');
          livesRef.current -= 1;
          setLives(livesRef.current);
          if (livesRef.current <= 0) {
            aliveRef.current = false;
            setDead(true);
            const capped = Math.min(10000, scoreRef.current);
            if (mode === 'online') {
              playGameSfx('lose');
              syncOnline(capped, 0, false, true);
              if (oppDone) {
                const oppF = oppFinished
                  ? Math.min(10000, oppFinished.score)
                  : Math.min(10000, oppScoreRef.current);
                settleOnlineMatch(capped, oppF);
              }
            } else {
              playGameSfx('lose');
              onFinishRef.current({
                outcome: capped >= 80 ? 'win' : 'loss',
                score: capped,
                summary: `Fruit Slicing Score: ${capped}`,
              });
            }
          } else {
            syncOnline(scoreRef.current, livesRef.current, true, true);
          }
        } else {
          playGameSfx('slice');
          scoreRef.current = Math.min(10000, scoreRef.current + 10);
          setScore(scoreRef.current);
          syncOnline(scoreRef.current, livesRef.current, true);
        }
      }
    }
  };

  return (
    <div className="w-full max-w-xs mx-auto space-y-2 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={score}
          oppScore={oppScoreRaw}
          myProgressLabel={dead ? 'Done' : `${lives} lives`}
          oppProgressLabel={
            oppDone
              ? 'Done'
              : oppLivesLeft !== undefined
                ? `${oppLivesLeft} lives`
                : 'Slicing'
          }
          waitingMessage={
            dead && !oppDone
              ? `Out of lives at ${score} pts — waiting for ${peerName || 'opponent'}...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          Score: {score} · Lives: {'❤️'.repeat(Math.max(0, lives))}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              rngRef.current = createSeededRng(Date.now());
              itemsRef.current = [];
              scoreRef.current = 0;
              livesRef.current = 3;
              aliveRef.current = true;
              settledRef.current = false;
              setDead(false);
              setScore(0);
              setLives(3);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      <p className="text-[11px] text-center text-amber-300">
        Swipe across flying fruits — avoid 💣 bombs!
      </p>

      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        onPointerDown={(e) => {
          pointerDownRef.current = true;
          swipeAt(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerDownRef.current) swipeAt(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          pointerDownRef.current = false;
          trailRef.current = [];
        }}
        className="w-full rounded-2xl border-2 border-lime-500/35 shadow-2xl touch-none"
      />
    </div>
  );
};
