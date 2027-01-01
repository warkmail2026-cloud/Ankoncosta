import React, { useEffect, useRef, useState } from 'react';
import { Eraser, Loader2, Paintbrush, RotateCcw, Save, Send, Trash2 } from 'lucide-react';
import { CustomStickerItem } from '../../types';
import {
  awardAchievementAndPoints,
  deleteCustomSticker,
  playExpansionSfx,
  saveCustomSticker,
  subscribeMyStickers,
} from '../../services/expansionService';

const BRUSH_COLORS = ['#25D366', '#EF4444', '#3B82F6', '#F59E0B', '#A855F7', '#EC4899', '#FFFFFF', '#0F172A'];
const STAMP_EMOJIS = ['🎉', '❤️', '🔥', '😂', '✨', '🚀', '🌸', '👑'];

export const StickerMakerStudio: React.FC<{
  uid: string;
  userName: string;
  activeChatId?: string | null;
  onSendStickerToChat?: (dataUrl: string, label: string) => Promise<void>;
}> = ({ uid, userName, activeChatId, onSendStickerToChat }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [brushColor, setBrushColor] = useState('#25D366');
  const [brushSize, setBrushSize] = useState(8);
  const [eraser, setEraser] = useState(false);
  const [label, setLabel] = useState('Custom Vibe');
  const [captionText, setCaptionText] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [saving, setSaving] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [stickers, setStickers] = useState<CustomStickerItem[]>([]);

  useEffect(() => {
    return subscribeMyStickers(uid, setStickers);
  }, [uid]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    drawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = brushSize;
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = brushColor;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const handleStampEmoji = (emoji: string) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = '64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, canvas.width / 2, canvas.height / 2);
  };

  const handleApplyCaption = () => {
    if (!captionText.trim()) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 6;
    ctx.strokeText(captionText.trim().slice(0, 22), canvas.width / 2, canvas.height - 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(captionText.trim().slice(0, 22), canvas.width / 2, canvas.height - 28);
    setCaptionText('');
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    setError('');
    try {
      const dataUrl = canvas.toDataURL('image/png');
      await saveCustomSticker({
        uid,
        authorName: userName,
        label: label.trim() || 'My Sticker',
        dataUrl,
        visibility,
      });
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_sticker_artist',
        pointsDelta: 50,
        challengeId: 'chal_creative',
      }).catch(() => {});
      playExpansionSfx('sticker');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save custom sticker.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendSticker = async (item: CustomStickerItem) => {
    if (!onSendStickerToChat || !activeChatId || sendingId) return;
    setSendingId(item.id);
    setError('');
    try {
      await onSendStickerToChat(item.dataUrl, item.label);
      playExpansionSfx('sticker');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send sticker to chat.');
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-4 items-center">
          <div className="relative rounded-2xl border-2 border-dashed border-slate-300 dark:border-[#2A3942] bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] dark:bg-[radial-gradient(#334155_1px,transparent_1px)] [background-size:14px_14px] overflow-hidden shrink-0">
            <canvas
              ref={canvasRef}
              width={280}
              height={280}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="w-[230px] h-[230px] touch-none cursor-crosshair"
            />
          </div>

          <div className="flex-1 w-full space-y-2.5">
            <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF]">Draw, Stamp &amp; Save</p>
            <div className="flex flex-wrap gap-1.5">
              {BRUSH_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setBrushColor(c);
                    setEraser(false);
                  }}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                  className={`w-6 h-6 rounded-full border-2 ${
                    !eraser && brushColor === c ? 'border-[#25D366] scale-110' : 'border-slate-400/50'
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={() => setEraser((e) => !e)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                  eraser ? 'bg-amber-500 text-slate-950' : 'bg-white dark:bg-[#111B21] text-slate-700 dark:text-[#E9EDEF]'
                }`}
              >
                <Eraser className="w-3 h-3" />
                <span>Eraser</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="px-2 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-[#111B21] text-rose-500 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-[#8696A0]">
              <Paintbrush className="w-3.5 h-3.5" />
              <span>Size</span>
              <input
                type="range"
                min={3}
                max={22}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="flex-1 accent-[#25D366]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {STAMP_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => handleStampEmoji(em)}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-sm hover:scale-110 transition-transform"
                >
                  {em}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                maxLength={22}
                value={captionText}
                onChange={(e) => setCaptionText(e.target.value)}
                placeholder="Stamp text caption..."
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
              />
              <button
                type="button"
                onClick={handleApplyCaption}
                className="px-3 py-1.5 rounded-lg bg-sky-500 text-white text-xs font-bold"
              >
                Stamp
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={32}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Sticker name"
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
              />
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'private' | 'public')}
                className="px-2 py-1.5 rounded-lg bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-800 dark:text-[#E9EDEF]"
              >
                <option value="private">Private</option>
                <option value="public">Public</option>
              </select>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-[#25D366] text-[#111B21] text-xs font-bold flex items-center gap-1"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Save (+50 XP)</span>
              </button>
            </div>
            {error && <p className="text-xs text-rose-500 pt-1">{error}</p>}
          </div>
        </div>
      </div>

      {/* Saved Sticker Pack */}
      <div className="space-y-2">
        <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF]">
          Your Saved Stickers ({stickers.length})
        </p>
        {stickers.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-[#8696A0]">
            Draw or stamp a sticker above and save it to your pack!
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {stickers.map((s) => (
              <div
                key={s.id}
                className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-2.5 flex flex-col items-center gap-2"
              >
                <img src={s.dataUrl} alt={s.label} className="w-20 h-20 object-contain" />
                <p className="text-[11px] font-semibold text-slate-800 dark:text-[#E9EDEF] truncate w-full text-center">
                  {s.label}
                </p>
                <div className="flex items-center gap-1.5 w-full">
                  {activeChatId && onSendStickerToChat && (
                    <button
                      type="button"
                      onClick={() => void handleSendSticker(s)}
                      disabled={sendingId === s.id}
                      className="flex-1 py-1 rounded-lg bg-[#25D366] text-[#111B21] text-[11px] font-bold flex items-center justify-center gap-1"
                    >
                      <Send className="w-3 h-3" />
                      <span>Send</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteCustomSticker(s.id)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                    aria-label="Delete sticker"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
