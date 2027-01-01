import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { createSeededRng } from '../../utils/seededRandom';
import { OnlineVersusHud } from './OnlineVersusHud';

const GRID = 16;

export const SnakeGame: React.FC<GameComponentProps> = ({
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

  const [snake, setSnake] = useState<Array<[number, number]>>([
    [8, 8],
    [8, 9],
    [8, 10],
  ]);
  const [food, setFood] = useState<[number, number]>([4, 4]);
  const [score, setScore] = useState(0);
  const [dead, setDead] = useState(false);

  const snakeRef = useRef(snake);
  const foodRef = useRef(food);
  const scoreRef = useRef(0);
  const dirRef = useRef<[number, number]>([0, -1]);
  const nextDirRef = useRef<[number, number]>([0, -1]);
  const doneRef = useRef(false);
  const settledRef = useRef(false);
  const lastSyncRef = useRef(0);

  snakeRef.current = snake;
  foodRef.current = food;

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
      if (!force && now - lastSyncRef.current < 850) return;
      lastSyncRef.current = now;
      const capped = Math.min(5000, val);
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
        summary: `Snake Duel: You ${myFinal} vs ${peerNameRef.current || 'Opponent'} ${oppFinal}`,
      });
    },
    [currentUid]
  );

  useEffect(() => {
    if (mode !== 'online' || !dead || settledRef.current) return;
    if (oppDone) {
      const myF = Math.min(5000, scoreRef.current);
      const oppF = oppFinished
        ? Math.min(5000, oppFinished.score)
        : Math.min(5000, oppScoreRef.current);
      settleOnlineMatch(myF, oppF);
    }
  }, [dead, mode, oppDone, oppFinished, settleOnlineMatch]);

  const setDir = useCallback((dx: number, dy: number) => {
    const [cx, cy] = dirRef.current;
    if (cx + dx === 0 && cy + dy === 0) return;
    nextDirRef.current = [dx, dy];
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'w') {
        e.preventDefault();
        setDir(0, -1);
      }
      if (e.key === 'ArrowDown' || e.key === 's') {
        e.preventDefault();
        setDir(0, 1);
      }
      if (e.key === 'ArrowLeft' || e.key === 'a') {
        e.preventDefault();
        setDir(-1, 0);
      }
      if (e.key === 'ArrowRight' || e.key === 'd') {
        e.preventDefault();
        setDir(1, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setDir]);

  useEffect(() => {
    if (dead) return;
    const ms = difficulty === 'easy' ? 190 : difficulty === 'hard' ? 105 : 145;
    const id = window.setInterval(() => {
      if (doneRef.current) return;
      dirRef.current = nextDirRef.current;
      const prev = snakeRef.current;
      const [hx, hy] = prev[0];
      const nx = hx + dirRef.current[0];
      const ny = hy + dirRef.current[1];

      const hitWall = nx < 0 || nx >= GRID || ny < 0 || ny >= GRID;
      const hitSelf = prev.some(([sx, sy]) => sx === nx && sy === ny);
      if (hitWall || hitSelf) {
        doneRef.current = true;
        setDead(true);
        const capped = Math.min(5000, scoreRef.current);
        playGameSfx('lose');
        if (mode === 'online') {
          syncOnline(capped, false, true);
          if (oppDone) {
            const oppF = oppFinished
              ? Math.min(5000, oppFinished.score)
              : Math.min(5000, oppScoreRef.current);
            settleOnlineMatch(capped, oppF);
          }
        } else {
          onFinishRef.current({
            outcome: capped >= 80 ? 'win' : 'loss',
            score: capped,
            summary: `Snake length ${prev.length} (${capped} pts)`,
          });
        }
        return;
      }

      const curFood = foodRef.current;
      const ate = nx === curFood[0] && ny === curFood[1];
      const nextSnake: Array<[number, number]> = [[nx, ny], ...prev];
      if (!ate) {
        nextSnake.pop();
      } else {
        playGameSfx('score');
        const nextScore = Math.min(5000, scoreRef.current + 10);
        scoreRef.current = nextScore;
        setScore(nextScore);
        let fx = Math.floor(rngRef.current() * GRID);
        let fy = Math.floor(rngRef.current() * GRID);
        let guard = 0;
        while (nextSnake.some(([sx, sy]) => sx === fx && sy === fy) && guard < 300) {
          fx = Math.floor(rngRef.current() * GRID);
          fy = Math.floor(rngRef.current() * GRID);
          guard++;
        }
        setFood([fx, fy]);
        syncOnline(nextScore, true);
      }
      snakeRef.current = nextSnake;
      setSnake(nextSnake);
    }, ms);
    return () => window.clearInterval(id);
  }, [dead, difficulty, mode, oppDone, oppFinished, settleOnlineMatch, syncOnline]);

  return (
    <div className="w-full max-w-sm mx-auto space-y-2.5 py-1">
      {mode === 'online' && (
        <OnlineVersusHud
          currentName={currentName}
          peerName={peerName}
          myScore={score}
          oppScore={oppScoreRaw}
          myProgressLabel={dead ? 'Crashed' : `Len ${snake.length}`}
          oppProgressLabel={oppDone ? 'Crashed' : 'Alive'}
          waitingMessage={
            dead && !oppDone
              ? `Your snake crashed at ${score} pts — waiting for ${peerName || 'opponent'}...`
              : null
          }
        />
      )}

      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          {dead ? `Game Over · Score: ${score}` : `Score: ${score} · Length: ${snake.length}`}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              rngRef.current = createSeededRng(Date.now());
              doneRef.current = false;
              settledRef.current = false;
              scoreRef.current = 0;
              dirRef.current = [0, -1];
              nextDirRef.current = [0, -1];
              const initSnake: Array<[number, number]> = [
                [8, 8],
                [8, 9],
                [8, 10],
              ];
              snakeRef.current = initSnake;
              setSnake(initSnake);
              setFood([4, 4]);
              setScore(0);
              setDead(false);
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restart
          </button>
        )}
      </div>

      <div className="w-full aspect-square grid grid-cols-16 grid-rows-16 gap-0.5 p-2 rounded-2xl bg-[#0B141A] border border-emerald-500/30">
        {Array.from({ length: GRID * GRID }, (_, idx) => {
          const x = idx % GRID;
          const y = Math.floor(idx / GRID);
          const isHead = snake[0][0] === x && snake[0][1] === y;
          const isBody = !isHead && snake.some(([sx, sy]) => sx === x && sy === y);
          const isFood = food[0] === x && food[1] === y;
          return (
            <div
              key={idx}
              className={`rounded-[3px] ${
                isHead
                  ? 'bg-emerald-300'
                  : isBody
                    ? 'bg-emerald-500'
                    : isFood
                      ? 'bg-rose-500 rounded-full animate-pulse'
                      : 'bg-[#121D24]'
              }`}
            />
          );
        })}
      </div>

      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => setDir(-1, 0)}
          className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex justify-center"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setDir(0, -1)}
          className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex justify-center"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setDir(0, 1)}
          className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex justify-center"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setDir(1, 0)}
          className="py-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-white flex justify-center"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
