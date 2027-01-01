import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Clock,
  Crown,
  Diamond,
  Eye,
  EyeOff,
  Loader2,
  RotateCw,
  ShieldAlert,
  Star,
  Wallet,
} from 'lucide-react';
import { NexusBankCard, NexusCardCategory } from '../../types';
import { generateQrDataUrl } from '../../services/qrConnectService';
import { formatCardValidityRemaining, maskCardNumber } from '../../services/nexusBankService';

interface NexusBankCardVisualProps {
  card: Partial<NexusBankCard> & {
    category: NexusCardCategory;
    ownerName: string;
    cardNumberFormatted?: string;
    cardIdCode?: string;
    expiryDate?: string;
    memberSince?: string;
    status?: NexusBankCard['status'];
    title?: string;
  };
  ownerAvatar?: string;
  ownerVerified?: boolean;
  xpBalance?: number;
  level?: number;
  availableBalance?: number;
  currencyCode?: string;
  compact?: boolean;
  allowFlip?: boolean;
  defaultMasked?: boolean;
  onRevealNumber?: (cardId: string) => Promise<string>;
  className?: string;
}

interface TierThemePalette {
  label: string;
  bgGradient: string;
  borderOuter: string;
  borderInner: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  dividerColor: string;
  crestBg: string;
  crestText: string;
  crestStroke: string;
  medallionBorder: string;
  medallionBg: string;
  chipBorder: string;
  filigreeStroke: string;
  sheenColor: string;
  backSurface: string;
}

const TIER_THEMES: Record<NexusCardCategory, TierThemePalette> = {
  silver: {
    label: 'SILVER CARD',
    bgGradient:
      'linear-gradient(135deg, #F3F5F8 0%, #CFD6DF 22%, #A6B0BD 46%, #E5E9F0 68%, #98A3B3 100%)',
    borderOuter: '#1F2937',
    borderInner: 'rgba(15, 23, 42, 0.55)',
    inkPrimary: '#0F172A',
    inkSecondary: '#1E293B',
    inkMuted: '#334155',
    dividerColor: 'rgba(15, 23, 42, 0.35)',
    crestBg: 'linear-gradient(145deg, #1E293B, #090D16)',
    crestText: '#F8FAFC',
    crestStroke: '#1E293B',
    medallionBorder: '#334155',
    medallionBg: '#CBD5E1',
    chipBorder: '#92400E',
    filigreeStroke: 'rgba(15, 23, 42, 0.28)',
    sheenColor: 'rgba(255, 255, 255, 0.42)',
    backSurface: 'linear-gradient(145deg, #1E293B 0%, #0F172A 100%)',
  },
  gold: {
    label: 'GOLD CARD',
    bgGradient:
      'linear-gradient(135deg, #FEF3C7 0%, #F6D365 24%, #C88A1E 50%, #FDE68A 72%, #9A630E 100%)',
    borderOuter: '#451A03',
    borderInner: 'rgba(69, 26, 3, 0.58)',
    inkPrimary: '#241202',
    inkSecondary: '#451A03',
    inkMuted: '#5B2705',
    dividerColor: 'rgba(69, 26, 3, 0.38)',
    crestBg: 'linear-gradient(145deg, #451A03, #1C0A01)',
    crestText: '#FDE68A',
    crestStroke: '#451A03',
    medallionBorder: '#78350F',
    medallionBg: '#FDE68A',
    chipBorder: '#78350F',
    filigreeStroke: 'rgba(69, 26, 3, 0.28)',
    sheenColor: 'rgba(255, 248, 220, 0.46)',
    backSurface: 'linear-gradient(145deg, #2B1706 0%, #140901 100%)',
  },
  black: {
    label: 'BLACK CARD',
    bgGradient:
      'linear-gradient(135deg, #272D38 0%, #0E121A 28%, #1C2331 54%, #080B10 78%, #1B222E 100%)',
    borderOuter: '#D4AF37',
    borderInner: 'rgba(226, 232, 240, 0.32)',
    inkPrimary: '#F8FAFC',
    inkSecondary: '#E2E8F0',
    inkMuted: '#CBD5E1',
    dividerColor: 'rgba(248, 250, 252, 0.28)',
    crestBg: 'linear-gradient(145deg, #D4AF37, #856213)',
    crestText: '#090D16',
    crestStroke: '#E2C56A',
    medallionBorder: '#D4AF37',
    medallionBg: '#0F172A',
    chipBorder: '#D4AF37',
    filigreeStroke: 'rgba(212, 175, 55, 0.30)',
    sheenColor: 'rgba(255, 255, 255, 0.16)',
    backSurface: 'linear-gradient(145deg, #090D16 0%, #151B26 100%)',
  },
};

export const NexusBankCardVisual: React.FC<NexusBankCardVisualProps> = ({
  card,
  ownerAvatar,
  ownerVerified,
  xpBalance = 0,
  level = 1,
  availableBalance = 0,
  currencyCode = 'NXC',
  compact = false,
  allowFlip = true,
  defaultMasked = true,
  onRevealNumber,
  className = '',
}) => {
  const category: NexusCardCategory = card.category || 'silver';
  const theme = TIER_THEMES[category];
  const [masked, setMasked] = useState(defaultMasked);
  const [revealedNumber, setRevealedNumber] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });

  useEffect(() => {
    setMasked(defaultMasked);
    setRevealedNumber(null);
  }, [card.cardId, defaultMasked]);

  const resolvedAvatar = ownerAvatar ?? card.ownerAvatar ?? '';
  const resolvedVerified = ownerVerified ?? card.ownerVerified ?? false;
  const displayCardNumber = revealedNumber || card.cardNumberFormatted || '•••• •••• •••• ••••';
  const displayCardId = card.cardIdCode || 'NXB-PREVIEW1';
  const displayExpiry = card.expiryDate || '12/30';
  const displayIssuedDate = card.issuedAtMs
    ? new Date(card.issuedAtMs).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Pending';
  const displayMemberSince = card.memberSince || String(new Date().getFullYear());
  const showQr = card.showQrOnCard !== false;
  const isSuspended = card.status === 'suspended' || card.status === 'revoked';
  const isExpired =
    card.status === 'expired' ||
    (card.status !== 'suspended' &&
      card.status !== 'revoked' &&
      typeof card.expiresAtMs === 'number' &&
      card.expiresAtMs > 0 &&
      card.expiresAtMs <= Date.now());
  const validityText = formatCardValidityRemaining(card.expiresAtMs);

  useEffect(() => {
    if (!showQr) {
      setQrDataUrl('');
      return;
    }
    const payload = `nexusbank://card/${encodeURIComponent(displayCardId)}?tier=${category}`;
    let active = true;
    void generateQrDataUrl(payload, 140)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [displayCardId, category, showQr]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (compact) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / Math.max(1, rect.width);
    const py = (e.clientY - rect.top) / Math.max(1, rect.height);
    setTilt({
      rx: (0.5 - py) * 7,
      ry: (px - 0.5) * 9,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
    });
  };

  const resetPointer = () => setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 });

  const initials = (card.ownerName || 'NX')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  const accentBadgeColor =
    card.customAccent === 'emerald'
      ? '#10B981'
      : card.customAccent === 'royal'
        ? '#3B82F6'
        : card.customAccent === 'crimson'
          ? '#F43F5E'
          : undefined;

  return (
    <div
      className={`relative select-none w-full ${compact ? 'max-w-[340px]' : 'max-w-[500px]'} mx-auto ${className}`}
      style={{ perspective: '1200px' }}
    >
      <div
        onPointerMove={handlePointerMove}
        onPointerLeave={resetPointer}
        className="relative w-full aspect-[85.6/53.98] transition-transform duration-300 ease-out will-change-transform"
        style={{
          transformStyle: 'preserve-3d',
          transform: flipped
            ? 'rotateY(180deg)'
            : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        }}
      >
        {/* ===== FRONT FACE ===== */}
        <div
          className="absolute inset-0 rounded-[16px] sm:rounded-[20px] overflow-hidden shadow-[0_22px_50px_-14px_rgba(0,0,0,0.65)]"
          style={{
            background: theme.bgGradient,
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            border: `2px solid ${theme.borderOuter}`,
          }}
        >
          {/* Guilloché SVG pattern + Corner Filigree Frame */}
          <svg
            aria-hidden="true"
            viewBox="0 0 856 540"
            className="absolute inset-0 w-full h-full pointer-events-none"
            preserveAspectRatio="none"
          >
            <defs>
              <pattern id={`guilloche-${category}`} width="44" height="44" patternUnits="userSpaceOnUse">
                <path
                  d="M0 22 Q11 6 22 22 T44 22 M0 11 Q11 27 22 11 T44 11 M22 0 Q6 11 22 22 T22 44"
                  fill="none"
                  stroke={theme.filigreeStroke}
                  strokeWidth="0.85"
                />
              </pattern>
              <radialGradient id={`radial-sheen-${category}`} cx={`${tilt.gx}%`} cy={`${tilt.gy}%`} r="65%">
                <stop offset="0%" stopColor={theme.sheenColor} />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </radialGradient>
            </defs>

            <rect x="0" y="0" width="856" height="540" fill={`url(#guilloche-${category})`} opacity="0.55" />
            <rect x="0" y="0" width="856" height="540" fill={`url(#radial-sheen-${category})`} />

            {/* Double ornamental inner frame */}
            <rect
              x="12"
              y="12"
              width="832"
              height="516"
              rx="14"
              fill="none"
              stroke={theme.borderOuter}
              strokeWidth="4.5"
              opacity="0.85"
            />
            <rect
              x="22"
              y="22"
              width="812"
              height="496"
              rx="10"
              fill="none"
              stroke={theme.borderInner}
              strokeWidth="1.5"
              strokeDasharray="6 3"
            />

            {/* Corner scrollwork flourishes */}
            <path d="M16 56 C16 24 24 16 56 16 M24 44 C26 28 32 24 48 22" fill="none" stroke={theme.borderOuter} strokeWidth="2.5" />
            <path d="M840 56 C840 24 832 16 800 16 M832 44 C830 28 824 24 808 22" fill="none" stroke={theme.borderOuter} strokeWidth="2.5" />
            <path d="M16 484 C16 516 24 524 56 524 M24 496 C26 512 32 516 48 518" fill="none" stroke={theme.borderOuter} strokeWidth="2.5" />
            <path d="M840 484 C840 516 832 524 800 524 M832 496 C830 512 824 516 808 518" fill="none" stroke={theme.borderOuter} strokeWidth="2.5" />
          </svg>

          {/* Optional custom accent hairline glow */}
          {accentBadgeColor && (
            <div
              className="absolute inset-x-6 top-[13px] h-[2px] rounded-full opacity-80 pointer-events-none"
              style={{ backgroundColor: accentBadgeColor }}
            />
          )}

          {/* Suspended / Revoked / Expired watermark */}
          {(isSuspended || isExpired) && (
            <div className="absolute inset-0 z-30 bg-slate-950/65 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 px-4 text-center">
              {isExpired ? (
                <Clock className="w-8 h-8 text-amber-400" />
              ) : (
                <ShieldAlert className="w-8 h-8 text-rose-400" />
              )}
              <span
                className={`px-3 py-1 rounded border text-xs font-bold tracking-[0.2em] uppercase ${
                  isExpired
                    ? 'border-amber-400/60 bg-amber-950/90 text-amber-200'
                    : 'border-rose-400/60 bg-rose-950/90 text-rose-200'
                }`}
              >
                {isExpired
                  ? 'CARD EXPIRED'
                  : card.lockedByUser
                    ? 'CARD LOCKED'
                    : `CARD ${card.status?.toUpperCase()}`}
              </span>
              {isExpired && (
                <span className="text-[10px] text-amber-100/90 font-medium">
                  Renew in My Cards to reactivate
                </span>
              )}
              {card.lockedByUser && card.status === 'suspended' && (
                <span className="text-[10px] text-rose-100/90 font-medium">
                  Locked by cardholder &bull; Unlock anytime
                </span>
              )}
            </div>
          )}

          {/* Card Content Grid */}
          <div className="relative z-10 h-full w-full px-5 py-3.5 sm:px-7 sm:py-5 flex flex-col justify-between">
            {/* TOP ROW: Crest + Brand Header */}
            <div className="flex items-start justify-between gap-2">
              {/* Crowned Laurel Crest with N */}
              <div className="relative flex flex-col items-center shrink-0 pt-0.5">
                <Crown
                  className="w-4 h-4 sm:w-5 sm:h-5 -mb-1"
                  style={{ color: theme.inkPrimary }}
                  strokeWidth={2.2}
                />
                <div
                  className="w-9 h-9 sm:w-12 sm:h-12 rounded-full flex items-center justify-center shadow-md border-2"
                  style={{
                    background: theme.crestBg,
                    borderColor: theme.crestStroke,
                    color: theme.crestText,
                  }}
                >
                  <span className="font-serif font-black text-lg sm:text-2xl tracking-tight leading-none">
                    N
                  </span>
                </div>
              </div>

              {/* Brand Title Block */}
              <div className="flex-1 text-center pt-0.5 min-w-0">
                <div className="flex items-center justify-center gap-1">
                  <span
                    className="font-serif font-black tracking-[0.06em] text-[15px] sm:text-[23px] leading-none truncate"
                    style={{ color: theme.inkPrimary }}
                  >
                    NEXUS BANK
                  </span>
                  <span
                    className="text-[8px] sm:text-[10px] font-bold align-top"
                    style={{ color: theme.inkMuted }}
                  >
                    PRO
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-center gap-2">
                  <span className="h-px flex-1 max-w-[36px] sm:max-w-[54px]" style={{ backgroundColor: theme.dividerColor }} />
                  <span
                    className="text-[8px] sm:text-[10.5px] font-bold tracking-[0.26em] uppercase whitespace-nowrap"
                    style={{ color: theme.inkSecondary }}
                  >
                    {theme.label}
                  </span>
                  <span className="h-px flex-1 max-w-[36px] sm:max-w-[54px]" style={{ backgroundColor: theme.dividerColor }} />
                </div>
                <p
                  className="mt-0.5 text-[8px] sm:text-[10px] italic font-serif tracking-wide hidden sm:block"
                  style={{ color: theme.inkMuted }}
                >
                  NEXUS CHAT PRO &bull; Chat &bull; Play &bull; Earn &bull; Connect
                </p>
              </div>

              {/* Flip Button */}
              {allowFlip && !compact && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFlipped((v) => !v);
                  }}
                  title="Flip card for details"
                  aria-label="Flip card for details"
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-transform hover:scale-105"
                  style={{
                    borderColor: theme.dividerColor,
                    color: theme.inkPrimary,
                    backgroundColor: 'rgba(255,255,255,0.12)',
                  }}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* MIDDLE ROW: EMV Chip + NFC | Center User Medallion | Name + Card ID */}
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3 my-auto">
              {/* Left: EMV Chip + Contactless + Number Label */}
              <div className="flex flex-col justify-center gap-1.5 sm:gap-2 min-w-0">
                <div className="flex items-center gap-2">
                  {/* Gold EMV Chip */}
                  <div
                    className="w-9 h-7 sm:w-12 sm:h-9 rounded-[5px] sm:rounded-[7px] relative overflow-hidden shadow-inner border"
                    style={{
                      background: 'linear-gradient(135deg, #FDE68A 0%, #D97706 48%, #FBBF24 100%)',
                      borderColor: theme.chipBorder,
                    }}
                  >
                    <div className="absolute inset-x-0 top-1/3 h-px bg-amber-950/40" />
                    <div className="absolute inset-x-0 bottom-1/3 h-px bg-amber-950/40" />
                    <div className="absolute inset-y-0 left-1/3 w-px bg-amber-950/40" />
                    <div className="absolute inset-y-0 right-1/3 w-px bg-amber-950/40" />
                    <div className="absolute inset-[28%] rounded-[2px] border border-amber-950/45" />
                  </div>
                  {/* NFC Contactless Waves */}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="w-4 h-4 sm:w-6 sm:h-6 shrink-0"
                    fill="none"
                    stroke={theme.inkPrimary}
                    strokeWidth="2.1"
                    strokeLinecap="round"
                  >
                    <path d="M6 16a5 5 0 0 0 0-8" />
                    <path d="M9.5 18a8.5 8.5 0 0 0 0-12" />
                    <path d="M13 20a12 12 0 0 0 0-16" />
                  </svg>
                </div>

                <div>
                  <div
                    className="text-[7px] sm:text-[10px] font-semibold tracking-[0.2em] uppercase"
                    style={{ color: theme.inkMuted }}
                  >
                    {card.nicknameLabel || 'NEXUS VIRTUAL CARD'}
                  </div>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span
                      className="font-mono tabular-nums font-bold text-[10px] sm:text-[14px] tracking-[0.08em] truncate"
                      style={{ color: theme.inkPrimary }}
                    >
                      {maskCardNumber(displayCardNumber, !masked)}
                    </span>
                    {!compact && (
                      <button
                        type="button"
                        disabled={revealing}
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (masked) {
                            if (onRevealNumber && card.cardId && !revealedNumber) {
                              setRevealing(true);
                              try {
                                const full = await onRevealNumber(card.cardId);
                                if (full) setRevealedNumber(full);
                                setMasked(false);
                              } catch {
                                // Keep masked if reveal fails
                              } finally {
                                setRevealing(false);
                              }
                            } else {
                              setMasked(false);
                            }
                          } else {
                            setMasked(true);
                            setRevealedNumber(null);
                          }
                        }}
                        aria-label={masked ? 'Show 16-digit card number' : 'Hide card number'}
                        title={masked ? 'Show full 16-digit virtual card number' : 'Hide card number'}
                        className="p-0.5 rounded opacity-80 hover:opacity-100 disabled:opacity-40"
                        style={{ color: theme.inkPrimary }}
                      >
                        {revealing ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : masked ? (
                          <Eye className="w-3 h-3" />
                        ) : (
                          <EyeOff className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Center: User Profile Picture Circular Medallion (Reference Centerpiece) */}
              <div className="flex flex-col items-center justify-center shrink-0">
                <div
                  className="relative w-16 h-16 sm:w-[92px] sm:h-[92px] rounded-full p-[3px] shadow-[0_6px_18px_rgba(0,0,0,0.4)]"
                  style={{
                    background: `linear-gradient(145deg, ${theme.medallionBorder}, ${theme.medallionBg})`,
                    border: `2px solid ${theme.medallionBorder}`,
                  }}
                >
                  <div
                    className="w-full h-full rounded-full overflow-hidden border-[1.5px] flex items-center justify-center"
                    style={{
                      borderColor: theme.borderInner,
                      backgroundColor: theme.medallionBg,
                    }}
                  >
                    {resolvedAvatar ? (
                      <img
                        src={resolvedAvatar}
                        alt={card.ownerName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span
                        className="font-serif font-bold text-lg sm:text-2xl"
                        style={{ color: theme.inkPrimary }}
                      >
                        {initials || 'NX'}
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className="-mt-1.5 px-2 py-0.5 rounded-full text-[6.5px] sm:text-[8px] font-bold tracking-[0.14em] uppercase border shadow-sm whitespace-nowrap"
                  style={{
                    backgroundColor: category === 'black' ? '#090D16' : '#1E293B',
                    color: category === 'gold' ? '#FDE68A' : '#F8FAFC',
                    borderColor: theme.medallionBorder,
                  }}
                >
                  SINCE &bull; {displayMemberSince}
                </div>
              </div>

              {/* Right: Owner Name + Verified + Card ID + Optional QR */}
              <div className="flex flex-col items-end text-right justify-center gap-1 min-w-0">
                <div className="flex items-center justify-end gap-1 max-w-full">
                  <span
                    className="font-semibold text-[11px] sm:text-[15px] leading-tight truncate"
                    style={{ color: theme.inkPrimary }}
                  >
                    {card.ownerName || 'Member'}
                  </span>
                  {resolvedVerified && (
                    <BadgeCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-500 shrink-0 fill-sky-500/20" />
                  )}
                </div>

                <div className="w-full max-w-[130px] flex items-center gap-1.5 justify-end">
                  <span className="h-px flex-1" style={{ backgroundColor: theme.dividerColor }} />
                  <span
                    className="text-[7px] sm:text-[8.5px] font-bold tracking-[0.18em] uppercase"
                    style={{ color: theme.inkMuted }}
                  >
                    CARD ID
                  </span>
                  <span className="h-px w-3" style={{ backgroundColor: theme.dividerColor }} />
                </div>

                <span
                  className="font-mono tabular-nums font-bold text-[9px] sm:text-[12px] tracking-wider"
                  style={{ color: theme.inkPrimary }}
                >
                  {displayCardId}
                </span>

                {showQr && qrDataUrl && !compact && (
                  <div className="hidden sm:flex items-center gap-1.5 mt-0.5">
                    <div className="p-1 rounded-md bg-white/95 border border-slate-900/30 shadow-sm">
                      <img src={qrDataUrl} alt="Card QR" className="w-10 h-10 block" />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* BOTTOM TELEMETRY STRIP (XP, Level, Tier, Balance) + FOOTER */}
            <div>
              <div
                className="grid grid-cols-4 divide-x py-1 sm:py-1.5 border-t"
                style={{
                  borderColor: theme.dividerColor,
                }}
              >
                <div className="flex flex-col items-center justify-center px-1 text-center">
                  <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 mb-0.5" style={{ color: theme.inkSecondary }} />
                  <span className="text-[6.5px] sm:text-[7.5px] font-bold tracking-wider uppercase" style={{ color: theme.inkMuted }}>
                    XP WALLET
                  </span>
                  <span className="font-mono tabular-nums font-bold text-[9px] sm:text-[12px]" style={{ color: theme.inkPrimary }}>
                    {Math.floor(xpBalance).toLocaleString()} XP
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center px-1 text-center" style={{ borderColor: theme.dividerColor }}>
                  <Crown className="w-2.5 h-2.5 sm:w-3 sm:h-3 mb-0.5" style={{ color: theme.inkSecondary }} />
                  <span className="text-[6.5px] sm:text-[7.5px] font-bold tracking-wider uppercase" style={{ color: theme.inkMuted }}>
                    LEVEL
                  </span>
                  <span className="font-mono tabular-nums font-bold text-[9px] sm:text-[12px]" style={{ color: theme.inkPrimary }}>
                    {level}
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center px-1 text-center" style={{ borderColor: theme.dividerColor }}>
                  <Diamond className="w-2.5 h-2.5 sm:w-3 sm:h-3 mb-0.5" style={{ color: theme.inkSecondary }} />
                  <span className="text-[6.5px] sm:text-[7.5px] font-bold tracking-wider uppercase" style={{ color: theme.inkMuted }}>
                    TIER
                  </span>
                  <span className="font-bold text-[9px] sm:text-[11px] uppercase" style={{ color: theme.inkPrimary }}>
                    {category}
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center px-1 text-center" style={{ borderColor: theme.dividerColor }}>
                  <Wallet className="w-2.5 h-2.5 sm:w-3 sm:h-3 mb-0.5" style={{ color: theme.inkSecondary }} />
                  <span className="text-[6.5px] sm:text-[7.5px] font-bold tracking-wider uppercase" style={{ color: theme.inkMuted }}>
                    {currencyCode} BAL
                  </span>
                  <span className="font-mono tabular-nums font-bold text-[9px] sm:text-[12px]" style={{ color: theme.inkPrimary }}>
                    {availableBalance.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                  </span>
                </div>
              </div>

              {/* Cardholder, Issue Date & Expiry Bottom Caption */}
              <div className="flex items-center justify-between pt-1 text-[7px] sm:text-[9px]" style={{ color: theme.inkMuted }}>
                <span className="font-mono tabular-nums font-semibold" style={{ color: theme.inkPrimary }}>
                  Iss: {displayIssuedDate} &bull; Exp: {displayExpiry}
                </span>
                <span className="font-semibold tracking-[0.1em] uppercase truncate px-1.5">
                  IN-APP VIRTUAL CARD &bull; NOT VISA/MC
                </span>
                <span className="italic font-serif hidden sm:inline">
                  {card.cardholderName || card.ownerName?.toUpperCase()}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ===== BACK FACE (FLIPPED DETAILS) ===== */}
        {allowFlip && !compact && (
          <div
            className="absolute inset-0 rounded-[16px] sm:rounded-[20px] overflow-hidden p-5 sm:p-6 flex flex-col justify-between text-slate-100 shadow-2xl"
            style={{
              background: theme.backSurface,
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
              transform: 'rotateY(180deg)',
              border: `2px solid ${theme.medallionBorder}`,
            }}
          >
            <div>
              <div className="h-7 -mx-6 -mt-1 bg-slate-950/90 border-y border-slate-700/50 mb-3 flex items-center justify-between px-6">
                <span className="text-[9px] tracking-[0.2em] uppercase text-slate-400">
                  NEXUS BANK VIRTUAL CREDENTIAL
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFlipped(false);
                  }}
                  className="text-[10px] font-semibold text-emerald-400 hover:underline flex items-center gap-1"
                >
                  <RotateCw className="w-3 h-3" /> Front
                </button>
              </div>
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-bold text-white">{card.title || theme.label}</span>
                <span className="font-mono text-slate-300">{displayCardId}</span>
              </div>
              <div className="text-[11px] text-slate-300 space-y-1 max-h-[115px] overflow-y-auto pr-1">
                {(card.benefits && card.benefits.length > 0
                  ? card.benefits
                  : ['Official In-App NEXUS BANK Credential']
                )
                  .slice(0, 4)
                  .map((b, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <span className="text-emerald-400">&bull;</span>
                      <span>{b}</span>
                    </div>
                  ))}
              </div>
            </div>
            <div className="pt-2 border-t border-slate-700/60 flex items-center justify-between gap-2 text-[10px] text-slate-400">
              <span>
                Status: {(isExpired ? 'expired' : card.status || 'active').toUpperCase()} &bull; {validityText}
              </span>
              <span>In-App Virtual System — Not a Real Bank Network</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
