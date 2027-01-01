// Dedicated soft, slow, emotional female voice service for the NEXUS CHAT PRO Exit Confirmation popup.
// Plays once per popup appearance and stops immediately on popup close, Stay/Not Now, Exit, or unmount.

export const EXIT_POPUP_VOICE_SCRIPT =
  "Already leaving us? We'll miss you! Are you sure you want to leave?";

interface ExitVoiceClause {
  text: string;
  rate: number;
  pitch: number;
  volume: number;
  pauseAfterMs: number;
}

const EXIT_VOICE_CLAUSES: ExitVoiceClause[] = [
  {
    text: 'Already leaving us?',
    rate: 0.8,
    pitch: 1.04,
    volume: 0.86,
    pauseAfterMs: 260,
  },
  {
    text: "We'll miss you.",
    rate: 0.76,
    pitch: 0.92,
    volume: 0.82,
    pauseAfterMs: 320,
  },
  {
    text: 'Are you sure you want to leave?',
    rate: 0.82,
    pitch: 0.98,
    volume: 0.85,
    pauseAfterMs: 0,
  },
];

let activeSessionCounter = 0;
let activeTimers: number[] = [];
let activeAudioCtx: AudioContext | null = null;
let pendingUnlockCleanup: (() => void) | null = null;

function clearActiveTimers(): void {
  if (typeof window === 'undefined') return;
  for (const timerId of activeTimers) {
    window.clearTimeout(timerId);
  }
  activeTimers = [];
}

function closeActiveAudioCtx(): void {
  if (!activeAudioCtx) return;
  const ctx = activeAudioCtx;
  activeAudioCtx = null;
  try {
    void ctx.close().catch(() => {});
  } catch {
    // Ignore close errors
  }
}

function detachUnlockListeners(): void {
  if (pendingUnlockCleanup) {
    pendingUnlockCleanup();
    pendingUnlockCleanup = null;
  }
}

function pickSoftFemaleVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const naturalFemaleHints = [
    'microsoft aria',
    'microsoft jenny',
    'microsoft sonia',
    'microsoft libby',
    'microsoft zira',
    'google uk english female',
    'google us english',
    'samantha',
    'victoria',
    'karen',
    'moira',
    'tessa',
    'allison',
    'ava',
    'serena',
    'kate',
    'susan',
    'female',
    'woman',
    'natural',
    'neural',
    'wavenet',
  ];

  const maleHints = [
    'david',
    'mark',
    'george',
    'ryan',
    'guy',
    'daniel',
    'alex',
    'fred',
    'thomas',
    'james',
    'christopher',
    'eric',
    'male',
    'man',
  ];

  const scoreVoice = (voice: SpeechSynthesisVoice): number => {
    const name = `${voice.name} ${voice.voiceURI}`.toLowerCase();
    const lang = (voice.lang || '').toLowerCase();
    let score = 0;
    if (lang.startsWith('en-us') || lang.startsWith('en_us')) score += 26;
    else if (lang.startsWith('en-gb') || lang.startsWith('en_gb')) score += 24;
    else if (lang.startsWith('en')) score += 18;

    naturalFemaleHints.forEach((hint, idx) => {
      if (name.includes(hint)) {
        score += 90 - idx * 2;
      }
    });
    if (maleHints.some((hint) => name.includes(hint)) && !name.includes('female')) {
      score -= 100;
    }
    if (voice.localService) score += 4;
    return score;
  };

  return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || voices[0];
}

async function resolveVoicesWithTimeout(timeoutMs = 240): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const synth = window.speechSynthesis;
  const initial = synth.getVoices();
  if (initial.length > 0) return initial;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener('voiceschanged', handleVoicesChanged);
      resolve(synth.getVoices());
    };
    const handleVoicesChanged = () => {
      if (synth.getVoices().length > 0) finish();
    };
    synth.addEventListener('voiceschanged', handleVoicesChanged);
    const tid = window.setTimeout(finish, timeoutMs);
    activeTimers.push(tid);
  });
}

function playSoftMelancholicUnderlay(sessionId: number): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    closeActiveAudioCtx();
    const ctx = new AudioCtx();
    activeAudioCtx = ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 440, startOffset: 0.02, dur: 0.45, peak: 0.022 }, // A4
      { freq: 392, startOffset: 0.28, dur: 0.55, peak: 0.02 },  // G4
      { freq: 329.63, startOffset: 0.62, dur: 0.85, peak: 0.024 }, // E4 wistful drop
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.startOffset);

      gain.gain.setValueAtTime(0.0001, now + note.startOffset);
      gain.gain.linearRampToValueAtTime(note.peak, now + note.startOffset + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.startOffset + note.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.startOffset);
      osc.stop(now + note.startOffset + note.dur + 0.03);
    }

    const tid = window.setTimeout(() => {
      if (activeSessionCounter === sessionId && activeAudioCtx === ctx) {
        closeActiveAudioCtx();
      }
    }, 1750);
    activeTimers.push(tid);
  } catch {
    // Non-fatal if Web Audio blocked prior to interaction
  }
}

export function stopExitPopupSadVoice(): void {
  activeSessionCounter += 1;
  clearActiveTimers();
  detachUnlockListeners();
  closeActiveAudioCtx();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }
  }
}

export function triggerExitPopupSadVoice(options?: {
  onSpeakingChange?: (speaking: boolean) => void;
}): () => void {
  stopExitPopupSadVoice();
  const sessionId = activeSessionCounter;
  const notifySpeaking = (speaking: boolean) => {
    if (activeSessionCounter === sessionId) {
      options?.onSpeakingChange?.(speaking);
    }
  };

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    playSoftMelancholicUnderlay(sessionId);
    return () => {
      if (activeSessionCounter === sessionId) {
        stopExitPopupSadVoice();
      }
    };
  }

  let hasStartedSpeech = false;

  const speakClauses = async () => {
    if (activeSessionCounter !== sessionId) return;
    const synth = window.speechSynthesis;
    const voices = await resolveVoicesWithTimeout(220);
    if (activeSessionCounter !== sessionId) return;

    const chosenVoice = pickSoftFemaleVoice(voices);
    playSoftMelancholicUnderlay(sessionId);

    const runClause = (index: number) => {
      if (activeSessionCounter !== sessionId) {
        notifySpeaking(false);
        return;
      }
      if (index >= EXIT_VOICE_CLAUSES.length) {
        notifySpeaking(false);
        return;
      }

      const clause = EXIT_VOICE_CLAUSES[index];
      const utterance = new SpeechSynthesisUtterance(clause.text);
      utterance.lang = chosenVoice?.lang || 'en-US';
      if (chosenVoice) utterance.voice = chosenVoice;
      utterance.rate = clause.rate;
      utterance.pitch = clause.pitch;
      utterance.volume = clause.volume;

      let finished = false;
      const moveNext = () => {
        if (finished || activeSessionCounter !== sessionId) return;
        finished = true;
        if (index + 1 >= EXIT_VOICE_CLAUSES.length) {
          notifySpeaking(false);
          return;
        }
        const pauseTid = window.setTimeout(() => {
          runClause(index + 1);
        }, clause.pauseAfterMs);
        activeTimers.push(pauseTid);
      };

      utterance.onstart = () => {
        if (activeSessionCounter !== sessionId) return;
        hasStartedSpeech = true;
        detachUnlockListeners();
        notifySpeaking(true);
      };
      utterance.onend = () => {
        moveNext();
      };
      utterance.onerror = () => {
        if (activeSessionCounter === sessionId) {
          notifySpeaking(false);
        }
      };

      // Safety ceiling timer in case a browser swallows onend
      const safetyTid = window.setTimeout(moveNext, 3600);
      activeTimers.push(safetyTid);

      try {
        synth.speak(utterance);
      } catch {
        notifySpeaking(false);
      }
    };

    try {
      synth.cancel();
    } catch {
      // Non-fatal
    }
    runClause(0);

    // If mobile/Chrome blocked initial autoplay before user gesture, unlock once on first pointer/key interaction
    const fallbackUnlockTimer = window.setTimeout(() => {
      if (activeSessionCounter !== sessionId || hasStartedSpeech) return;
      const onFirstGesture = () => {
        if (activeSessionCounter !== sessionId || hasStartedSpeech) {
          detachUnlockListeners();
          return;
        }
        detachUnlockListeners();
        try {
          synth.cancel();
        } catch {
          // Ignore
        }
        runClause(0);
      };
      window.addEventListener('pointerdown', onFirstGesture, { capture: true, once: true });
      window.addEventListener('keydown', onFirstGesture, { capture: true, once: true });
      pendingUnlockCleanup = () => {
        window.removeEventListener('pointerdown', onFirstGesture, true);
        window.removeEventListener('keydown', onFirstGesture, true);
      };
    }, 360);
    activeTimers.push(fallbackUnlockTimer);
  };

  void speakClauses();

  return () => {
    if (activeSessionCounter === sessionId) {
      stopExitPopupSadVoice();
    }
  };
}
