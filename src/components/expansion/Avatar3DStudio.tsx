import React, { useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { Avatar3DProfile } from '../../types';
import {
  awardAchievementAndPoints,
  DEFAULT_AVATAR_3D,
  playExpansionSfx,
  saveMyAvatar3D,
  subscribeUserAvatar3D,
} from '../../services/expansionService';

interface Avatar3DPreviewProps {
  avatar: Omit<Avatar3DProfile, 'uid' | 'updatedAtMs'> | Avatar3DProfile | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_PX: Record<NonNullable<Avatar3DPreviewProps['size']>, number> = {
  xs: 36,
  sm: 52,
  md: 80,
  lg: 128,
  xl: 176,
};

export const Avatar3DPreview: React.FC<Avatar3DPreviewProps> = ({
  avatar,
  size = 'lg',
  className = '',
}) => {
  const cfg = avatar || DEFAULT_AVATAR_3D;
  const px = SIZE_PX[size];

  const animClass =
    cfg.animationStyle === 'float'
      ? 'animate-bounce'
      : cfg.animationStyle === 'pulse'
        ? 'animate-pulse'
        : cfg.animationStyle === 'tilt3d'
          ? 'hover:rotate-3 transition-transform duration-300'
          : '';

  return (
    <div
      style={{
        width: px,
        height: px,
        boxShadow: `0 8px 24px -6px ${cfg.auraColor}66, inset 0 0 14px ${cfg.auraColor}33`,
        background: `radial-gradient(circle at 30% 25%, ${cfg.auraColor}55, #0f172a 78%)`,
      }}
      className={`relative rounded-3xl overflow-hidden flex items-center justify-center select-none border border-white/25 dark:border-white/15 shrink-0 ${className}`}
    >
      <svg
        viewBox="0 0 120 120"
        className={`w-[92%] h-[92%] drop-shadow-md ${animClass}`}
        style={cfg.animationStyle === 'float' ? { animationDuration: '2.8s' } : undefined}
        aria-label="3D Digital Avatar"
      >
        <defs>
          <radialGradient id="cwf-skin-3d" cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
            <stop offset="55%" stopColor={cfg.skinTone} stopOpacity="1" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.22" />
          </radialGradient>
          <linearGradient id="cwf-outfit-3d" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={cfg.outfitColor} />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0.45" />
          </linearGradient>
        </defs>

        {/* Ambient rim */}
        <circle cx="60" cy="60" r="52" fill={cfg.auraColor} opacity="0.16" />

        {/* Outfit / Torso */}
        {cfg.outfitStyle === 'hoodie' && (
          <path
            d="M20 116 C22 86, 36 78, 60 78 C84 78, 98 86, 100 116 Z"
            fill={cfg.outfitColor}
          />
        )}
        {cfg.outfitStyle === 'jacket' && (
          <>
            <path
              d="M20 116 C22 86, 36 78, 60 78 C84 78, 98 86, 100 116 Z"
              fill={cfg.outfitColor}
            />
            <path d="M52 80 L60 116 L68 80 Z" fill="#F8FAFC" opacity="0.88" />
          </>
        )}
        {cfg.outfitStyle === 'jersey' && (
          <>
            <path
              d="M22 116 C25 88, 38 80, 60 80 C82 80, 95 88, 98 116 Z"
              fill={cfg.outfitColor}
            />
            <path d="M48 80 Q60 91 72 80" stroke="#FFFFFF" strokeWidth="3" fill="none" />
          </>
        )}
        {cfg.outfitStyle === 'blazer' && (
          <>
            <path
              d="M20 116 C22 86, 36 78, 60 78 C84 78, 98 86, 100 116 Z"
              fill={cfg.outfitColor}
            />
            <path d="M46 80 L60 110 L74 80 Z" fill="#FFFFFF" opacity="0.92" />
            <path d="M57 86 L60 112 L63 86 Z" fill={cfg.auraColor} />
          </>
        )}

        {/* Back Hair Layer */}
        {cfg.hairStyle === 'wavy' && (
          <path
            d="M26 52 C24 30, 40 20, 60 20 C80 20, 96 30, 94 52 C96 68, 92 80, 84 82 L36 82 C28 80, 24 68, 26 52 Z"
            fill={cfg.hairColor}
          />
        )}
        {cfg.hairStyle === 'bob' && (
          <path
            d="M28 50 C28 24, 92 24, 92 50 L92 72 L28 72 Z"
            fill={cfg.hairColor}
          />
        )}
        {cfg.hairStyle === 'bun' && (
          <circle cx="60" cy="18" r="14" fill={cfg.hairColor} />
        )}

        {/* Neck & Ears */}
        <rect x="52" y="68" width="16" height="16" rx="6" fill={cfg.skinTone} />
        <circle cx="33" cy="54" r="6" fill={cfg.skinTone} />
        <circle cx="87" cy="54" r="6" fill={cfg.skinTone} />

        {/* Head with 3D Shading */}
        <ellipse cx="60" cy="52" rx="26" ry="28" fill={cfg.skinTone} />
        <ellipse cx="60" cy="52" rx="26" ry="28" fill="url(#cwf-skin-3d)" />

        {/* Front Hair Layer */}
        {cfg.hairStyle === 'short' && (
          <path
            d="M34 46 C34 24, 86 24, 86 46 C80 34, 40 34, 34 46 Z"
            fill={cfg.hairColor}
          />
        )}
        {cfg.hairStyle === 'spiky' && (
          <path
            d="M33 46 L38 22 L50 32 L60 14 L72 31 L84 22 L87 46 C78 36, 42 36, 33 46 Z"
            fill={cfg.hairColor}
          />
        )}
        {cfg.hairStyle === 'curly' && (
          <g fill={cfg.hairColor}>
            <circle cx="40" cy="30" r="10" />
            <circle cx="54" cy="24" r="11" />
            <circle cx="68" cy="24" r="11" />
            <circle cx="80" cy="31" r="10" />
            <circle cx="34" cy="40" r="8" />
            <circle cx="86" cy="40" r="8" />
          </g>
        )}
        {(cfg.hairStyle === 'wavy' || cfg.hairStyle === 'bob' || cfg.hairStyle === 'bun') && (
          <path
            d="M34 45 C36 24, 84 24, 86 45 C74 34, 46 34, 34 45 Z"
            fill={cfg.hairColor}
          />
        )}

        {/* Facial Expression */}
        {/* Eyes */}
        {cfg.expression === 'wink' ? (
          <>
            <circle cx="49" cy="52" r="3.4" fill="#0F172A" />
            <circle cx="48" cy="51" r="1.1" fill="#FFFFFF" />
            <path d="M66 52 Q71 48 76 52" stroke="#0F172A" strokeWidth="2.6" strokeLinecap="round" fill="none" />
          </>
        ) : (
          <>
            <circle cx="49" cy="52" r="3.5" fill="#0F172A" />
            <circle cx="48" cy="51" r="1.2" fill="#FFFFFF" />
            <circle cx="71" cy="52" r="3.5" fill="#0F172A" />
            <circle cx="70" cy="51" r="1.2" fill="#FFFFFF" />
          </>
        )}

        {/* Cheeks */}
        <circle cx="41" cy="59" r="3.5" fill="#FB7185" opacity="0.32" />
        <circle cx="79" cy="59" r="3.5" fill="#FB7185" opacity="0.32" />

        {/* Mouth */}
        {cfg.expression === 'excited' ? (
          <path d="M51 62 Q60 72 69 62 Z" fill="#991B1B" />
        ) : cfg.expression === 'cool' ? (
          <path d="M52 64 Q60 66 68 62" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        ) : (
          <path d="M51 62 Q60 69 69 62" stroke="#0F172A" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        )}

        {/* Accessories */}
        {cfg.accessory === 'glasses' && (
          <g stroke="#0F172A" strokeWidth="2.4" fill="rgba(255,255,255,0.22)">
            <rect x="40" y="46" width="16" height="12" rx="4" />
            <rect x="64" y="46" width="16" height="12" rx="4" />
            <line x1="56" y1="51" x2="64" y2="51" />
          </g>
        )}
        {cfg.accessory === 'sunglasses' && (
          <g fill="#0F172A" stroke="#38BDF8" strokeWidth="1.6">
            <rect x="39" y="46" width="18" height="12" rx="4" />
            <rect x="63" y="46" width="18" height="12" rx="4" />
            <line x1="57" y1="50" x2="63" y2="50" strokeWidth="2.2" />
          </g>
        )}
        {cfg.accessory === 'headphones' && (
          <g>
            <path d="M29 52 C29 24, 91 24, 91 52" stroke="#38BDF8" strokeWidth="4.5" fill="none" />
            <rect x="24" y="46" width="9" height="18" rx="4" fill="#0EA5E9" />
            <rect x="87" y="46" width="9" height="18" rx="4" fill="#0EA5E9" />
          </g>
        )}
        {cfg.accessory === 'crown' && (
          <path
            d="M41 28 L45 14 L54 22 L60 11 L66 22 L75 14 L79 28 Z"
            fill="#FACC15"
            stroke="#CA8A04"
            strokeWidth="1.5"
          />
        )}
        {cfg.accessory === 'cap' && (
          <g>
            <path d="M33 38 C35 20, 85 20, 87 38 Z" fill={cfg.auraColor} />
            <path d="M32 38 L95 40 Q70 33 32 38 Z" fill="#0F172A" opacity="0.65" />
          </g>
        )}
      </svg>
    </div>
  );
};

interface Avatar3DStudioProps {
  uid: string;
  userName: string;
}

const SKIN_TONES = ['#FFDBAC', '#F1C27D', '#E0AC69', '#C68642', '#8D5524', '#5C381C'];
const HAIR_COLORS = ['#1E293B', '#4A2C18', '#B45309', '#DC2626', '#7C3AED', '#E2E8F0'];
const OUTFIT_COLORS = ['#25D366', '#2563EB', '#7C3AED', '#E11D48', '#D97706', '#0F172A'];
const AURA_COLORS = ['#38BDF8', '#25D366', '#A855F7', '#F43F5E', '#F59E0B', '#14B8A6'];

export const Avatar3DStudio: React.FC<Avatar3DStudioProps> = ({ uid, userName }) => {
  const [draft, setDraft] = useState<Omit<Avatar3DProfile, 'uid' | 'updatedAtMs'>>(DEFAULT_AVATAR_3D);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    return subscribeUserAvatar3D(uid, (existing) => {
      if (existing) {
        setDraft({
          skinTone: existing.skinTone || DEFAULT_AVATAR_3D.skinTone,
          hairStyle: existing.hairStyle || DEFAULT_AVATAR_3D.hairStyle,
          hairColor: existing.hairColor || DEFAULT_AVATAR_3D.hairColor,
          outfitStyle: existing.outfitStyle || DEFAULT_AVATAR_3D.outfitStyle,
          outfitColor: existing.outfitColor || DEFAULT_AVATAR_3D.outfitColor,
          accessory: existing.accessory || DEFAULT_AVATAR_3D.accessory,
          auraColor: existing.auraColor || DEFAULT_AVATAR_3D.auraColor,
          expression: existing.expression || DEFAULT_AVATAR_3D.expression,
          animationStyle: existing.animationStyle || DEFAULT_AVATAR_3D.animationStyle,
        });
      }
    });
  }, [uid]);

  const handleSave = async () => {
    if (!uid || saving) return;
    setSaving(true);
    try {
      await saveMyAvatar3D(uid, draft);
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_first_avatar',
        pointsDelta: 50,
      }).catch(() => {});
      playExpansionSfx('level_up');
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 2600);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 flex flex-col sm:flex-row items-center gap-4">
        <Avatar3DPreview avatar={draft} size="xl" />
        <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#25D366]/15 text-[#008069] dark:text-[#25D366] text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>3D Digital Identity</span>
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-[#E9EDEF]">
            {userName}&apos;s 3D Avatar
          </h3>
          <p className="text-xs text-slate-500 dark:text-[#8696A0]">
            Customize skin, hairstyle, outfit, accessories, aura glow &amp; motion style. Displayed live on your Interactive Profile!
          </p>
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-[#111B21] text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 min-h-[40px]"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : savedToast ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{savedToast ? 'Saved (+50 XP!)' : 'Save 3D Avatar'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_AVATAR_3D)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] text-xs font-semibold text-slate-700 dark:text-[#E9EDEF] flex items-center gap-1.5 min-h-[40px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3 space-y-2">
          <p className="text-xs font-bold text-slate-700 dark:text-[#E9EDEF]">Skin Tone &amp; Aura</p>
          <div className="flex flex-wrap gap-2">
            {SKIN_TONES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, skinTone: c }))}
                aria-label={`Skin ${c}`}
                style={{ backgroundColor: c }}
                className={`w-7 h-7 rounded-full border-2 ${
                  draft.skinTone === c ? 'border-[#25D366] scale-110' : 'border-white/40'
                } transition-transform`}
              />
            ))}
          </div>
          <p className="text-[11px] font-semibold text-slate-500 dark:text-[#8696A0] pt-1">3D Aura Glow</p>
          <div className="flex flex-wrap gap-2">
            {AURA_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, auraColor: c }))}
                aria-label={`Aura ${c}`}
                style={{ backgroundColor: c }}
                className={`w-7 h-7 rounded-full border-2 ${
                  draft.auraColor === c ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                } transition-transform`}
              />
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3 space-y-2">
          <p className="text-xs font-bold text-slate-700 dark:text-[#E9EDEF]">Hairstyle &amp; Color</p>
          <div className="flex flex-wrap gap-1.5">
            {(['short', 'wavy', 'bob', 'spiky', 'curly', 'bun'] as const).map((hs) => (
              <button
                key={hs}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, hairStyle: hs }))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                  draft.hairStyle === hs
                    ? 'bg-[#25D366] text-[#111B21]'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB]'
                }`}
              >
                {hs}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {HAIR_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, hairColor: c }))}
                aria-label={`Hair ${c}`}
                style={{ backgroundColor: c }}
                className={`w-6 h-6 rounded-full border-2 ${
                  draft.hairColor === c ? 'border-[#25D366] scale-110' : 'border-slate-300/40'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3 space-y-2">
          <p className="text-xs font-bold text-slate-700 dark:text-[#E9EDEF]">Outfit &amp; Color</p>
          <div className="flex flex-wrap gap-1.5">
            {(['hoodie', 'jacket', 'jersey', 'blazer'] as const).map((os) => (
              <button
                key={os}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, outfitStyle: os }))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                  draft.outfitStyle === os
                    ? 'bg-[#25D366] text-[#111B21]'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB]'
                }`}
              >
                {os}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {OUTFIT_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, outfitColor: c }))}
                aria-label={`Outfit ${c}`}
                style={{ backgroundColor: c }}
                className={`w-6 h-6 rounded-full border-2 ${
                  draft.outfitColor === c ? 'border-[#25D366] scale-110' : 'border-slate-300/40'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3 space-y-2">
          <p className="text-xs font-bold text-slate-700 dark:text-[#E9EDEF]">Accessory, Mood &amp; Motion</p>
          <div className="flex flex-wrap gap-1.5">
            {(['none', 'glasses', 'sunglasses', 'headphones', 'crown', 'cap'] as const).map((acc) => (
              <button
                key={acc}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, accessory: acc }))}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                  draft.accessory === acc
                    ? 'bg-[#25D366] text-[#111B21]'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB]'
                }`}
              >
                {acc}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(['smile', 'wink', 'cool', 'excited'] as const).map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, expression: ex }))}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                  draft.expression === ex
                    ? 'bg-sky-500 text-white'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB]'
                }`}
              >
                {ex}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(['float', 'tilt3d', 'pulse', 'none'] as const).map((an) => (
              <button
                key={an}
                type="button"
                onClick={() => setDraft((p) => ({ ...p, animationStyle: an }))}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${
                  draft.animationStyle === an
                    ? 'bg-violet-500 text-white'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#D1D7DB]'
                }`}
              >
                Motion: {an}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
