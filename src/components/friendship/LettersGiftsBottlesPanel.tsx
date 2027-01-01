import React, { useRef, useState } from 'react';
import { Gift, ImagePlus, Mail, Send, Sparkles, Waves, X } from 'lucide-react';
import {
  DigitalLetterRecord,
  MessageBottleRecord,
  SurpriseGiftRecord,
} from '../../types';
import {
  markDigitalLetterOpened,
  openMessageBottle,
  sendDigitalLetter,
  sendSurpriseGift,
  tossMessageBottle,
  unwrapSurpriseGift,
  uploadFriendshipPhoto,
} from '../../services/friendshipHubService';

export const DigitalLetterPanel: React.FC<{
  pairId: string;
  myUid: string;
  myName: string;
  peerName: string;
  letters: DigitalLetterRecord[];
}> = ({ pairId, myUid, myName, peerName, letters }) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [theme, setTheme] = useState<DigitalLetterRecord['envelopeTheme']>('rose');
  const [fontStyle, setFontStyle] = useState<DigitalLetterRecord['fontStyle']>('handwritten');
  const [openLetter, setOpenLetter] = useState<DigitalLetterRecord | null>(null);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    await sendDigitalLetter({
      pairId,
      senderUid: myUid,
      senderName: myName,
      title,
      body,
      envelopeTheme: theme,
      fontStyle,
    });
    setTitle('');
    setBody('');
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSend}
        className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
      >
        <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Mail className="w-4 h-4 text-rose-500" />
          <span>Write a Digital Letter to {peerName}</span>
        </p>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Letter subject..."
          className="w-full h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-white focus:outline-none"
        />
        <textarea
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write from the heart..."
          className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-white resize-none focus:outline-none"
        />
        <div className="flex flex-wrap gap-2">
          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value as DigitalLetterRecord['envelopeTheme'])}
            className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-800 dark:text-white"
          >
            <option value="rose">Rose Wax Seal</option>
            <option value="sky">Sky Breeze</option>
            <option value="gold">Royal Gold</option>
            <option value="midnight">Midnight Ink</option>
            <option value="sakura">Sakura Cream</option>
          </select>
          <select
            value={fontStyle}
            onChange={(e) => setFontStyle(e.target.value as DigitalLetterRecord['fontStyle'])}
            className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-800 dark:text-white"
          >
            <option value="handwritten">Handwritten Feel</option>
            <option value="serif">Editorial Serif</option>
            <option value="classic">Classic Letter</option>
            <option value="modern">Modern Sans</option>
          </select>
          <button
            type="submit"
            disabled={!title.trim() || !body.trim()}
            className="h-9 px-4 rounded-xl bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 ml-auto disabled:opacity-45"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Envelope</span>
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {letters.map((ltr) => (
          <button
            key={ltr.id}
            type="button"
            onClick={() => {
              setOpenLetter(ltr);
              if (!ltr.openedAtMs) void markDigitalLetterOpened(pairId, ltr.id);
            }}
            className="rounded-2xl bg-gradient-to-br from-rose-500/15 via-amber-500/10 to-white dark:to-[#182229] border border-rose-300/40 dark:border-rose-500/30 p-4 text-left hover:scale-[1.01] transition-transform"
          >
            <div className="flex items-center justify-between">
              <span className="text-lg">✉️</span>
              <span className="text-[10px] font-semibold uppercase text-rose-500">
                {ltr.openedAtMs ? 'Opened' : 'Sealed Envelope'}
              </span>
            </div>
            <h5 className="text-sm font-bold text-slate-900 dark:text-white mt-2 truncate">{ltr.title}</h5>
            <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
              From {ltr.senderName} · {new Date(ltr.createdAtMs).toLocaleDateString()}
            </p>
          </button>
        ))}
      </div>

      {openLetter && (
        <div
          onClick={() => setOpenLetter(null)}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#FFFDF8] dark:bg-[#1E1A22] border border-rose-200 dark:border-rose-500/30 p-6 shadow-2xl space-y-4 animate-sheet-up"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-rose-500">
                ✉️ Digital Letter
              </span>
              <button type="button" onClick={() => setOpenLetter(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white">{openLetter.title}</h3>
            <p
              className={`text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-[#E9EDEF] ${
                openLetter.fontStyle === 'serif' || openLetter.fontStyle === 'classic'
                  ? 'font-serif'
                  : openLetter.fontStyle === 'handwritten'
                    ? 'italic font-serif text-[15px]'
                    : ''
              }`}
            >
              {openLetter.body}
            </p>
            <p className="text-xs text-slate-500 border-t border-rose-200/50 dark:border-white/10 pt-3">
              With care, {openLetter.senderName}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export const SurpriseGiftPanel: React.FC<{
  pairId: string;
  myUid: string;
  myName: string;
  peerName: string;
  gifts: SurpriseGiftRecord[];
}> = ({ pairId, myUid, myName, peerName, gifts }) => {
  const [title, setTitle] = useState('');
  const [cardMessage, setCardMessage] = useState('');
  const [giftEmoji, setGiftEmoji] = useState('🎁');
  const [boxStyle, setBoxStyle] = useState<SurpriseGiftRecord['boxStyle']>('velvet');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [openedGift, setOpenedGift] = useState<SurpriseGiftRecord | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSendGift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !cardMessage.trim()) return;
    let photoUrl: string | undefined;
    if (photoFile) {
      photoUrl = await uploadFriendshipPhoto(pairId, myUid, photoFile);
    }
    await sendSurpriseGift({
      pairId,
      senderUid: myUid,
      senderName: myName,
      title,
      cardMessage,
      giftEmoji,
      boxStyle,
      photoUrl,
    });
    setTitle('');
    setCardMessage('');
    setPhotoFile(null);
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSendGift}
        className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
      >
        <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Gift className="w-4 h-4 text-amber-500" />
          <span>Wrap a Surprise Gift Box for {peerName}</span>
        </p>
        <div className="flex gap-2">
          <select
            value={giftEmoji}
            onChange={(e) => setGiftEmoji(e.target.value)}
            className="h-10 px-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-base"
          >
            {['🎁', '💐', '🧸', '🍰', '💎', '🎧', '🎟️'].map((em) => (
              <option key={em} value={em}>
                {em}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Gift title (e.g., Coffee voucher & hug)"
            className="flex-1 h-10 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-white focus:outline-none"
          />
        </div>
        <textarea
          rows={2}
          value={cardMessage}
          onChange={(e) => setCardMessage(e.target.value)}
          placeholder="Greeting card message..."
          className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-white resize-none focus:outline-none"
        />
        <div className="flex flex-wrap gap-2 items-center">
          <select
            value={boxStyle}
            onChange={(e) => setBoxStyle(e.target.value as SurpriseGiftRecord['boxStyle'])}
            className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-slate-800 dark:text-white"
          >
            <option value="velvet">Velvet Ribbon</option>
            <option value="gold">Golden Box</option>
            <option value="cosmic">Cosmic Wrap</option>
            <option value="pastel">Pastel Pink</option>
          </select>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] inline-flex items-center gap-1.5"
          >
            <ImagePlus className="w-3.5 h-3.5 text-[#0082FB]" />
            <span>{photoFile ? 'Photo Ready' : 'Photo'}</span>
          </button>
          <button
            type="submit"
            disabled={!title.trim() || !cardMessage.trim()}
            className="h-9 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 text-white text-xs font-semibold ml-auto disabled:opacity-45"
          >
            Send Gift
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {gifts.map((g) => (
          <button
            key={g.id}
            type="button"
            onClick={() => {
              setOpenedGift(g);
              if (!g.openedAtMs) void unwrapSurpriseGift(pairId, g.id);
            }}
            className="rounded-2xl bg-gradient-to-br from-amber-500/15 to-pink-500/15 border border-amber-400/40 p-4 text-left space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-2xl">{g.openedAtMs ? g.giftEmoji : '🎁'}</span>
              <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-300">
                {g.openedAtMs ? 'Unwrapped' : 'Tap to Unwrap!'}
              </span>
            </div>
            <h5 className="text-sm font-bold text-slate-900 dark:text-white truncate">{g.title}</h5>
            <p className="text-xs text-slate-500">From {g.senderName}</p>
          </button>
        ))}
      </div>

      {openedGift && (
        <div
          onClick={() => setOpenedGift(null)}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#182229] border border-amber-400/40 p-6 text-center space-y-4 shadow-2xl animate-sheet-up"
          >
            <div className="text-5xl animate-bounce">{openedGift.giftEmoji}</div>
            <h4 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              {openedGift.title}
            </h4>
            {openedGift.photoUrl && (
              <img src={openedGift.photoUrl} alt="Gift" className="max-h-48 mx-auto rounded-2xl object-cover" />
            )}
            <p className="text-sm text-slate-700 dark:text-[#E9EDEF] bg-amber-500/10 rounded-2xl p-3.5">
              {openedGift.cardMessage}
            </p>
            <button
              type="button"
              onClick={() => setOpenedGift(null)}
              className="w-full min-h-[42px] rounded-xl bg-amber-500 text-white text-xs font-semibold"
            >
              Awesome! ✨
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const MessageBottlePanel: React.FC<{
  pairId: string;
  myUid: string;
  myName: string;
  bottles: MessageBottleRecord[];
}> = ({ pairId, myUid, myName, bottles }) => {
  const [note, setNote] = useState('');
  const [oceanTheme, setOceanTheme] = useState<MessageBottleRecord['oceanTheme']>('turquoise');
  const [privacy, setPrivacy] = useState<MessageBottleRecord['privacy']>('friend_only');
  const [openedBottle, setOpenedBottle] = useState<MessageBottleRecord | null>(null);

  const handleToss = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    await tossMessageBottle({
      pairId,
      senderUid: myUid,
      senderName: myName,
      note,
      oceanTheme,
      privacy,
    });
    setNote('');
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleToss}
        className="rounded-3xl bg-gradient-to-br from-sky-500/15 via-cyan-500/10 to-teal-500/15 border border-sky-400/40 p-4 space-y-3"
      >
        <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Waves className="w-4 h-4 text-sky-500" />
          <span>Cast a Message in a Bottle 🍾</span>
        </p>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Write a secret thought, wish, or surprise note to float across the ocean..."
          className="w-full px-3 py-2.5 rounded-xl bg-white/85 dark:bg-[#182229] text-sm text-slate-900 dark:text-white resize-none focus:outline-none"
        />
        <div className="flex flex-wrap gap-2 items-center">
          <select
            value={oceanTheme}
            onChange={(e) => setOceanTheme(e.target.value as MessageBottleRecord['oceanTheme'])}
            className="h-9 px-3 rounded-xl bg-white/85 dark:bg-[#182229] text-xs font-medium text-slate-800 dark:text-white"
          >
            <option value="turquoise">Turquoise Lagoon</option>
            <option value="sunset">Sunset Horizon</option>
            <option value="midnight">Midnight Starlight</option>
            <option value="coral">Coral Reef</option>
          </select>
          <select
            value={privacy}
            onChange={(e) => setPrivacy(e.target.value as MessageBottleRecord['privacy'])}
            className="h-9 px-3 rounded-xl bg-white/85 dark:bg-[#182229] text-xs font-medium text-slate-800 dark:text-white"
          >
            <option value="friend_only">Between Us Only</option>
            <option value="close_friends">Close Friends Circle</option>
          </select>
          <button
            type="submit"
            disabled={!note.trim()}
            className="h-9 px-4 rounded-xl bg-sky-600 text-white text-xs font-semibold ml-auto disabled:opacity-45"
          >
            Toss Bottle 🌊
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {bottles.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => {
              setOpenedBottle(b);
              if (!b.openedAtMs) void openMessageBottle(pairId, b.id);
            }}
            className="rounded-2xl bg-gradient-to-br from-sky-500/15 to-teal-500/10 border border-sky-300/40 dark:border-sky-500/30 p-4 text-left"
          >
            <div className="flex items-center justify-between">
              <span className="text-xl">🍾</span>
              <span className="text-[10px] font-semibold uppercase text-sky-600 dark:text-sky-300">
                {b.openedAtMs ? 'Uncorked' : 'Floating Bottle'}
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-800 dark:text-white mt-2">
              {b.openedAtMs ? b.note.slice(0, 60) : `A drifting note from ${b.senderName}`}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {b.oceanTheme} · {new Date(b.createdAtMs).toLocaleDateString()}
            </p>
          </button>
        ))}
      </div>

      {openedBottle && (
        <div
          onClick={() => setOpenedBottle(null)}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-gradient-to-b from-sky-50 via-white to-cyan-50 dark:from-[#122634] dark:via-[#182229] dark:to-[#13242B] border border-sky-300/50 p-6 space-y-4 shadow-2xl animate-sheet-up"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-sky-600 dark:text-sky-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Message in a Bottle</span>
              </span>
              <button type="button" onClick={() => setOpenedBottle(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-[#E9EDEF] bg-white/80 dark:bg-black/25 p-4 rounded-2xl">
              {openedBottle.note}
            </p>
            <p className="text-xs text-slate-500">
              Sent across the {openedBottle.oceanTheme} ocean by {openedBottle.senderName}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
