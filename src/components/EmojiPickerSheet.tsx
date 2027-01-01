import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Delete, Search, Sparkles, Sticker, X } from 'lucide-react';
import {
  EMOJI_CATALOG,
  EMOJI_FONT_STACK,
  getRecentEmojis,
  pushRecentEmoji,
} from '../utils/emojiUtils';

interface EmojiPickerSheetProps {
  onSelectEmoji: (emoji: string) => void;
  onSendStickerText?: (stickerText: string) => void;
  onOpenStickerMaker?: () => void;
  initialTab?: 'emoji' | 'stickers';
  onBackspace?: () => void;
  onClose?: () => void;
}

const QUICK_STICKER_PACK: Array<{ label: string; emoji: string }> = [
  { label: 'Love', emoji: '🫶✨' },
  { label: 'Fire', emoji: '🔥💯' },
  { label: 'Celebrate', emoji: '🥳🎉' },
  { label: 'Laugh', emoji: '😂🙌' },
  { label: 'Heart Eyes', emoji: '😍💖' },
  { label: 'Cool', emoji: '😎⚡' },
  { label: 'Hugs', emoji: '🫂💛' },
  { label: 'Cheers', emoji: '🥂🌟' },
  { label: 'Star', emoji: '🤩🌟' },
  { label: 'Sparkle Heart', emoji: '💖✨' },
  { label: 'Clap', emoji: '👏🔥' },
  { label: 'Rocket', emoji: '🚀🌙' },
];

export const EmojiPickerSheet: React.FC<EmojiPickerSheetProps> = ({
  onSelectEmoji,
  onSendStickerText,
  onOpenStickerMaker,
  initialTab = 'emoji',
  onBackspace,
  onClose,
}) => {
  const [sheetTab, setSheetTab] = useState<'emoji' | 'stickers'>(initialTab);
  const [activeCategory, setActiveCategory] = useState<string>('recent');
  const [search, setSearch] = useState('');
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => getRecentEmojis());

  useEffect(() => {
    setSheetTab(initialTab);
  }, [initialTab]);

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    const seen = new Set<string>();
    const hits: string[] = [];
    for (const cat of EMOJI_CATALOG) {
      for (const item of cat.items) {
        if (
          !seen.has(item.char) &&
          (item.name.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q))
        ) {
          seen.add(item.char);
          hits.push(item.char);
        }
      }
    }
    return hits;
  }, [search]);

  const activeCategoryItems = useMemo(() => {
    if (activeCategory === 'recent') {
      return recentEmojis;
    }
    const found = EMOJI_CATALOG.find((c) => c.id === activeCategory) || EMOJI_CATALOG[0];
    return found.items.map((item) => item.char);
  }, [activeCategory, recentEmojis]);

  const handlePick = (emoji: string) => {
    const nextRecent = pushRecentEmoji(emoji);
    setRecentEmojis(nextRecent);
    onSelectEmoji(emoji);
  };

  return (
    <div className="animate-sheet-up bg-white dark:bg-[#1F2C34] border-t border-slate-200 dark:border-[#2A3942] flex flex-col max-h-[42dvh] min-h-[250px] select-none z-20">
      {/* Search + Sheet Mode Toggle + Quick Actions Bar */}
      <div className="px-3 pt-2.5 pb-2 flex items-center gap-2 border-b border-slate-100 dark:border-[#2A3942]/80 shrink-0">
        {onSendStickerText && (
          <div className="flex items-center bg-slate-100 dark:bg-[#2A3942] rounded-full p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setSheetTab('emoji')}
              className={`px-2.5 h-7 rounded-full text-xs font-semibold transition-colors ${
                sheetTab === 'emoji'
                  ? 'bg-white dark:bg-[#111B21] text-[#00A884] dark:text-[#25D366] shadow-xs'
                  : 'text-slate-500 dark:text-[#8696A0]'
              }`}
            >
              Emoji
            </button>
            <button
              type="button"
              onClick={() => setSheetTab('stickers')}
              className={`px-2.5 h-7 rounded-full text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
                sheetTab === 'stickers'
                  ? 'bg-white dark:bg-[#111B21] text-[#00A884] dark:text-[#25D366] shadow-xs'
                  : 'text-slate-500 dark:text-[#8696A0]'
              }`}
            >
              <Sticker className="w-3.5 h-3.5" />
              <span>Stickers</span>
            </button>
          </div>
        )}

        <div className="flex-1 min-w-0 relative flex items-center bg-slate-100 dark:bg-[#2A3942] rounded-full px-3 h-9">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0] shrink-0 mr-2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              if (sheetTab === 'stickers' && e.target.value.trim()) {
                setSheetTab('emoji');
              }
            }}
            placeholder="Search emojis..."
            aria-label="Search emojis"
            className="nx-chat-pill-input flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear emoji search"
              className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {onBackspace && sheetTab === 'emoji' && (
          <button
            type="button"
            onClick={onBackspace}
            aria-label="Backspace"
            title="Delete last character"
            className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-slate-600 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#2A3942] active:scale-90 transition-transform"
          >
            <Delete className="w-4.5 h-4.5" />
          </button>
        )}

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close emoji picker"
            className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-slate-600 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#2A3942] active:scale-90 transition-transform"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        )}
      </div>

      {sheetTab === 'stickers' && onSendStickerText ? (
        <div className="flex-1 overflow-y-auto ios-scroll custom-scrollbar px-3 py-3 space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#8696A0]">
              Quick Express Stickers
            </p>
            {onOpenStickerMaker && (
              <button
                type="button"
                onClick={onOpenStickerMaker}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#00A884]/15 text-[#008069] dark:text-[#25D366] text-[11px] font-semibold hover:bg-[#00A884]/25 transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                <span>Sticker Studio</span>
              </button>
            )}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
            {QUICK_STICKER_PACK.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onSendStickerText(item.emoji)}
                className="flex flex-col items-center justify-center gap-1 p-2.5 rounded-2xl bg-slate-50 dark:bg-[#2A3942]/70 hover:bg-slate-100 dark:hover:bg-[#2A3942] active:scale-95 transition-transform border border-slate-200/70 dark:border-white/5"
              >
                <span style={{ fontFamily: EMOJI_FONT_STACK }} className="text-2xl leading-none">
                  {item.emoji}
                </span>
                <span className="text-[10.5px] font-medium text-slate-600 dark:text-[#8696A0]">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Category Tabs */}
          {!searchResults && (
            <div className="px-2 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-slate-100 dark:border-[#2A3942]/70 shrink-0">
              <button
                type="button"
                onClick={() => setActiveCategory('recent')}
                title="Recently Used"
                aria-label="Recently Used"
                className={`min-w-[40px] h-8 px-2.5 rounded-full flex items-center justify-center gap-1 text-xs font-medium shrink-0 transition-colors ${
                  activeCategory === 'recent'
                    ? 'bg-[#25D366]/20 text-[#00A884] dark:text-[#25D366]'
                    : 'text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#2A3942]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Recent</span>
              </button>

              {EMOJI_CATALOG.map((cat) => {
                const isActive = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id)}
                    title={cat.label}
                    aria-label={cat.label}
                    className={`min-w-[40px] h-8 px-2.5 rounded-full flex items-center justify-center gap-1.5 text-xs font-medium shrink-0 transition-colors ${
                      isActive
                        ? 'bg-[#25D366]/20 text-[#00A884] dark:text-[#25D366]'
                        : 'text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#2A3942]'
                    }`}
                  >
                    <span style={{ fontFamily: EMOJI_FONT_STACK }} className="text-base leading-none">
                      {cat.icon}
                    </span>
                    <span className="hidden md:inline">{cat.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Emoji Grid */}
          <div className="flex-1 overflow-y-auto ios-scroll custom-scrollbar px-3 py-2.5">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 dark:text-[#8696A0] mb-1.5 px-1">
              {searchResults
                ? `Search results (${searchResults.length})`
                : activeCategory === 'recent'
                  ? 'Recently Used'
                  : EMOJI_CATALOG.find((c) => c.id === activeCategory)?.label}
            </p>

            {searchResults && searchResults.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                No matching emojis found for &ldquo;{search}&rdquo;
              </div>
            ) : (
              <div className="grid grid-cols-7 sm:grid-cols-9 md:grid-cols-11 gap-1">
                {(searchResults || activeCategoryItems).map((emoji, idx) => (
                  <button
                    key={`${emoji}_${idx}`}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => handlePick(emoji)}
                    style={{ fontFamily: EMOJI_FONT_STACK }}
                    className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-[#2A3942] active:scale-125 flex items-center justify-center text-[26px] leading-none transition-transform duration-100"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

