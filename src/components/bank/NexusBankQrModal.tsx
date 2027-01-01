import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Check,
  Copy,
  Download,
  ImageUp,
  Loader2,
  QrCode,
  RefreshCw,
  ScanLine,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { NexusBankAccount, NexusBankCard } from '../../types';
import {
  NexusBankRecipientItem,
  searchBankRecipients,
} from '../../services/nexusBankService';
import { generateQrDataUrl } from '../../services/qrConnectService';
import { useBackOverlay } from '../../contexts/NavigationContext';

export type NexusBankQrModalMode = 'my_qr' | 'request_xp' | 'scan';

export interface ScannedBankTransferIntent {
  recipient: NexusBankRecipientItem;
  currency: 'nxc' | 'xp';
  amount?: string;
  note?: string;
}

interface NexusBankQrModalProps {
  isOpen: boolean;
  initialMode: NexusBankQrModalMode;
  account: NexusBankAccount;
  activeCard: NexusBankCard | null;
  onClose: () => void;
  onScannedTransferIntent: (intent: ScannedBankTransferIntent) => void;
}

interface ParsedBankQrPayload {
  uid: string;
  currency?: 'nxc' | 'xp';
  amount?: string;
  note?: string;
}

function parseBankQrPayload(raw: string): ParsedBankQrPayload | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned || cleaned.length > 600) return null;

  // 1. nexusbank://pay or nexusbank://request
  if (/^nexusbank:\/\//i.test(cleaned)) {
    try {
      const normalized = cleaned.replace(/^nexusbank:\/\//i, 'https://nexusbank.local/');
      const url = new URL(normalized);
      const uid = url.searchParams.get('uid')?.trim() || '';
      if (!uid) return null;
      const curRaw = url.searchParams.get('currency')?.toLowerCase();
      const currency = curRaw === 'xp' ? 'xp' : curRaw === 'nxc' ? 'nxc' : undefined;
      const amountRaw = url.searchParams.get('amount')?.trim();
      const amountNum = amountRaw ? Number(amountRaw) : NaN;
      const amount = Number.isFinite(amountNum) && amountNum > 0 ? String(amountNum) : undefined;
      const note = url.searchParams.get('note')?.trim() || undefined;
      return { uid, currency, amount, note };
    } catch {
      return null;
    }
  }

  // 2. https://.../?nxqr=u:<uid> or ?uid=<uid>
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const url = new URL(cleaned);
      const nxqr = url.searchParams.get('nxqr')?.trim();
      if (nxqr && nxqr.startsWith('u:')) {
        const uid = nxqr.split(':')[1]?.trim();
        if (uid) return { uid };
      }
      const uid =
        url.searchParams.get('uid')?.trim() ||
        url.searchParams.get('profile')?.trim() ||
        url.searchParams.get('userId')?.trim() ||
        '';
      if (uid) return { uid };
    } catch {
      return null;
    }
  }

  // 3. nxqr:// or nexus://
  if (/^(?:nxqr|nexus):\/\//i.test(cleaned)) {
    const body = cleaned.replace(/^(?:nxqr|nexus):\/\//i, '').replace(/^\/+/, '');
    if (body.startsWith('u:')) {
      const uid = body.split(':')[1]?.trim();
      if (uid) return { uid };
    }
    const parts = body.split('/').filter(Boolean);
    if (parts.length === 2 && ['u', 'user', 'profile'].includes(parts[0].toLowerCase())) {
      return { uid: parts[1] };
    }
  }

  // 4. u:<uid> token
  if (/^u:[a-zA-Z0-9_\-]{3,128}/.test(cleaned)) {
    const uid = cleaned.split(':')[1]?.trim();
    if (uid) return { uid };
  }

  // 5. JSON payload
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      const uid = [parsed.uid, parsed.userId, parsed.profileId].find(
        (v): v is string => typeof v === 'string' && v.trim().length >= 3
      );
      if (uid) {
        const currency = parsed.currency === 'xp' ? 'xp' : parsed.currency === 'nxc' ? 'nxc' : undefined;
        const amt =
          typeof parsed.amount === 'number' || typeof parsed.amount === 'string'
            ? Number(parsed.amount)
            : NaN;
        return {
          uid: uid.trim(),
          currency,
          amount: Number.isFinite(amt) && amt > 0 ? String(amt) : undefined,
          note: typeof parsed.note === 'string' ? parsed.note.trim() : undefined,
        };
      }
    } catch {
      return null;
    }
  }

  // 6. Plain UID string
  if (/^[a-zA-Z0-9_\-]{6,128}$/.test(cleaned)) {
    return { uid: cleaned };
  }

  return null;
}

export const NexusBankQrModal: React.FC<NexusBankQrModalProps> = ({
  isOpen,
  initialMode,
  account,
  activeCard,
  onClose,
  onScannedTransferIntent,
}) => {
  const [mode, setMode] = useState<NexusBankQrModalMode>(initialMode);
  const [myQrDataUrl, setMyQrDataUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Request XP / NXC state
  const [requestCurrency, setRequestCurrency] = useState<'xp' | 'nxc'>('xp');
  const [requestAmount, setRequestAmount] = useState('250');
  const [requestNote, setRequestNote] = useState('');
  const [requestQrDataUrl, setRequestQrDataUrl] = useState('');

  // Scan state
  const [cameraState, setCameraState] = useState<'idle' | 'requesting' | 'active' | 'denied' | 'unavailable'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [scanError, setScanError] = useState('');
  const [resolvingScan, setResolvingScan] = useState(false);
  const [manualInput, setManualInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resolvingRef = useRef(false);
  const lastDecodedRef = useRef<{ raw: string; at: number }>({ raw: '', at: 0 });

  useBackOverlay(isOpen, onClose, 'nexus-bank-qr-modal');

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setScanError('');
      setCameraError(null);
    }
  }, [isOpen, initialMode]);

  const myQrPayload = useMemo(() => {
    const params = new URLSearchParams({ uid: account.uid });
    if (activeCard?.cardIdCode) params.set('card', activeCard.cardIdCode);
    return `nexusbank://pay?${params.toString()}`;
  }, [account.uid, activeCard?.cardIdCode]);

  const requestQrPayload = useMemo(() => {
    const parsedAmt = Number(requestAmount);
    const params = new URLSearchParams({
      uid: account.uid,
      currency: requestCurrency,
    });
    if (Number.isFinite(parsedAmt) && parsedAmt > 0) {
      params.set('amount', String(parsedAmt));
    }
    if (requestNote.trim()) {
      params.set('note', requestNote.trim().slice(0, 120));
    }
    return `nexusbank://request?${params.toString()}`;
  }, [account.uid, requestCurrency, requestAmount, requestNote]);

  useEffect(() => {
    if (!isOpen || mode !== 'my_qr') return;
    let cancelled = false;
    void generateQrDataUrl(myQrPayload, 340)
      .then((url) => {
        if (!cancelled) setMyQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, myQrPayload]);

  useEffect(() => {
    if (!isOpen || mode !== 'request_xp') return;
    let cancelled = false;
    void generateQrDataUrl(requestQrPayload, 340)
      .then((url) => {
        if (!cancelled) setRequestQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, requestQrPayload]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleResolvedRawQr = useCallback(
    async (raw: string) => {
      if (resolvingRef.current) return;
      const parsed = parseBankQrPayload(raw);
      if (!parsed) {
        setScanError('QR code does not contain a recognized NEXUS BANK payment or User ID.');
        return;
      }
      if (parsed.uid === account.uid) {
        setScanError('You cannot transfer funds to your own account.');
        return;
      }
      resolvingRef.current = true;
      setResolvingScan(true);
      setScanError('');
      try {
        const matches = await searchBankRecipients(parsed.uid);
        const exact = matches.find((m) => m.uid === parsed.uid) || matches[0];
        if (!exact) {
          setScanError('No active NEXUS BANK recipient matches this QR code.');
          return;
        }
        stopCamera();
        onScannedTransferIntent({
          recipient: exact,
          currency: parsed.currency || 'xp',
          amount: parsed.amount,
          note: parsed.note,
        });
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Unable to resolve recipient from QR code.');
      } finally {
        resolvingRef.current = false;
        setResolvingScan(false);
      }
    },
    [account.uid, onScannedTransferIntent, stopCamera]
  );

  useEffect(() => {
    if (!isOpen || mode !== 'scan') {
      stopCamera();
      setCameraState('idle');
      return;
    }

    let cancelled = false;
    let lastTick = 0;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError('Live camera scanning is unavailable here. Upload a QR image or paste a code below.');
        return;
      }

      setCameraState('requesting');
      setCameraError(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraState('active');

        const scanFrame = (ts: number) => {
          if (cancelled) return;
          if (!resolvingRef.current && ts - lastTick >= 100) {
            lastTick = ts;
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (
              video &&
              canvas &&
              video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA &&
              video.videoWidth > 0 &&
              video.videoHeight > 0
            ) {
              const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
              const w = Math.max(120, Math.round(video.videoWidth * scale));
              const h = Math.max(120, Math.round(video.videoHeight * scale));
              if (canvas.width !== w) canvas.width = w;
              if (canvas.height !== h) canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const decoded = jsQR(imgData.data, w, h, {
                  inversionAttempts: 'attemptBoth',
                });
                if (decoded?.data) {
                  const now = Date.now();
                  if (
                    decoded.data !== lastDecodedRef.current.raw ||
                    now - lastDecodedRef.current.at > 2500
                  ) {
                    lastDecodedRef.current = { raw: decoded.data, at: now };
                    void handleResolvedRawQr(decoded.data);
                  }
                }
              }
            }
          }
          if (!cancelled) {
            rafRef.current = requestAnimationFrame(scanFrame);
          }
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraState('denied');
          setCameraError('Camera access was denied. Enable permission or upload a QR image below.');
        } else {
          setCameraState('unavailable');
          setCameraError('Unable to open device camera. Upload a QR image or enter code below.');
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, mode, facingMode, handleResolvedRawQr, stopCamera]);

  if (!isOpen) return null;

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQr = (dataUrl: string, filename: string) => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanError('');
    try {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 900 / Math.max(img.width, img.height));
          canvas.width = Math.max(64, Math.round(img.width * scale));
          canvas.height = Math.max(64, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setScanError('Failed to process uploaded image.');
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(data.data, canvas.width, canvas.height, {
            inversionAttempts: 'attemptBoth',
          });
          if (!decoded?.data) {
            setScanError('No readable QR code was detected in that image.');
            return;
          }
          void handleResolvedRawQr(decoded.data);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        setScanError('Could not load the selected image file.');
      };
      img.src = objectUrl;
    } catch {
      setScanError('Failed to scan uploaded QR image.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1230] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-[#0B1118] border border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">NEXUS BANK QR &amp; Request</h2>
              <p className="text-[11px] text-slate-400 truncate">
                Instant QR payments, XP requests, and camera scanner
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 flex items-center justify-center text-slate-400 hover:text-white transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-800/60 grid grid-cols-3 gap-2 shrink-0 bg-[#080D13]">
          {(
            [
              { id: 'scan', label: 'Scan QR', icon: ScanLine },
              { id: 'my_qr', label: 'My Card QR', icon: QrCode },
              { id: 'request_xp', label: 'Request XP', icon: Sparkles },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#25D366] text-slate-950 font-bold'
                    : 'bg-slate-900/90 text-slate-300 border border-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 custom-scrollbar">
          {mode === 'my_qr' && (
            <div className="space-y-4 text-center">
              <div className="p-4 rounded-2xl bg-[#0F1722] border border-slate-800 inline-flex flex-col items-center gap-3 mx-auto">
                <div className="p-3 rounded-2xl bg-white shadow-lg">
                  {myQrDataUrl ? (
                    <img
                      src={myQrDataUrl}
                      alt="My NEXUS BANK QR Code"
                      className="w-52 h-52 object-contain"
                    />
                  ) : (
                    <div className="w-52 h-52 flex items-center justify-center text-slate-400">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  )}
                </div>
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-white">{account.displayName}</div>
                  <div className="text-[11px] font-mono text-emerald-400">
                    {activeCard ? `${activeCard.title} • ${activeCard.cardIdCode}` : `UID: ${account.uid}`}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-left text-xs">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <span className="text-[10px] text-slate-400 uppercase block">Available XP</span>
                  <span className="font-mono font-bold text-emerald-400 tabular-nums">
                    {account.xpAvailable.toLocaleString()} XP
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                  <span className="text-[10px] text-slate-400 uppercase block">Account Status</span>
                  <span className="font-bold text-white uppercase">{account.status}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy('uid', account.uid)}
                  className="flex-1 min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 flex items-center justify-center gap-1.5"
                >
                  {copiedKey === 'uid' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  {copiedKey === 'uid' ? 'User ID Copied' : 'Copy User ID'}
                </button>
                <button
                  type="button"
                  disabled={!myQrDataUrl}
                  onClick={() => handleDownloadQr(myQrDataUrl, `nexus-bank-qr-${account.uid.slice(0, 8)}.png`)}
                  className="flex-1 min-h-[44px] px-3 py-2.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  Save QR Image
                </button>
              </div>
            </div>
          )}

          {mode === 'request_xp' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setRequestCurrency('xp')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                    requestCurrency === 'xp'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  Request XP
                </button>
                <button
                  type="button"
                  onClick={() => setRequestCurrency('nxc')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                    requestCurrency === 'nxc'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  Request NXC
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs text-slate-300">
                  Requested Amount ({requestCurrency.toUpperCase()})
                  <input
                    type="number"
                    min="1"
                    step={requestCurrency === 'nxc' ? '0.01' : '1'}
                    value={requestAmount}
                    onChange={(e) => setRequestAmount(e.target.value)}
                    className="mt-1.5 w-full h-11 px-3 rounded-xl bg-slate-900 border border-slate-700 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                </label>
                <label className="block text-xs text-slate-300">
                  Note (Optional)
                  <input
                    type="text"
                    maxLength={80}
                    value={requestNote}
                    onChange={(e) => setRequestNote(e.target.value)}
                    placeholder="e.g. Match split"
                    className="mt-1.5 w-full h-11 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </label>
              </div>

              <div className="p-4 rounded-2xl bg-[#0F1722] border border-slate-800 flex flex-col items-center gap-3 text-center">
                <div className="p-3 rounded-2xl bg-white">
                  {requestQrDataUrl ? (
                    <img
                      src={requestQrDataUrl}
                      alt="Payment Request QR"
                      className="w-44 h-44 object-contain"
                    />
                  ) : (
                    <div className="w-44 h-44 flex items-center justify-center text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  )}
                </div>
                <div className="text-xs text-slate-300">
                  Friends scanning this QR will open <strong className="text-emerald-400">Transfer &rarr; Send</strong> pre-filled with{' '}
                  <span className="font-mono font-bold text-white">
                    {Number(requestAmount) > 0 ? `${Number(requestAmount).toLocaleString()} ${requestCurrency.toUpperCase()}` : requestCurrency.toUpperCase()}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy('req', requestQrPayload)}
                  className="flex-1 min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 hover:border-emerald-500/50 flex items-center justify-center gap-1.5"
                >
                  {copiedKey === 'req' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  {copiedKey === 'req' ? 'Request Link Copied' : 'Copy Request Code'}
                </button>
                <button
                  type="button"
                  disabled={!requestQrDataUrl}
                  onClick={() => handleDownloadQr(requestQrDataUrl, `nexus-request-${requestCurrency}.png`)}
                  className="flex-1 min-h-[44px] px-3 py-2.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  Download Request QR
                </button>
              </div>
            </div>
          )}

          {mode === 'scan' && (
            <div className="space-y-4">
              {scanError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{scanError}</span>
                </div>
              )}

              <div className="relative rounded-2xl bg-black border border-slate-800 overflow-hidden aspect-[4/3] flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${cameraState === 'active' ? 'opacity-100' : 'opacity-0'}`}
                />
                <canvas ref={canvasRef} className="hidden" />

                {cameraState === 'active' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-48 h-48 rounded-2xl border-2 border-[#25D366] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                  </div>
                )}

                {cameraState !== 'active' && (
                  <div className="absolute inset-0 p-5 flex flex-col items-center justify-center text-center gap-2.5">
                    {cameraState === 'requesting' ? (
                      <>
                        <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
                        <p className="text-xs text-slate-300">Starting camera...</p>
                      </>
                    ) : (
                      <>
                        <Camera className="w-8 h-8 text-slate-500" />
                        <p className="text-xs text-slate-300 max-w-xs">
                          {cameraError || 'Camera preview inactive. Upload a QR image or paste a code below.'}
                        </p>
                      </>
                    )}
                  </div>
                )}

                {resolvingScan && (
                  <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2">
                    <Loader2 className="w-7 h-7 animate-spin text-[#25D366]" />
                    <span className="text-xs font-semibold text-white">Verifying recipient...</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4" /> Flip Camera
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5"
                >
                  <ImageUp className="w-4 h-4" /> Upload QR Image
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualInput.trim()) void handleResolvedRawQr(manualInput);
                }}
                className="flex gap-2 pt-2 border-t border-slate-800"
              >
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Or paste NEXUS User ID / nexusbank:// link"
                  className="flex-1 h-11 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={!manualInput.trim() || resolvingScan}
                  className="min-h-[44px] px-4 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" /> Pay
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
