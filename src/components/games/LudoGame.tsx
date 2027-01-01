import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { playGameSfx } from '../../utils/gameAudio';

// Simplified authentic 2-Player Cross-Track Ludo (Emerald P1 vs Gold P2, 4 tokens each, steps -1 = home, 0..31 = track, 32 = finish!)
const TRACK_LEN = 32;
const GOAL_STEP = 32;
const SAFE_SPOTS = [0, 8, 16, 24];

export const LudoGame: React.FC<GameComponentProps> = ({
  mode,
  roomState,
  currentUid,
  isOnlineHost,
  peerName,
  onSyncState,
  onFinish,
}) => {
  const [tokens, setTokens] = useState<{ p1: number[]; p2: number[] }>({
    p1: [-1, -1, -1, -1],
    p2: [-1, -1, -1, -1],
  });
  const [turn, setTurn] = useState<'p1' | 'p2'>('p1');
  const [dice, setDice] = useState<number | null>(null);
  const [log, setLog] = useState<string>('Roll the dice to begin!');
  const doneRef = useRef(false);

  const mySide: 'p1' | 'p2' = mode === 'online' ? (isOnlineHost ? 'p1' : 'p2') : 'p1';

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState) return;
    const rt = roomState.boardState.tokens as { p1: number[]; p2: number[] } | undefined;
    const tr = roomState.boardState.turn as 'p1' | 'p2' | undefined;
    const rd = roomState.boardState.dice as number | null | undefined;
    const rl = roomState.boardState.log as string | undefined;
    if (rt?.p1 && rt?.p2) setTokens(rt);
    if (tr) setTurn(tr);
    if (rd !== undefined) setDice(rd);
    if (rl) setLog(rl);
  }, [mode, roomState?.boardState]);

  const winner = useMemo(() => {
    if (tokens.p1.every((v) => v >= GOAL_STEP)) return 'p1';
    if (tokens.p2.every((v) => v >= GOAL_STEP)) return 'p2';
    return null;
  }, [tokens]);

  useEffect(() => {
    if (!winner || doneRef.current) return;
    doneRef.current = true;
    const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
    if (winner === mySide || mode === 'pass_and_play') {
      playGameSfx('win');
      onFinish({
        outcome: 'win',
        score: 100,
        winnerUid: currentUid,
        scores: { [currentUid]: 100, ...(otherUid ? { [otherUid]: 35 } : {}) },
        summary: `${winner.toUpperCase()} brought all 4 tokens home!`,
      });
    } else {
      playGameSfx('lose');
      onFinish({
        outcome: 'loss',
        score: 35,
        winnerUid: otherUid || 'opponent',
        scores: { [currentUid]: 35, ...(otherUid ? { [otherUid]: 100 } : {}) },
        summary: mode === 'online' ? `${peerName || 'Opponent'} finished first in Ludo` : 'Bot finished first in Ludo',
      });
    }
  }, [winner, mySide, mode, currentUid, peerName, roomState?.players, onFinish]);

  const canMoveToken = (pos: number, roll: number): boolean => {
    if (pos >= GOAL_STEP) return false;
    if (pos === -1) return roll === 6;
    return pos + roll <= GOAL_STEP;
  };

  const toGlobalPos = (side: 'p1' | 'p2', step: number): number => {
    if (step < 0 || step >= GOAL_STEP) return -1;
    return (side === 'p1' ? step : step + 16) % TRACK_LEN;
  };

  const syncOnline = (nextTokens: { p1: number[]; p2: number[] }, nextTurn: 'p1' | 'p2', nextDice: number | null, nextLog: string) => {
    if (mode === 'online' && onSyncState) {
      const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
      void onSyncState(
        { tokens: nextTokens, turn: nextTurn, dice: nextDice, log: nextLog },
        nextTurn === mySide ? currentUid : otherUid
      );
    }
  };

  const executeMove = (side: 'p1' | 'p2', tokenIdx: number, rollVal: number) => {
    const opp: 'p1' | 'p2' = side === 'p1' ? 'p2' : 'p1';
    const nextTokens = { p1: [...tokens.p1], p2: [...tokens.p2] };
    const cur = nextTokens[side][tokenIdx];
    const nextStep = cur === -1 ? 0 : cur + rollVal;
    nextTokens[side][tokenIdx] = nextStep;

    let captured = false;
    const gPos = toGlobalPos(side, nextStep);
    if (gPos >= 0 && !SAFE_SPOTS.includes(gPos)) {
      nextTokens[opp] = nextTokens[opp].map((opStep) => {
        if (toGlobalPos(opp, opStep) === gPos) {
          captured = true;
          return -1;
        }
        return opStep;
      });
    }

    const bonus = rollVal === 6 || captured || nextStep === GOAL_STEP;
    const nextTurn: 'p1' | 'p2' = bonus ? side : opp;
    const nextLog = captured
      ? `${side.toUpperCase()} captured opponent! Bonus roll!`
      : nextStep === GOAL_STEP
        ? `${side.toUpperCase()} token reached Home! Bonus roll!`
        : rollVal === 6
          ? `${side.toUpperCase()} rolled 6! Roll again.`
          : `${opp.toUpperCase()}'s turn`;

    playGameSfx(captured || nextStep === GOAL_STEP ? 'score' : 'move');
    setTokens(nextTokens);
    setDice(null);
    setTurn(nextTurn);
    setLog(nextLog);
    syncOnline(nextTokens, nextTurn, null, nextLog);
  };

  const rollDice = () => {
    if (winner || dice !== null) return;
    if (mode === 'bot' && turn !== 'p1') return;
    if (mode === 'online' && turn !== mySide) return;

    const val = 1 + Math.floor(Math.random() * 6);
    playGameSfx('flip');
    const movable = tokens[turn].some((pos) => canMoveToken(pos, val));
    if (!movable) {
      const opp: 'p1' | 'p2' = turn === 'p1' ? 'p2' : 'p1';
      const msg = `${turn.toUpperCase()} rolled ${val} — no valid moves.`;
      setDice(null);
      setTurn(opp);
      setLog(msg);
      syncOnline(tokens, opp, null, msg);
      return;
    }
    setDice(val);
    setLog(`${turn.toUpperCase()} rolled ${val} — tap a highlighted token!`);
    syncOnline(tokens, turn, val, `${turn.toUpperCase()} rolled ${val}`);
  };

  // Bot turn handler
  useEffect(() => {
    if (mode !== 'bot' || winner || turn !== 'p2') return;
    const t = window.setTimeout(() => {
      if (dice === null) {
        const val = 1 + Math.floor(Math.random() * 6);
        const idxs = tokens.p2.map((pos, i) => (canMoveToken(pos, val) ? i : -1)).filter((i) => i >= 0);
        if (!idxs.length) {
          setTurn('p1');
          setLog(`Bot rolled ${val} — passed to you.`);
        } else {
          setDice(val);
          // prefer exiting home or advancing furthest
          const bestIdx = idxs.sort((a, b) => tokens.p2[b] - tokens.p2[a])[0];
          executeMove('p2', bestIdx, val);
        }
      }
    }, 550);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, winner, turn, dice]);

  const reset = () => {
    doneRef.current = false;
    const fresh = { p1: [-1, -1, -1, -1], p2: [-1, -1, -1, -1] };
    setTokens(fresh);
    setTurn('p1');
    setDice(null);
    setLog('Game reset! Roll the dice.');
    syncOnline(fresh, 'p1', null, 'Game reset!');
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-3 py-2">
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300 truncate">{log}</span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold shrink-0 ml-2"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      {/* Circular Ring Track + Home Finish Visualization */}
      <div className="p-3 rounded-2xl bg-[#0B141A] border border-emerald-500/25 space-y-3">
        <div className="grid grid-cols-8 gap-1">
          {Array.from({ length: TRACK_LEN }, (_, gIdx) => {
            const p1Here = tokens.p1.filter((s) => toGlobalPos('p1', s) === gIdx).length;
            const p2Here = tokens.p2.filter((s) => toGlobalPos('p2', s) === gIdx).length;
            const isSafe = SAFE_SPOTS.includes(gIdx);
            return (
              <div
                key={gIdx}
                className={`h-8 rounded-lg flex items-center justify-center text-[10px] font-bold border ${
                  isSafe
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#182229] border-[#2A3942] text-slate-500'
                }`}
              >
                {p1Here > 0 && (
                  <span className="w-4 h-4 rounded-full bg-emerald-400 text-[#052E1E] flex items-center justify-center text-[9px] font-black">
                    {p1Here > 1 ? p1Here : '★'}
                  </span>
                )}
                {p2Here > 0 && (
                  <span className="w-4 h-4 rounded-full bg-amber-400 text-[#052E1E] flex items-center justify-center text-[9px] font-black ml-0.5">
                    {p2Here > 1 ? p2Here : '●'}
                  </span>
                )}
                {p1Here === 0 && p2Here === 0 && (isSafe ? '★' : gIdx + 1)}
              </div>
            );
          })}
        </div>

        {/* Token Controls */}
        <div className="grid grid-cols-2 gap-2.5">
          {(['p1', 'p2'] as const).map((side) => {
            const isMineTurn = turn === side && (mode !== 'online' || side === mySide);
            return (
              <div
                key={side}
                className={`p-2.5 rounded-xl border ${
                  turn === side
                    ? side === 'p1'
                      ? 'bg-emerald-500/12 border-emerald-400'
                      : 'bg-amber-500/12 border-amber-400'
                    : 'bg-[#182229] border-[#2A3942]'
                }`}
              >
                <p className="text-[11px] font-bold text-slate-200 mb-1.5">
                  {side === 'p1' ? 'Emerald (P1)' : mode === 'bot' ? 'Gold Bot (P2)' : peerName || 'Gold (P2)'}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {tokens[side].map((step, i) => {
                    const playable = isMineTurn && dice !== null && canMoveToken(step, dice);
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={!playable}
                        onClick={() => playable && dice !== null && executeMove(side, i, dice)}
                        className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all ${
                          playable
                            ? 'bg-emerald-500 text-[#052E1E] ring-2 ring-white animate-pulse'
                            : step >= GOAL_STEP
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-[#0B141A] text-slate-300 border border-white/10'
                        }`}
                      >
                        #{i + 1}: {step === -1 ? 'Base' : step >= GOAL_STEP ? 'Goal' : `${step}/32`}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={rollDice}
          disabled={Boolean(winner || dice !== null || (mode === 'bot' && turn !== 'p1') || (mode === 'online' && turn !== mySide))}
          className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 disabled:opacity-45 text-[#052E1E] font-black text-sm inline-flex items-center justify-center gap-2 shadow-lg"
        >
          <Dices className="w-5 h-5" />
          <span>{dice !== null ? `Rolled ${dice} — Select Token Above` : 'Roll Dice'}</span>
        </button>
      </div>
    </div>
  );
};
