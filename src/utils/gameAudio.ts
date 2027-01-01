export type GameSfxType =
  | 'click'
  | 'move'
  | 'hit'
  | 'score'
  | 'flip'
  | 'slice'
  | 'win'
  | 'lose'
  | 'error';

const MUTE_KEY = 'nexus_games_sfx_muted_v1';

let sharedAudioCtx: AudioContext | null = null;

export function isGameSfxMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setGameSfxMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playGameSfx(type: GameSfxType): void {
  if (isGameSfxMuted()) return;
  const ctx = getAudioCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const tone = (
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    oscType: OscillatorType = 'sine',
    gainPeak = 0.09,
    delaySec = 0
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = oscType;
    const t0 = now + delaySec;
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + durationSec);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + durationSec + 0.02);
  };

  switch (type) {
    case 'click':
      tone(540, 420, 0.05, 'triangle', 0.05);
      break;
    case 'move':
      tone(340, 480, 0.07, 'sine', 0.06);
      break;
    case 'hit':
      tone(210, 75, 0.09, 'triangle', 0.11);
      break;
    case 'flip':
      tone(420, 680, 0.08, 'sine', 0.055);
      break;
    case 'slice':
      tone(880, 320, 0.08, 'sawtooth', 0.05);
      break;
    case 'score':
      tone(523.25, 659.25, 0.09, 'triangle', 0.08, 0);
      tone(659.25, 783.99, 0.12, 'triangle', 0.09, 0.08);
      break;
    case 'win':
      tone(523.25, 523.25, 0.11, 'triangle', 0.09, 0);
      tone(659.25, 659.25, 0.11, 'triangle', 0.09, 0.1);
      tone(783.99, 1046.5, 0.24, 'triangle', 0.11, 0.2);
      break;
    case 'lose':
    case 'error':
      tone(280, 140, 0.18, 'sawtooth', 0.06, 0);
      break;
  }
}
