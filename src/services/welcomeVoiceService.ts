import {
  ExperienceCenterConfig,
  SystemConfig,
  UserExperiencePrefs,
  VoiceGenderOption,
  VoiceLangCode,
} from '../types';

const WELCOME_VOICE_SESSION_KEY = 'cwf_welcome_voice_played_session';

let hasTriggeredWelcomeInMemory = false;
let hasTriggeredGoodbyeInMemory = false;
let pendingUnlockCleanup: (() => void) | null = null;
let activeVoiceAudio: HTMLAudioElement | null = null;
let activeUtteranceRef: SpeechSynthesisUtterance | null = null;
let welcomeVoicePlaybackInFlight = false;
let cachedVoices: SpeechSynthesisVoice[] = [];
let voiceWarmupRegistered = false;

function refreshVoiceCache(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    if (list && list.length > 0) {
      cachedVoices = list;
    }
    if (!voiceWarmupRegistered) {
      voiceWarmupRegistered = true;
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        try {
          const updated = window.speechSynthesis.getVoices();
          if (updated && updated.length > 0) {
            cachedVoices = updated;
          }
        } catch {
          // ignore
        }
      });
    }
  } catch {
    // ignore
  }
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshVoiceCache();
}

function logVoiceInfo(message: string, detail?: Record<string, unknown>): void {
  if (detail) {
    console.info(`[WelcomeVoice] ${message}`, detail);
  } else {
    console.info(`[WelcomeVoice] ${message}`);
  }
}

function logVoiceWarn(message: string, detail?: unknown): void {
  if (detail !== undefined) {
    console.warn(`[WelcomeVoice] ${message}`, detail);
  } else {
    console.warn(`[WelcomeVoice] ${message}`);
  }
}

function logVoiceError(message: string, err: unknown): void {
  console.error(`[WelcomeVoice] ${message}`, err instanceof Error ? err.message : err);
}

function isBgAudioActivelyPlaying(bgAudio?: HTMLAudioElement | null): boolean {
  try {
    if (!bgAudio) return false;
    // Explicitly verify bgAudioRef.current?.paused so welcome/goodbye audio never conflicts with bg music
    if (bgAudio.paused === false && !bgAudio.ended) {
      return true;
    }
    return false;
  } catch (err) {
    logVoiceWarn('Failed checking background audio paused state:', err);
    return false;
  }
}

function isSafeAudioUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('/')
  );
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function interpolateVoiceScript(template: string, displayName?: string): string {
  const safeName = (displayName || '').trim() || 'friend';
  return String(template || '')
    .replace(/\{name\}|\{\{name\}\}/gi, safeName)
    .trim();
}

const FEMALE_VOICE_HINTS = [
  'female',
  'woman',
  'samantha',
  'victoria',
  'karen',
  'moira',
  'tessa',
  'fiona',
  'veena',
  'zira',
  'aria',
  'jenny',
  'natasha',
  'sonia',
  'libby',
  'tanisha',
  'nabanita',
  'kalpana',
  'heera',
  'siri',
  'google us english',
  'google uk english female',
];

const MALE_VOICE_HINTS = [
  'male',
  'man',
  'daniel',
  'alex',
  'david',
  'mark',
  'guy',
  'ryan',
  'george',
  'oliver',
  'rishi',
  'pradeep',
  'bashkar',
  'google uk english male',
];

const NATURAL_QUALITY_HINTS = [
  'natural',
  'neural',
  'online',
  'enhanced',
  'premium',
  'google',
  'aria',
  'jenny',
  'ava',
  'emma',
  'samantha',
  'sonia',
  'libby',
  'nabanita',
  'tanisha',
  'siri',
];

function scoreVoiceQualityAndGender(
  voice: SpeechSynthesisVoice,
  gender: VoiceGenderOption
): number {
  const name = voice.name.toLowerCase();
  let score = 0;

  if (NATURAL_QUALITY_HINTS.some((h) => name.includes(h))) {
    score += 4;
  }
  if (!voice.localService) {
    // Cloud/neural voices in Chrome & Edge generally sound much smoother
    score += 2;
  }

  if (gender === 'female') {
    if (FEMALE_VOICE_HINTS.some((h) => name.includes(h))) score += 3;
    if (MALE_VOICE_HINTS.some((h) => name.includes(h))) score -= 3;
  } else {
    if (MALE_VOICE_HINTS.some((h) => name.includes(h))) score += 3;
    if (FEMALE_VOICE_HINTS.some((h) => name.includes(h))) score -= 3;
  }
  return score;
}

export function pickVoiceForLangAndGender(
  synth: SpeechSynthesis,
  lang: string,
  gender: VoiceGenderOption = 'female'
): { voice: SpeechSynthesisVoice | null; matchedGender: boolean } {
  try {
    const liveVoices = synth.getVoices();
    const voices = liveVoices && liveVoices.length > 0 ? liveVoices : refreshVoiceCache();
    if (!voices || voices.length === 0) return { voice: null, matchedGender: false };

    const normalized = (lang || 'en-US').trim().toLowerCase();
    const prefix = normalized.split('-')[0];

    const exactMatches = voices.filter((v) => v.lang.toLowerCase() === normalized);
    const prefixMatches = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    const pool =
      exactMatches.length > 0 ? exactMatches : prefixMatches.length > 0 ? prefixMatches : voices;

    const sorted = [...pool].sort(
      (a, b) => scoreVoiceQualityAndGender(b, gender) - scoreVoiceQualityAndGender(a, gender)
    );
    const best = sorted[0] || voices.find((v) => v.default) || voices[0] || null;
    const bestName = best?.name.toLowerCase() || '';
    const matchedGender =
      gender === 'female'
        ? FEMALE_VOICE_HINTS.some((h) => bestName.includes(h))
        : MALE_VOICE_HINTS.some((h) => bestName.includes(h));
    return { voice: best, matchedGender };
  } catch (err) {
    logVoiceWarn('Voice selection lookup failed:', err);
    return { voice: null, matchedGender: false };
  }
}

export function playWarmWelcomeChime(volume = 0.28): void {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const gainLevel = clamp(volume, 0.04, 0.35);

    const playTone = (freq: number, startOffset: number, dur: number, peak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peak, now + startOffset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    playTone(523.25, 0, 0.24, gainLevel * 0.65); // C5
    playTone(659.25, 0.09, 0.28, gainLevel * 0.75); // E5
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore audio context restriction on locked browser tabs
  }
}

async function waitForVoices(synth: SpeechSynthesis): Promise<void> {
  try {
    if (synth.getVoices().length > 0) return;
    await new Promise<void>((resolve) => {
      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        try {
          synth.removeEventListener?.('voiceschanged', finish);
        } catch {
          // ignore
        }
        resolve();
      };
      try {
        synth.addEventListener?.('voiceschanged', finish);
      } catch {
        // ignore
      }
      window.setTimeout(finish, 800);
    });
  } catch (err) {
    logVoiceWarn('waitForVoices failed:', err);
  }
}

export async function speakTextWithVoice(params: {
  text: string;
  lang?: VoiceLangCode | string;
  gender?: VoiceGenderOption;
  rate?: number;
  pitch?: number;
  volume?: number;
  immediate?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
}): Promise<boolean> {
  const cleanText = String(params.text || '').trim();
  if (!cleanText || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    logVoiceWarn('Speech synthesis skipped (empty text or unsupported runtime).');
    return false;
  }
  try {
    const synth = window.speechSynthesis;
    try {
      if (synth.paused) {
        synth.resume();
      }
      if (synth.speaking || synth.pending) {
        synth.cancel();
      }
    } catch (cancelErr) {
      logVoiceWarn('speechSynthesis pre-reset warning:', cancelErr);
    }

    // Never await inside immediate user-gesture playback (await breaks Chrome/Safari activation)
    if (!params.immediate && synth.getVoices().length === 0 && cachedVoices.length === 0) {
      await waitForVoices(synth);
    }

    const gender: VoiceGenderOption = params.gender === 'male' ? 'male' : 'female';
    const lang = String(params.lang || 'en-US').trim() || 'en-US';
    const { voice, matchedGender } = pickVoiceForLangAndGender(synth, lang, gender);

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = lang;
    utterance.rate = clamp(typeof params.rate === 'number' ? params.rate : 0.97, 0.65, 1.8);
    // Slight pitch calibration when OS only supplies one default voice for the locale
    const defaultGenderPitch = matchedGender ? 1.03 : gender === 'male' ? 0.88 : 1.08;
    utterance.pitch = clamp(
      typeof params.pitch === 'number' ? params.pitch : defaultGenderPitch,
      0.6,
      1.6
    );
    utterance.volume = clamp(typeof params.volume === 'number' ? params.volume : 0.88, 0, 1);
    if (voice) {
      utterance.voice = voice;
    }

    // Keep strong reference so Android/Chromium GC cannot drop utterance handlers mid-speech
    activeUtteranceRef = utterance;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const settle = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(watchdogTimer);
        resolve(ok);
      };

      const watchdogTimer = window.setTimeout(() => {
        // Cold Android TTS engines may take up to ~1s before raising onstart
        if (synth.speaking || synth.pending) {
          settle(true);
        } else {
          if (activeUtteranceRef === utterance) {
            activeUtteranceRef = null;
          }
          settle(false);
        }
      }, 1150);

      utterance.onstart = () => {
        logVoiceInfo('TTS utterance started', { lang, gender, voice: voice?.name || 'default' });
        playWarmWelcomeChime(utterance.volume * 0.25);
        params.onStart?.();
        settle(true);
      };

      utterance.onend = () => {
        if (activeUtteranceRef === utterance) {
          activeUtteranceRef = null;
        }
        settle(true);
        params.onEnd?.();
      };

      utterance.onerror = (evt) => {
        const errCode = (evt as SpeechSynthesisErrorEvent | undefined)?.error || '';
        logVoiceWarn('TTS utterance playback error event:', errCode || evt);
        if (activeUtteranceRef === utterance) {
          activeUtteranceRef = null;
        }
        if (errCode === 'not-allowed' || errCode === 'audio-busy' || errCode === 'synthesis-failed') {
          settle(false);
        } else {
          settle(false);
        }
        params.onEnd?.();
      };

      try {
        synth.speak(utterance);
        if (synth.paused) {
          synth.resume();
        }
      } catch (speakErr) {
        if (activeUtteranceRef === utterance) {
          activeUtteranceRef = null;
        }
        logVoiceError('speechSynthesis.speak threw an error', speakErr);
        params.onEnd?.();
        settle(false);
      }
    });
  } catch (err) {
    logVoiceError('Failed to initialize speechSynthesis utterance', err);
    return false;
  }
}

async function playVoiceAudioOrTts(params: {
  mode: 'tts' | 'url';
  text: string;
  url: string;
  lang: string;
  gender: VoiceGenderOption;
  rate?: number;
  pitch?: number;
  volume: number;
  immediate?: boolean;
  displayName?: string;
  bgAudioEl?: HTMLAudioElement | null;
  onFinish?: () => void;
}): Promise<boolean> {
  try {
    if (isBgAudioActivelyPlaying(params.bgAudioEl)) {
      logVoiceInfo('Skipping voice playback because background audio is actively playing (paused=false).');
      params.onFinish?.();
      return false;
    }

    const volume = clamp(params.volume, 0, 1);

    if (params.mode === 'url') {
      const url = String(params.url || '').trim();
      if (!isSafeAudioUrl(url)) {
        logVoiceWarn('Rejected unsafe or empty audio URL for voice track.');
        params.onFinish?.();
        return false;
      }
      stopWelcomeVoicePreview();
      let audio: HTMLAudioElement;
      try {
        audio = new Audio(url);
        audio.preload = 'auto';
        audio.volume = volume;
      } catch (initErr) {
        logVoiceError('Failed to initialize Audio element for voice URL', initErr);
        params.onFinish?.();
        return false;
      }

      activeVoiceAudio = audio;
      const cleanupAudioRef = () => {
        if (activeVoiceAudio === audio) {
          activeVoiceAudio = null;
        }
        params.onFinish?.();
      };
      audio.onended = cleanupAudioRef;
      audio.onerror = (evt) => {
        logVoiceWarn('Voice Audio element error event:', evt);
        cleanupAudioRef();
      };

      try {
        // Double-check bgAudioRef state right before play() in case playback began asynchronously
        if (isBgAudioActivelyPlaying(params.bgAudioEl)) {
          logVoiceInfo('Aborting audio track play: background music started playing.');
          cleanupAudioRef();
          return false;
        }
        await audio.play();
        logVoiceInfo('Custom voice audio URL playback started');
        return true;
      } catch (playErr) {
        logVoiceWarn('Audio track playback blocked or failed (autoplay policy or decode issue):', playErr);
        cleanupAudioRef();
        return false;
      }
    }

    const spoken = interpolateVoiceScript(params.text, params.displayName);
    if (!spoken) {
      params.onFinish?.();
      return false;
    }

    stopWelcomeVoicePreview();
    return await speakTextWithVoice({
      text: spoken,
      lang: params.lang,
      gender: params.gender,
      rate: params.rate,
      pitch: params.pitch,
      volume,
      immediate: params.immediate,
      onEnd: params.onFinish,
    });
  } catch (err) {
    logVoiceError('Unexpected error inside playVoiceAudioOrTts', err);
    params.onFinish?.();
    return false;
  }
}

export function stopWelcomeVoicePreview(): void {
  if (activeVoiceAudio) {
    try {
      activeVoiceAudio.onended = null;
      activeVoiceAudio.onerror = null;
      activeVoiceAudio.pause();
      activeVoiceAudio.currentTime = 0;
      activeVoiceAudio.src = '';
    } catch (err) {
      logVoiceWarn('Error stopping activeVoiceAudio:', err);
    }
    activeVoiceAudio = null;
  }
  activeUtteranceRef = null;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch (err) {
      logVoiceWarn('Error cancelling speechSynthesis:', err);
    }
  }
}

export function hasPlayedWelcomeVoiceThisLaunch(): boolean {
  if (hasTriggeredWelcomeInMemory) return true;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(WELCOME_VOICE_SESSION_KEY) === '1';
    }
  } catch {
    // ignore storage restriction
  }
  return false;
}

function markWelcomeVoicePlayedThisLaunch(): void {
  hasTriggeredWelcomeInMemory = true;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(WELCOME_VOICE_SESSION_KEY, '1');
    }
  } catch {
    // ignore storage restriction
  }
}

export function triggerWelcomeVoiceOnce(
  systemConfig: SystemConfig,
  options?: {
    displayName?: string;
    experienceConfig?: ExperienceCenterConfig;
    userPrefs?: UserExperiencePrefs;
    bgAudioEl?: HTMLAudioElement | null;
  }
): void {
  try {
    const expCfg = options?.experienceConfig;
    const userPrefs = options?.userPrefs;
    const bgAudioEl = options?.bgAudioEl;

    // Prevent concurrent duplicate audio tracks from initializing simultaneously across rapid re-renders
    if (welcomeVoicePlaybackInFlight) {
      logVoiceInfo('Welcome voice initialization already in flight; skipping duplicate trigger.');
      return;
    }

    // Respect both Admin toggle and User opt-out toggle
    const adminEnabled =
      systemConfig.welcomeVoiceEnabled !== false &&
      (expCfg !== undefined ? expCfg.welcomeVoiceEnabled !== false : true);
    if (!adminEnabled) return;
    if (userPrefs && userPrefs.welcomeVoiceEnabled === false) return;
    if (hasPlayedWelcomeVoiceThisLaunch()) return;

    // Explicit background music conflict guard
    if (isBgAudioActivelyPlaying(bgAudioEl)) {
      logVoiceInfo('Skipped welcome voice because bgAudioRef is actively playing (paused=false).');
      return;
    }

    const mode =
      expCfg?.welcomeVoiceMode === 'url' || systemConfig.welcomeVoiceMode === 'url'
        ? 'url'
        : 'tts';
    const url = (expCfg?.welcomeVoiceUrl || systemConfig.welcomeVoiceUrl || '').trim();
    const rawText =
      (expCfg?.welcomeVoiceText || systemConfig.welcomeVoiceText || '').trim() ||
      'Welcome back to NEXUS CHAT PRO, {name}! Everything is ready.';
    const lang =
      userPrefs?.voiceLang || expCfg?.welcomeVoiceLang || systemConfig.welcomeVoiceLang || 'en-US';
    const gender: VoiceGenderOption =
      userPrefs?.voiceGender || expCfg?.welcomeVoiceGender || 'female';
    const volume =
      typeof expCfg?.welcomeVoiceVolume === 'number'
        ? expCfg.welcomeVoiceVolume
        : typeof systemConfig.welcomeVoiceVolume === 'number'
          ? systemConfig.welcomeVoiceVolume
          : 0.88;

    const hasPayload = mode === 'url' ? isSafeAudioUrl(url) : Boolean(rawText);
    if (!hasPayload) {
      logVoiceWarn('No valid welcome voice payload configured.');
      return;
    }

    welcomeVoicePlaybackInFlight = true;

    if (pendingUnlockCleanup) {
      pendingUnlockCleanup();
      pendingUnlockCleanup = null;
    }

    const runPlayback = async (immediate = false): Promise<boolean> => {
      try {
        return await playVoiceAudioOrTts({
          mode,
          text: rawText,
          url,
          lang,
          gender,
          rate: systemConfig.welcomeVoiceRate,
          pitch: systemConfig.welcomeVoicePitch,
          volume,
          immediate,
          displayName: options?.displayName,
          bgAudioEl,
          onFinish: () => {
            welcomeVoicePlaybackInFlight = false;
          },
        });
      } catch (err) {
        welcomeVoicePlaybackInFlight = false;
        logVoiceError('runPlayback unexpected exception', err);
        return false;
      }
    };

    void runPlayback(false).then((started) => {
      if (started) {
        markWelcomeVoicePlayedThisLaunch();
        return;
      }
      welcomeVoicePlaybackInFlight = false;

      if (typeof window === 'undefined' || isBgAudioActivelyPlaying(bgAudioEl)) {
        return;
      }

      logVoiceInfo('Deferring welcome voice until first user gesture due to autoplay policy.');
      const handleGesture = () => {
        if (pendingUnlockCleanup) {
          pendingUnlockCleanup();
          pendingUnlockCleanup = null;
        }
        if (
          hasPlayedWelcomeVoiceThisLaunch() ||
          welcomeVoicePlaybackInFlight ||
          isBgAudioActivelyPlaying(bgAudioEl)
        ) {
          logVoiceInfo('Gesture fallback skipped (already played, active, or background music playing).');
          return;
        }
        welcomeVoicePlaybackInFlight = true;
        void runPlayback(true).then((gestureStarted) => {
          if (gestureStarted) {
            markWelcomeVoicePlayedThisLaunch();
          } else {
            welcomeVoicePlaybackInFlight = false;
          }
        });
      };
      window.addEventListener('pointerdown', handleGesture, { once: true, passive: true });
      window.addEventListener('touchstart', handleGesture, { once: true, passive: true });
      window.addEventListener('keydown', handleGesture, { once: true, passive: true });
      pendingUnlockCleanup = () => {
        window.removeEventListener('pointerdown', handleGesture);
        window.removeEventListener('touchstart', handleGesture);
        window.removeEventListener('keydown', handleGesture);
      };
    });
  } catch (err) {
    welcomeVoicePlaybackInFlight = false;
    logVoiceError('triggerWelcomeVoiceOnce failed unexpectedly', err);
  }
}

export function triggerGoodbyeVoice(options?: {
  displayName?: string;
  experienceConfig?: ExperienceCenterConfig;
  userPrefs?: UserExperiencePrefs;
  bgAudioEl?: HTMLAudioElement | null;
}): void {
  try {
    const expCfg = options?.experienceConfig;
    const userPrefs = options?.userPrefs;
    if (expCfg && !expCfg.goodbyeVoiceEnabled) return;
    if (userPrefs && userPrefs.goodbyeVoiceEnabled === false) return;
    if (hasTriggeredGoodbyeInMemory) return;

    if (isBgAudioActivelyPlaying(options?.bgAudioEl)) {
      logVoiceInfo('Skipped goodbye voice because bgAudioRef is actively playing (paused=false).');
      return;
    }

    const mode = expCfg?.goodbyeVoiceMode === 'url' ? 'url' : 'tts';
    const url = (expCfg?.goodbyeVoiceUrl || '').trim();
    const text =
      (expCfg?.goodbyeVoiceText || '').trim() ||
      'Goodbye, {name}. See you soon on NEXUS CHAT PRO!';
    if (mode === 'url' && !isSafeAudioUrl(url)) return;
    if (mode === 'tts' && !text) return;

    hasTriggeredGoodbyeInMemory = true;
    window.setTimeout(() => {
      hasTriggeredGoodbyeInMemory = false;
    }, 4000);

    void playVoiceAudioOrTts({
      mode,
      text,
      url,
      lang: userPrefs?.voiceLang || expCfg?.goodbyeVoiceLang || 'en-US',
      gender: userPrefs?.voiceGender || expCfg?.goodbyeVoiceGender || 'female',
      volume: typeof expCfg?.goodbyeVoiceVolume === 'number' ? expCfg.goodbyeVoiceVolume : 0.8,
      displayName: options?.displayName,
      bgAudioEl: options?.bgAudioEl,
    });
  } catch (err) {
    logVoiceError('triggerGoodbyeVoice failed unexpectedly', err);
  }
}

export async function previewVoiceScript(params: {
  mode: 'tts' | 'url';
  text: string;
  url?: string;
  lang?: string;
  gender?: VoiceGenderOption;
  rate?: number;
  pitch?: number;
  volume?: number;
  displayName?: string;
}): Promise<{ ok: boolean; message?: string }> {
  try {
    if (params.mode === 'url') {
      const cleanUrl = String(params.url || '').trim();
      if (!cleanUrl) return { ok: false, message: 'Enter an audio URL first.' };
      if (!isSafeAudioUrl(cleanUrl)) {
        return { ok: false, message: 'Audio URL must start with https://, http://, or /' };
      }
      const ok = await playVoiceAudioOrTts({
        mode: 'url',
        text: '',
        url: cleanUrl,
        lang: params.lang || 'en-US',
        gender: params.gender || 'female',
        volume: params.volume ?? 0.85,
      });
      return ok ? { ok: true } : { ok: false, message: 'Could not play this audio URL.' };
    }

    const spoken = interpolateVoiceScript(params.text, params.displayName);
    if (!spoken) return { ok: false, message: 'Enter a voice script first.' };
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return { ok: false, message: 'Speech synthesis is not supported in this browser.' };
    }
    const ok = await speakTextWithVoice({
      text: spoken,
      lang: params.lang || 'en-US',
      gender: params.gender || 'female',
      rate: params.rate,
      pitch: params.pitch,
      volume: params.volume ?? 0.85,
    });
    return ok ? { ok: true } : { ok: false, message: 'Unable to start voice preview.' };
  } catch (err) {
    logVoiceError('previewVoiceScript failed', err);
    return { ok: false, message: 'Voice preview encountered an error.' };
  }
}

export async function previewWelcomeVoice(
  config: SystemConfig,
  options?: { displayName?: string; gender?: VoiceGenderOption }
): Promise<{ ok: boolean; message?: string }> {
  return previewVoiceScript({
    mode: config.welcomeVoiceMode === 'url' ? 'url' : 'tts',
    text: String(config.welcomeVoiceText || ''),
    url: String(config.welcomeVoiceUrl || ''),
    lang: String(config.welcomeVoiceLang || 'en-US'),
    gender: options?.gender || 'female',
    rate: config.welcomeVoiceRate,
    pitch: config.welcomeVoicePitch,
    volume: config.welcomeVoiceVolume,
    displayName: options?.displayName || 'Alex',
  });
}
