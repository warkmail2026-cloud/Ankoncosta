export const EMOJI_FONT_STACK =
  '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';

export interface EmojiCatalogItem {
  char: string;
  name: string;
  keywords: string;
}

export interface EmojiCategoryGroup {
  id: string;
  label: string;
  icon: string;
  items: EmojiCatalogItem[];
}

export const EMOJI_CATALOG: EmojiCategoryGroup[] = [
  {
    id: 'smileys',
    label: 'Smileys',
    icon: '😀',
    items: [
      { char: '😀', name: 'grinning face', keywords: 'happy smile' },
      { char: '😃', name: 'grinning eyes', keywords: 'happy joy' },
      { char: '😄', name: 'smile', keywords: 'laugh happy' },
      { char: '😁', name: 'beaming', keywords: 'grin' },
      { char: '😆', name: 'squinting laugh', keywords: 'haha lol' },
      { char: '😅', name: 'sweat smile', keywords: 'phew relief' },
      { char: '🤣', name: 'rofl', keywords: 'laughing funny lol' },
      { char: '😂', name: 'joy', keywords: 'tears laugh funny lol' },
      { char: '🙂', name: 'slightly smiling', keywords: 'smile' },
      { char: '😉', name: 'wink', keywords: 'flirt' },
      { char: '😊', name: 'blush smile', keywords: 'happy warm' },
      { char: '😇', name: 'halo', keywords: 'angel innocent' },
      { char: '🥰', name: 'smiling hearts', keywords: 'love adore' },
      { char: '😍', name: 'heart eyes', keywords: 'love crush' },
      { char: '🤩', name: 'star struck', keywords: 'wow excited' },
      { char: '😘', name: 'kiss', keywords: 'love blow kiss' },
      { char: '😋', name: 'yum', keywords: 'delicious tasty' },
      { char: '😜', name: 'wink tongue', keywords: 'playful silly' },
      { char: '🤪', name: 'zany', keywords: 'crazy fun' },
      { char: '😎', name: 'cool sunglasses', keywords: 'cool chill' },
      { char: '🥳', name: 'party face', keywords: 'celebrate birthday' },
      { char: '🥹', name: 'holding back tears', keywords: 'touched emotional cute' },
      { char: '🤗', name: 'hugging', keywords: 'hug warm' },
      { char: '🤔', name: 'thinking', keywords: 'hmm wonder' },
      { char: '🤫', name: 'shushing', keywords: 'quiet secret' },
      { char: '🤭', name: 'giggle', keywords: 'oops blush' },
      { char: '😴', name: 'sleeping', keywords: 'tired zzz' },
      { char: '😮', name: 'surprised', keywords: 'wow oh' },
      { char: '😲', name: 'astonished', keywords: 'shocked' },
      { char: '🥺', name: 'pleading', keywords: 'puppy eyes please' },
      { char: '😢', name: 'crying', keywords: 'sad tear' },
      { char: '😭', name: 'sobbing', keywords: 'sad cry' },
      { char: '😡', name: 'angry', keywords: 'mad rage' },
      { char: '🤯', name: 'mind blown', keywords: 'shocked explode' },
      { char: '😱', name: 'screaming fear', keywords: 'omg scared' },
      { char: '🫡', name: 'salute', keywords: 'respect sir yes' },
    ],
  },
  {
    id: 'hearts',
    label: 'Love & Hearts',
    icon: '❤️',
    items: [
      { char: '❤️', name: 'red heart', keywords: 'love heart' },
      { char: '💖', name: 'sparkling heart', keywords: 'love pink' },
      { char: '💗', name: 'growing heart', keywords: 'love pulse' },
      { char: '💓', name: 'beating heart', keywords: 'heartbeat love' },
      { char: '💕', name: 'two hearts', keywords: 'love romance' },
      { char: '💘', name: 'heart arrow', keywords: 'cupid love' },
      { char: '💝', name: 'gift heart', keywords: 'love ribbon' },
      { char: '💚', name: 'green heart', keywords: 'love emerald' },
      { char: '💙', name: 'blue heart', keywords: 'love trust' },
      { char: '💜', name: 'purple heart', keywords: 'love' },
      { char: '🖤', name: 'black heart', keywords: 'love dark' },
      { char: '🤍', name: 'white heart', keywords: 'love pure' },
      { char: '💔', name: 'broken heart', keywords: 'sad breakup' },
      { char: '❤️‍🔥', name: 'heart on fire', keywords: 'passion love fire' },
      { char: '💋', name: 'kiss mark', keywords: 'lips kiss' },
      { char: '💐', name: 'bouquet', keywords: 'flowers gift' },
      { char: '🌹', name: 'rose', keywords: 'flower romance' },
      { char: '💍', name: 'ring', keywords: 'diamond love engage' },
    ],
  },
  {
    id: 'gestures',
    label: 'Gestures',
    icon: '👍',
    items: [
      { char: '👍', name: 'thumbs up', keywords: 'ok yes good like' },
      { char: '👎', name: 'thumbs down', keywords: 'no bad dislike' },
      { char: '👏', name: 'clapping', keywords: 'bravo applause congrats' },
      { char: '🙌', name: 'raising hands', keywords: 'hooray praise celebrate' },
      { char: '🙏', name: 'folded hands', keywords: 'please thank pray namaste' },
      { char: '🤝', name: 'handshake', keywords: 'deal agree' },
      { char: '👌', name: 'ok hand', keywords: 'perfect nice' },
      { char: '✌️', name: 'peace victory', keywords: 'two chill' },
      { char: '🤞', name: 'crossed fingers', keywords: 'luck hope' },
      { char: '🤟', name: 'love you', keywords: 'ily hand' },
      { char: '🤙', name: 'call me', keywords: 'shaka chill' },
      { char: '👋', name: 'waving hand', keywords: 'hi hello bye' },
      { char: '💪', name: 'flexed biceps', keywords: 'strong gym power' },
      { char: '🫶', name: 'heart hands', keywords: 'love care' },
      { char: '👀', name: 'eyes', keywords: 'look watch see' },
      { char: '💯', name: '100 percent', keywords: 'perfect score real' },
    ],
  },
  {
    id: 'celebrate',
    label: 'Celebration',
    icon: '🎉',
    items: [
      { char: '🔥', name: 'fire', keywords: 'lit hot awesome' },
      { char: '✨', name: 'sparkles', keywords: 'magic shine glow' },
      { char: '🎉', name: 'party popper', keywords: 'celebrate congrats confetti' },
      { char: '🎊', name: 'confetti ball', keywords: 'celebration party' },
      { char: '🎈', name: 'balloon', keywords: 'party birthday' },
      { char: '🎂', name: 'birthday cake', keywords: 'celebrate happy birthday' },
      { char: '🎁', name: 'wrapped gift', keywords: 'present surprise' },
      { char: '🏆', name: 'trophy', keywords: 'win champion first' },
      { char: '🥇', name: 'gold medal', keywords: 'winner first' },
      { char: '🚀', name: 'rocket', keywords: 'launch fast moon' },
      { char: '💥', name: 'boom', keywords: 'explosion bang' },
      { char: '⚡', name: 'lightning', keywords: 'fast electric zap' },
      { char: '🌟', name: 'glowing star', keywords: 'star shine' },
      { char: '💫', name: 'dizzy star', keywords: 'magic sparkle' },
      { char: '👑', name: 'crown', keywords: 'king queen royal' },
      { char: '💎', name: 'gem diamond', keywords: 'luxury rich' },
    ],
  },
  {
    id: 'nature',
    label: 'Nature',
    icon: '🌿',
    items: [
      { char: '☀️', name: 'sun', keywords: 'sunny morning bright' },
      { char: '🌙', name: 'crescent moon', keywords: 'night sleep' },
      { char: '⭐', name: 'star', keywords: 'night favorite' },
      { char: '🌈', name: 'rainbow', keywords: 'colors pride' },
      { char: '🌸', name: 'cherry blossom', keywords: 'flower spring' },
      { char: '🌺', name: 'hibiscus', keywords: 'flower tropical' },
      { char: '🌻', name: 'sunflower', keywords: 'flower yellow' },
      { char: '🌿', name: 'herb leaf', keywords: 'nature green' },
      { char: '🍀', name: 'four leaf clover', keywords: 'luck green' },
      { char: '🐶', name: 'dog', keywords: 'puppy pet cute' },
      { char: '🐱', name: 'cat', keywords: 'kitty pet cute' },
      { char: '🦋', name: 'butterfly', keywords: 'nature pretty' },
      { char: '🌊', name: 'ocean wave', keywords: 'sea beach water' },
      { char: '❄️', name: 'snowflake', keywords: 'cold winter snow' },
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    icon: '🍕',
    items: [
      { char: '☕', name: 'coffee', keywords: 'tea morning cafe' },
      { char: '🍵', name: 'tea', keywords: 'matcha drink warm' },
      { char: '🧋', name: 'boba bubble tea', keywords: 'drink sweet' },
      { char: '🍕', name: 'pizza', keywords: 'food slice dinner' },
      { char: '🍔', name: 'burger', keywords: 'food lunch' },
      { char: '🍟', name: 'fries', keywords: 'snacks food' },
      { char: '🍣', name: 'sushi', keywords: 'food japanese' },
      { char: '🍜', name: 'ramen noodles', keywords: 'food soup' },
      { char: '🍩', name: 'donut', keywords: 'sweet dessert' },
      { char: '🍪', name: 'cookie', keywords: 'sweet snack' },
      { char: '🍓', name: 'strawberry', keywords: 'fruit berry' },
      { char: '🥭', name: 'mango', keywords: 'fruit summer' },
      { char: '🍉', name: 'watermelon', keywords: 'fruit summer' },
      { char: '🍿', name: 'popcorn', keywords: 'movie snack' },
    ],
  },
  {
    id: 'objects',
    label: 'Objects & Music',
    icon: '🎵',
    items: [
      { char: '🎵', name: 'musical note', keywords: 'music song' },
      { char: '🎶', name: 'musical notes', keywords: 'music melody' },
      { char: '🎧', name: 'headphones', keywords: 'music listen' },
      { char: '📸', name: 'camera flash', keywords: 'photo snap' },
      { char: '🎬', name: 'clapper board', keywords: 'video movie reel' },
      { char: '📱', name: 'phone mobile', keywords: 'call text' },
      { char: '💻', name: 'laptop', keywords: 'work code computer' },
      { char: '🎮', name: 'video game', keywords: 'gaming play' },
      { char: '⚽', name: 'soccer football', keywords: 'sport goal' },
      { char: '🏀', name: 'basketball', keywords: 'sport' },
      { char: '✈️', name: 'airplane', keywords: 'travel flight trip' },
      { char: '🚗', name: 'car', keywords: 'drive travel' },
      { char: '📌', name: 'pushpin', keywords: 'pin important' },
      { char: '🔒', name: 'lock', keywords: 'secure private' },
      { char: '✅', name: 'check mark', keywords: 'done yes verified' },
      { char: '💬', name: 'speech balloon', keywords: 'chat message' },
    ],
  },
];

const RECENT_EMOJIS_KEY = 'cwf_recent_emojis_v1';
const DEFAULT_RECENT_EMOJIS = ['❤️', '😂', '😍', '🔥', '👍', '🥳', '✨', '🙏'];

export function getRecentEmojis(): string[] {
  if (typeof window === 'undefined') return DEFAULT_RECENT_EMOJIS;
  try {
    const raw = window.localStorage.getItem(RECENT_EMOJIS_KEY);
    if (!raw) return DEFAULT_RECENT_EMOJIS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((item): item is string => typeof item === 'string').slice(0, 18);
    }
    return DEFAULT_RECENT_EMOJIS;
  } catch {
    return DEFAULT_RECENT_EMOJIS;
  }
}

export function pushRecentEmoji(emoji: string): string[] {
  const current = getRecentEmojis();
  const next = [emoji, ...current.filter((e) => e !== emoji)].slice(0, 18);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  }
  return next;
}

// Grapheme & Emoji detection (cached for smooth chat scroll)
const EMOJI_PRESENTATION_RE = /\p{Extended_Pictographic}/u;
const PURE_EMOJI_SEGMENT_RE =
  /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)$/u;

// Fallback tokenizer for environments without Intl.Segmenter
const INLINE_EMOJI_GLOBAL_RE =
  /(?:[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier}|\u200D(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F))*)/gu;

type SegmenterLike = {
  segment(input: string): Iterable<{ segment: string }>;
};

let cachedSegmenter: SegmenterLike | null | undefined;

function getGraphemeSegmenter(): SegmenterLike | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    const IntlObj = Intl as unknown as {
      Segmenter?: new (locale: string, opts: { granularity: 'grapheme' }) => SegmenterLike;
    };
    cachedSegmenter = IntlObj.Segmenter
      ? new IntlObj.Segmenter('en', { granularity: 'grapheme' })
      : null;
  } catch {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

export function splitGraphemes(text: string): string[] {
  const segmenter = getGraphemeSegmenter();
  if (segmenter) {
    const out: string[] = [];
    for (const part of segmenter.segment(text)) {
      out.push(part.segment);
    }
    return out;
  }
  // Fallback: split around emoji matches
  const out: string[] = [];
  let last = 0;
  INLINE_EMOJI_GLOBAL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_EMOJI_GLOBAL_RE.exec(text)) !== null) {
    if (m.index > last) {
      out.push(text.slice(last, m.index));
    }
    out.push(m[0]);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function isSingleEmojiGrapheme(grapheme: string): boolean {
  if (!grapheme) return false;
  const cleaned = grapheme.replace(/[\u200B\u200C\u2060]/g, '');
  if (!cleaned) return false;
  if (PURE_EMOJI_SEGMENT_RE.test(cleaned)) return true;
  // Numbers like "1" alone shouldn't trigger unless followed by U+20E3 (already handled above)
  return EMOJI_PRESENTATION_RE.test(cleaned) && !/[a-zA-Z0-9]/.test(cleaned.replace(/[\u200D\uFE0F\uFE0E]/g, ''));
}

export function getEmojiAnimationClass(emoji: string, enablePopFallback = false): string {
  const clean = emoji.replace(/\uFE0F/g, '');
  if (
    clean.includes('❤') ||
    clean.includes('💖') ||
    clean.includes('💗') ||
    clean.includes('💓') ||
    clean.includes('💕') ||
    clean.includes('💘') ||
    clean.includes('💚') ||
    clean.includes('💙') ||
    clean.includes('💜')
  ) {
    return 'emoji-anim-heartbeat';
  }
  if (clean.includes('😂') || clean.includes('🤣')) {
    return 'emoji-anim-bounce';
  }
  if (
    clean.includes('😍') ||
    clean.includes('🥰') ||
    clean.includes('🥳') ||
    clean.includes('🤩') ||
    clean.includes('🎈')
  ) {
    return 'emoji-anim-float';
  }
  if (clean.includes('🔥') || clean.includes('💥') || clean.includes('✨') || clean.includes('🚀')) {
    return 'emoji-anim-fire';
  }
  return enablePopFallback ? 'emoji-anim-pop' : '';
}

export interface EmojiAnalysisResult {
  isEmojiOnly: boolean;
  emojiCount: number;
  emojis: string[];
}

const analysisCache = new Map<string, EmojiAnalysisResult>();

export function analyzeEmojiMessage(rawText: string): EmojiAnalysisResult {
  const cached = analysisCache.get(rawText);
  if (cached) return cached;

  const trimmed = rawText.replace(/[\s\u200B\u200C\u2060]/g, '').length > 0 ? rawText.trim() : '';
  if (!trimmed || trimmed.length > 240) {
    const res: EmojiAnalysisResult = { isEmojiOnly: false, emojiCount: 0, emojis: [] };
    if (rawText.length <= 320) analysisCache.set(rawText, res);
    return res;
  }

  const graphemes = splitGraphemes(trimmed);
  const emojis: string[] = [];
  let hasNonSpaceNonEmoji = false;

  for (const g of graphemes) {
    if (!g.replace(/[\s\u200B\u200C\u2060\uFE0E\uFE0F]/g, '')) continue;
    if (isSingleEmojiGrapheme(g)) {
      emojis.push(g);
    } else {
      hasNonSpaceNonEmoji = true;
      break;
    }
  }

  const isEmojiOnly = !hasNonSpaceNonEmoji && emojis.length >= 1;
  const res: EmojiAnalysisResult = {
    isEmojiOnly,
    emojiCount: emojis.length,
    emojis,
  };
  if (analysisCache.size > 400) {
    analysisCache.clear();
  }
  analysisCache.set(rawText, res);
  return res;
}

export function splitTextAroundEmojis(
  text: string
): Array<{ kind: 'text' | 'emoji'; value: string }> {
  if (!EMOJI_PRESENTATION_RE.test(text)) {
    return [{ kind: 'text', value: text }];
  }
  const graphemes = splitGraphemes(text);
  const segments: Array<{ kind: 'text' | 'emoji'; value: string }> = [];
  let textBuffer = '';

  for (const g of graphemes) {
    if (isSingleEmojiGrapheme(g)) {
      if (textBuffer) {
        segments.push({ kind: 'text', value: textBuffer });
        textBuffer = '';
      }
      segments.push({ kind: 'emoji', value: g });
    } else {
      textBuffer += g;
    }
  }
  if (textBuffer) {
    segments.push({ kind: 'text', value: textBuffer });
  }
  return segments;
}
