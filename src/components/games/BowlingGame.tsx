import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';
import { RollingNumber } from '../../motion/motionPrimitives';

export const BowlingGame: React.FC<GameComponentProps> = ({
  mode,
  roomState,
  currentUid,
  currentName,
  peerUid,
  peerName,
  isOnlineHost,
  onSyncState,
  onFinish,
}) => {
  const [frame, setFrame] = useState(1);
  const [rollNum, setRollNum] = useState<1 | 2>(1);
  const [pinsStanding, setPinsStanding] = useState<boolean[]>(Array(10).fill(true));
  const [aimX, setAimX] = useState(0); // -40 .. +40
  const [spin, setSpin] = useState(0); // -25 .. +25
  const [scores, setScores] = useState<[number, number]>([0, 0]);
  const [turn, setTurn] = useState<1 | 2>(1);
  const [log, setLog] = useState('Frame 1 · Aim lane & curve, then Bowl!');
  const doneRef = useRef(false);

  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const mySide: 1 | 2 = mode === 'online' ? (isOnlineHost ? 1 : 2) : 1;
  const isTurnedDuel = mode === 'online' || mode === 'bot' || mode === 'pass_and_play';

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState?.bowling) return;
    const rb = roomState.boardState.bowling as {
      frame?: number;
      rollNum?: 1 | 2;
      pinsStanding?: boolean[];
      scores?: [number, number];
      turn?: 1 | 2;
      log?: string;
    };
    if (typeof rb.frame === 'number') setFrame(rb.frame);
    if (rb.rollNum === 1 || rb.rollNum === 2) setRollNum(rb.rollNum);
    if (Array.isArray(rb.pinsStanding)) setPinsStanding(rb.pinsStanding);
    if (Array.isArray(rb.scores) && rb.scores.length === 2) setScores([rb.scores[0], rb.scores[1]]);
    if (rb.turn === 1 || rb.turn === 2) setTurn(rb.turn);
    if (rb.log) setLog(rb.log);
  }, [mode, roomState?.boardState]);

  const finishMatch = (finalScores: [number, number]) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const myS = finalScores[mySide - 1];
    const oppS = finalScores[mySide === 1 ? 1 : 0];
    const outcome = !isTurnedDuel
      ? myS >= 75
        ? 'win'
        : 'draw'
      : myS > oppS
        ? 'win'
        : myS < oppS
          ? 'loss'
          : 'draw';
    playGameSfx(outcome === 'loss' ? 'lose' : 'win');
    onFinish({
      outcome,
      score: Math.min(300, myS),
      winnerUid:
        mode === 'online'
          ? outcome === 'draw'
            ? 'draw'
            : outcome === 'win'
              ? currentUid
              : oppUid || 'opponent'
          : undefined,
      scores:
        mode === 'online'
          ? {
              [currentUid]: Math.min(300, myS),
              ...(oppUid ? { [oppUid]: Math.min(300, oppS) } : {}),
            }
          : undefined,
      summary: isTurnedDuel
        ? `10-Frame Final: ${myS} vs ${oppS}`
        : `10-Frame Pro Bowling Final: ${myS} pts!`,
    });
  };

  const commitTurnStep = (
    actingSide: 1 | 2,
    useAim: number,
    useSpin: number
  ) => {
    if (doneRef.current) return;
    const laneCenterOffset = Math.abs(useAim + useSpin * 0.45);
    const accuracy = Math.max(0, 1 - laneCenterOffset / 55);
    const hitChance = 0.28 + accuracy * 0.72;

    const nextPins = [...pinsStanding];
    let knockedNow = 0;
    for (let i = 0; i < 10; i++) {
      if (nextPins[i] && Math.random() < hitChance) {
        nextPins[i] = false;
        knockedNow++;
      }
    }

    const standingLeft = nextPins.filter(Boolean).length;
    const bonus = rollNum === 1 && standingLeft === 0 ? 5 : 0;
    const nextScores: [number, number] =
      actingSide === 1
        ? [scores[0] + knockedNow + bonus, scores[1]]
        : [scores[0], scores[1] + knockedNow + bonus];

    playGameSfx(standingLeft === 0 ? 'win' : knockedNow > 0 ? 'hit' : 'move');

    let nextFrame = frame;
    let nextRoll: 1 | 2 = 1;
    let resetPins = nextPins;
    let nextTurn: 1 | 2 = actingSide;
    let nextLog = log;
    let matchComplete = false;

    if (standingLeft === 0 && rollNum === 1) {
      nextLog = `P${actingSide} STRIKE! +${knockedNow + 5} pts!`;
      resetPins = Array(10).fill(true);
      if (isTurnedDuel && actingSide === 1) {
        nextTurn = 2;
      } else if (frame >= 10) {
        matchComplete = true;
      } else {
        nextFrame = frame + 1;
        nextTurn = 1;
      }
    } else if (rollNum === 1) {
      nextRoll = 2;
      nextLog = `Knocked ${knockedNow} pins! Roll 2 for the Spare!`;
    } else {
      nextLog =
        standingLeft === 0
          ? `P${actingSide} SPARE! Cleared all pins!`
          : `Frame ${frame}: knocked ${knockedNow} more.`;
      resetPins = Array(10).fill(true);
      if (isTurnedDuel && actingSide === 1) {
        nextTurn = 2;
      } else if (frame >= 10) {
        matchComplete = true;
      } else {
        nextFrame = frame + 1;
        nextTurn = 1;
      }
    }

    setScores(nextScores);
    setFrame(nextFrame);
    setRollNum(nextRoll);
    setPinsStanding(resetPins);
    setTurn(nextTurn);
    setLog(nextLog);

    if (mode === 'online' && onSyncState) {
      const nextTurnUid = nextTurn === mySide ? currentUid : oppUid;
      void onSyncState(
        {
          bowling: {
            frame: nextFrame,
            rollNum: nextRoll,
            pinsStanding: resetPins,
            scores: nextScores,
            turn: nextTurn,
            log: nextLog,
          },
          scores: {
            [currentUid]: nextScores[mySide - 1],
            ...(oppUid ? { [oppUid]: nextScores[mySide === 1 ? 1 : 0] } : {}),
          },
        },
        nextTurnUid
      );
    }

    if (matchComplete) {
      finishMatch(nextScores);
    }
  };

  // Bot auto roll
  useEffect(() => {
    if (mode !== 'bot' || turn !== 2 || doneRef.current) return;
    const t = window.setTimeout(() => {
      const botAim = Math.round((Math.random() - 0.5) * 24);
      const botSpin = Math.round((Math.random() - 0.5) * 14);
      commitTurnStep(2, botAim, botSpin);
    }, 700);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, turn, rollNum, frame]);

  const pinRows = [
    [6, 7, 8, 9],
    [3, 4, 5],
    [1, 2],
    [0],
  ];

  const myScore = scores[mySide - 1];
  const oppScore = scores[mySide === 1 ? 1 : 0];
  const canBowl =
    !doneRef.current &&
    (mode === 'solo' || mode === 'pass_and_play' || (mode === 'bot' && turn === 1) || (mode === 'online' && turn === mySide));

  return (
    <div className="w-full max-w-sm mx-auto space-y-3 py-2">
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-bold text-emerald-300 tabular-nums">
          Frame {frame}/10 · Score: <RollingNumber value={myScore} />
          {isTurnedDuel && (
            <span className="text-amber-300 ml-2">
              vs <RollingNumber value={oppScore} />
            </span>
          )}
        </span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              setFrame(1);
              setRollNum(1);
              setPinsStanding(Array(10).fill(true));
              setScores([0, 0]);
              setTurn(1);
              setLog('Frame 1 · Fresh lane!');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      {isTurnedDuel && (
        <div className="px-3 py-1.5 rounded-xl bg-[#0B141A] border border-emerald-500/25 flex items-center justify-between text-[11px]">
          <span className="text-emerald-300 font-semibold truncate">{currentName || 'You'}</span>
          <span className="font-bold text-sky-300">
            {turn === mySide ? 'Your Turn' : mode === 'bot' ? 'Bot Rolling...' : `${peerName || 'Opponent'}'s Turn`}
          </span>
          <span className="text-amber-300 font-semibold truncate">
            {mode === 'bot' ? 'Bot' : peerName || 'P2'}
          </span>
        </div>
      )}

      <p className="text-xs text-center text-amber-300 font-semibold">{log}</p>

      {/* Alley & Pins Visual */}
      <div className="p-4 rounded-2xl bg-gradient-to-b from-[#1F152B] via-[#2B1F16] to-[#3B2A1E] border border-amber-500/30 space-y-3">
        <div className="space-y-2 py-2">
          {pinRows.map((row, rIdx) => (
            <div key={rIdx} className="flex items-center justify-center gap-3">
              {row.map((pinIdx) => (
                <div
                  key={pinIdx}
                  className={`w-6 h-8 rounded-full border-2 flex items-center justify-center text-[10px] font-black transition-all ${
                    pinsStanding[pinIdx]
                      ? 'bg-white border-rose-500 text-rose-600 shadow'
                      : 'bg-white/10 border-white/10 text-transparent scale-75 opacity-25'
                  }`}
                >
                  ●
                </div>
              ))}
            </div>
          ))}
        </div>

        {/* Ball Alignment Track */}
        <div className="relative h-8 rounded-xl bg-black/30 flex items-center justify-center">
          <div
            className="w-7 h-7 rounded-full bg-gradient-to-br from-purple-400 to-indigo-700 border-2 border-white shadow-lg transition-transform"
            style={{ transform: `translateX(${aimX * 1.6}px)` }}
          />
        </div>
      </div>

      <div className="space-y-2 px-1">
        <div>
          <label className="text-[11px] text-slate-400">Aim Position ({aimX})</label>
          <input
            type="range"
            min={-40}
            max={40}
            value={aimX}
            disabled={!canBowl}
            onChange={(e) => setAimX(Number(e.target.value))}
            className="w-full accent-emerald-500"
          />
        </div>
        <div>
          <label className="text-[11px] text-slate-400">Hook Curve ({spin})</label>
          <input
            type="range"
            min={-25}
            max={25}
            value={spin}
            disabled={!canBowl}
            onChange={(e) => setSpin(Number(e.target.value))}
            className="w-full accent-purple-500"
          />
        </div>
      </div>

      <button
        type="button"
        disabled={!canBowl}
        onClick={() => commitTurnStep(isTurnedDuel ? turn : 1, aimX, spin)}
        className="w-full py-3 rounded-2xl bg-gradient-to-r from-purple-500 to-emerald-500 text-white font-black text-sm shadow-lg disabled:opacity-45"
      >
        🎳 {canBowl ? `Bowl Roll #${rollNum}` : 'Waiting for Opponent...'}
      </button>
    </div>
  );
};
