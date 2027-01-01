import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { GameComponentProps } from './gameProps';
import { createSeededRng } from '../../utils/seededRandom';
import { playGameSfx } from '../../utils/gameAudio';

type CardColor = 'red' | 'blue' | 'green' | 'yellow' | 'wild';
type CardValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'SKIP' | 'REV' | '+2' | 'WILD' | '+4';

interface UnoCard {
  id: string;
  color: CardColor;
  value: CardValue;
}

const COLORS: Array<'red' | 'blue' | 'green' | 'yellow'> = ['red', 'blue', 'green', 'yellow'];

function buildDeck(seed?: number): UnoCard[] {
  const rng = createSeededRng(seed);
  const deck: UnoCard[] = [];
  let seq = 0;
  for (const color of COLORS) {
    for (const val of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'SKIP', 'REV', '+2'] as CardValue[]) {
      deck.push({ id: `u_${seq++}`, color, value: val });
      if (val !== '0') deck.push({ id: `u_${seq++}`, color, value: val });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ id: `u_${seq++}`, color: 'wild', value: 'WILD' });
    deck.push({ id: `u_${seq++}`, color: 'wild', value: '+4' });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const COLOR_STYLES: Record<CardColor, string> = {
  red: 'bg-gradient-to-br from-rose-500 to-rose-700 border-rose-300',
  blue: 'bg-gradient-to-br from-sky-500 to-blue-700 border-sky-300',
  green: 'bg-gradient-to-br from-emerald-500 to-green-700 border-emerald-300',
  yellow: 'bg-gradient-to-br from-amber-400 to-amber-600 border-amber-200 text-slate-900',
  wild: 'bg-gradient-to-br from-slate-800 via-purple-900 to-slate-900 border-amber-400',
};

export const UnoCardGame: React.FC<GameComponentProps> = ({
  mode,
  roomState,
  currentUid,
  peerUid,
  isOnlineHost,
  peerName,
  seed,
  onSyncState,
  onFinish,
}) => {
  const roomSeed = seed ?? roomState?.seed;
  const initState = (s?: number) => {
    const deck = buildDeck(s);
    const p1 = deck.splice(0, 7);
    const p2 = deck.splice(0, 7);
    const firstIdx = deck.findIndex((c) => c.color !== 'wild');
    const top = deck.splice(Math.max(0, firstIdx), 1)[0];
    return { deck, p1, p2, top, activeColor: top.color as 'red' | 'blue' | 'green' | 'yellow' };
  };

  const [state, setState] = useState(() => initState(roomSeed));
  const [turn, setTurn] = useState<'p1' | 'p2'>('p1');
  const [unoShouted, setUnoShouted] = useState(false);
  const [wildChooser, setWildChooser] = useState<UnoCard | null>(null);
  const [status, setStatus] = useState('Match color or symbol!');
  const doneRef = useRef(false);

  const oppUid = peerUid || Object.keys(roomState?.players || {}).find((p) => p !== currentUid) || '';
  const mySide: 'p1' | 'p2' = mode === 'online' ? (isOnlineHost ? 'p1' : 'p2') : 'p1';
  const myHand = mySide === 'p1' ? state.p1 : state.p2;
  const oppHandCount = mySide === 'p1' ? state.p2.length : state.p1.length;

  useEffect(() => {
    if (mode !== 'online' || !roomState?.boardState?.uno) return;
    const u = roomState.boardState.uno as typeof state & { turn: 'p1' | 'p2'; status: string };
    setState({
      deck: u.deck || [],
      p1: u.p1 || [],
      p2: u.p2 || [],
      top: u.top,
      activeColor: u.activeColor,
    });
    if (u.turn) setTurn(u.turn);
    if (u.status) setStatus(u.status);
  }, [mode, roomState?.boardState]);

  useEffect(() => {
    if (doneRef.current) return;
    if (state.p1.length === 0 || state.p2.length === 0) {
      doneRef.current = true;
      const winSide = state.p1.length === 0 ? 'p1' : 'p2';
      if (winSide === mySide) {
        playGameSfx('win');
        onFinish({
          outcome: 'win',
          score: 200,
          winnerUid: currentUid,
          scores: { [currentUid]: 200, ...(oppUid ? { [oppUid]: 40 } : {}) },
          summary: 'Nexus Uno Victory!',
        });
      } else {
        playGameSfx('lose');
        onFinish({
          outcome: 'loss',
          score: 40,
          winnerUid: oppUid || 'opponent',
          scores: { [currentUid]: 40, ...(oppUid ? { [oppUid]: 200 } : {}) },
          summary: 'Opponent emptied their hand first',
        });
      }
    }
  }, [state.p1.length, state.p2.length, mySide, currentUid, oppUid, onFinish]);

  const canPlay = (card: UnoCard) =>
    card.color === 'wild' || card.color === state.activeColor || card.value === state.top.value;

  const commitPlay = (side: 'p1' | 'p2', card: UnoCard, chosenColor?: 'red' | 'blue' | 'green' | 'yellow') => {
    const opp: 'p1' | 'p2' = side === 'p1' ? 'p2' : 'p1';
    let nextDeck = [...state.deck];
    if (nextDeck.length < 6) nextDeck = [...nextDeck, ...buildDeck()];

    let nextP1 = [...state.p1];
    let nextP2 = [...state.p2];
    if (side === 'p1') nextP1 = nextP1.filter((c) => c.id !== card.id);
    else nextP2 = nextP2.filter((c) => c.id !== card.id);

    // UNO penalty check if forgot to call UNO when dropping to 1 card
    if (side === mySide && (side === 'p1' ? nextP1 : nextP2).length === 1 && !unoShouted) {
      // keep forgiving on UI, auto-remind
      setStatus('Shout UNO! Next time tap UNO before dropping to 1 card!');
    }

    let nextTurn: 'p1' | 'p2' = opp;
    let nextStatus = `${side === 'p1' ? 'P1' : 'P2'} played ${card.value}`;
    if (card.value === '+2') {
      const drawn = nextDeck.splice(0, 2);
      if (opp === 'p1') nextP1.push(...drawn);
      else nextP2.push(...drawn);
      nextTurn = side;
      nextStatus = `${opp.toUpperCase()} drew +2! Play again!`;
    } else if (card.value === '+4') {
      const drawn = nextDeck.splice(0, 4);
      if (opp === 'p1') nextP1.push(...drawn);
      else nextP2.push(...drawn);
      nextTurn = side;
      nextStatus = `${opp.toUpperCase()} drew +4!`;
    } else if (card.value === 'SKIP' || card.value === 'REV') {
      nextTurn = side;
      nextStatus = `${opp.toUpperCase()} skipped! Play again!`;
    }

    const nextActiveColor = chosenColor || (card.color === 'wild' ? 'green' : card.color);
    const nextState = { deck: nextDeck, p1: nextP1, p2: nextP2, top: card, activeColor: nextActiveColor };
    playGameSfx('flip');
    setState(nextState);
    setTurn(nextTurn);
    setStatus(nextStatus);
    setUnoShouted(false);

    if (mode === 'online' && onSyncState) {
      const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
      void onSyncState(
        { uno: { ...nextState, turn: nextTurn, status: nextStatus } },
        nextTurn === mySide ? currentUid : otherUid
      );
    }
  };

  const drawCard = (side: 'p1' | 'p2') => {
    if (turn !== side) return;
    const opp: 'p1' | 'p2' = side === 'p1' ? 'p2' : 'p1';
    let nextDeck = [...state.deck];
    if (nextDeck.length < 2) nextDeck = [...nextDeck, ...buildDeck()];
    const drawn = nextDeck.splice(0, 1);
    const nextP1 = side === 'p1' ? [...state.p1, ...drawn] : state.p1;
    const nextP2 = side === 'p2' ? [...state.p2, ...drawn] : state.p2;
    const nextState = { ...state, deck: nextDeck, p1: nextP1, p2: nextP2 };
    playGameSfx('click');
    setState(nextState);
    setTurn(opp);
    setStatus(`${side.toUpperCase()} drew 1 card.`);
    if (mode === 'online' && onSyncState) {
      const otherUid = Object.keys(roomState?.players || {}).find((p) => p !== currentUid);
      void onSyncState({ uno: { ...nextState, turn: opp, status: `${side.toUpperCase()} drew` } }, otherUid);
    }
  };

  // Bot turn
  useEffect(() => {
    if (mode !== 'bot' || turn !== 'p2' || state.p1.length === 0 || state.p2.length === 0) return;
    const t = window.setTimeout(() => {
      const playable = state.p2.filter(canPlay);
      if (playable.length === 0) {
        drawCard('p2');
      } else {
        const chosen = playable[0];
        const colorCounts: Record<'red' | 'blue' | 'green' | 'yellow', number> = {
          red: 0,
          blue: 0,
          green: 0,
          yellow: 0,
        };
        state.p2.forEach((c) => {
          if (c.color !== 'wild') colorCounts[c.color]++;
        });
        const bestCol = (Object.keys(colorCounts) as Array<'red' | 'blue' | 'green' | 'yellow'>).sort(
          (a, b) => colorCounts[b] - colorCounts[a]
        )[0];
        commitPlay('p2', chosen, bestCol);
      }
    }, 650);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, turn, state.p2.length, state.top.id]);

  return (
    <div className="w-full max-w-md mx-auto space-y-3 py-2">
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#182229] border border-[#2A3942] text-xs">
        <span className="font-semibold text-emerald-300 truncate">{status}</span>
        {mode !== 'online' && (
          <button
            type="button"
            onClick={() => {
              doneRef.current = false;
              setState(initState());
              setTurn('p1');
              setStatus('New deck dealt!');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#202C33] text-slate-200 font-semibold shrink-0 ml-2"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Deal
          </button>
        )}
      </div>

      {/* Table Top Pile & Opponent Info */}
      <div className="p-4 rounded-2xl bg-[#0B141A] border border-emerald-500/25 flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] text-slate-400">
            {mode === 'bot' ? 'Nexus Uno Bot' : peerName || 'Opponent'}
          </p>
          <p className="text-lg font-black text-white">{oppHandCount} cards</p>
          <p className="text-[11px] font-semibold text-amber-300 mt-1">
            {turn === mySide ? 'Your Turn' : 'Opponent Turn...'}
          </p>
        </div>

        {/* Active Discard Card */}
        <div className="flex items-center gap-3">
          <div
            className={`w-20 h-28 rounded-2xl border-2 flex flex-col items-center justify-center shadow-xl ${
              COLOR_STYLES[state.top.color]
            }`}
          >
            <span className="text-xl font-black">{state.top.value}</span>
            <span className="text-[10px] uppercase font-bold mt-1 px-1.5 py-0.5 rounded bg-black/30 text-white">
              {state.activeColor}
            </span>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={turn !== mySide}
              onClick={() => drawCard(mySide)}
              className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-white/15 text-xs font-bold text-white disabled:opacity-40"
            >
              Draw +1
            </button>
            <button
              type="button"
              onClick={() => {
                setUnoShouted(true);
                playGameSfx('score');
                setStatus('UNO Called!');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-black border ${
                unoShouted
                  ? 'bg-amber-400 text-slate-900 border-amber-200'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
              }`}
            >
              UNO!
            </button>
          </div>
        </div>
      </div>

      {/* Wild Color Picker */}
      {wildChooser && (
        <div className="p-3 rounded-2xl bg-[#182229] border border-amber-400/50 space-y-2">
          <p className="text-xs font-bold text-amber-300">Pick Active Color for {wildChooser.value}:</p>
          <div className="grid grid-cols-4 gap-2">
            {COLORS.map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => {
                  const card = wildChooser;
                  setWildChooser(null);
                  commitPlay(mySide, card, col);
                }}
                className={`py-2 rounded-xl text-xs font-black uppercase border ${COLOR_STYLES[col]}`}
              >
                {col}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Player Hand */}
      <div className="flex flex-wrap gap-2 justify-center p-2 rounded-2xl bg-[#182229] border border-[#2A3942]">
        {myHand.map((card) => {
          const valid = turn === mySide && canPlay(card);
          return (
            <button
              key={card.id}
              type="button"
              disabled={!valid}
              onClick={() => {
                if (!valid) return;
                if (card.color === 'wild') setWildChooser(card);
                else commitPlay(mySide, card);
              }}
              className={`w-14 h-20 rounded-xl border-2 flex flex-col items-center justify-center font-black transition-transform ${
                COLOR_STYLES[card.color]
              } ${valid ? 'hover:-translate-y-1 shadow-lg ring-1 ring-white/40' : 'opacity-45'}`}
            >
              <span className="text-sm">{card.value}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
