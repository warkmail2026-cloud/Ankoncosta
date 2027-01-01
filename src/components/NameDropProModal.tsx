import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Flag,
  History,
  ImagePlus,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Nfc,
  Phone,
  QrCode,
  Radio,
  RefreshCw,
  ScanLine,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Wifi,
  X,
} from 'lucide-react';
import { useBackOverlay } from '../contexts/NavigationContext';
import type {
  ContactRecord,
  DiscoverProfile,
  NameDropAdminConfig,
  NameDropExchangedCard,
  NameDropFieldKey,
  NameDropFieldSelection,
  NameDropHistoryRecord,
  NameDropSessionView,
  NameDropShareIntent,
  NameDropTransportMethod,
  PublicUserRecord,
  UserProfile,
} from '../types';
import {
  createNameDropSession,
  DEFAULT_NAMEDROP_FIELD_SELECTION,
  deleteNameDropHistoryRecord,
  detectNameDropCapabilities,
  exchangedCardToPublicUserRecord,
  fetchNameDropPublicConfig,
  generateNameDropQrDataUrl,
  joinNameDropSession,
  openNativeNfcSettings,
  respondToNameDropSession,
  saveNameDropHistoryRecord,
  startNativeProximitySensors,
  startWebNfcScan,
  stopNativeProximitySensors,
  submitNameDropAbuseReport,
  subscribeNameDropHistory,
  subscribeNameDropSessionStream,
  triggerIosCoreNfcScan,
  triggerNameDropHaptic,
  updateNameDropSelection,
  writeWebNfcUrl,
  type NameDropDeviceCapabilities,
} from '../services/nameDropService';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface NameDropProModalProps {
  isOpen: boolean;
  initialToken?: string | null;
  onClose: () => void;
  currentUid: string;
  profile: UserProfile;
  isVerified: boolean;
  savedContacts: ContactRecord[];
  blockedUids: Set<string>;
  onAddContact: (peer: PublicUserRecord) => Promise<void>;
  onRemoveContact: (contactUid: string) => Promise<void>;
  onBlockUser: (peer: { uid: string; fullName: string; username: string }) => Promise<void>;
  onStartChat: (peer: DiscoverProfile) => Promise<void> | void;
}

type ModalMode = 'drop' | 'scan' | 'history';

const FIELD_DEFS: Array<{ key: NameDropFieldKey; label: string; sensitive?: boolean }> = [
  { key: 'photo', label: 'Profile Photo' },
  { key: 'displayName', label: 'Display Name' },
  { key: 'nexusId', label: 'NEXUS ID' },
  { key: 'username', label: 'Username' },
  { key: 'bio', label: 'Bio' },
  { key: 'profileLink', label: 'Profile Link' },
  { key: 'qrCard', label: 'QR Identity Card' },
  { key: 'phone', label: 'Phone Number', sensitive: true },
  { key: 'email', label: 'Email Address', sensitive: true },
];

const PARTICLE_DOTS = [
  { x: '18%', y: '22%', delay: 0 },
  { x: '82%', y: '26%', delay: 0.4 },
  { x: '26%', y: '72%', delay: 0.8 },
  { x: '76%', y: '68%', delay: 1.2 },
  { x: '50%', y: '14%', delay: 1.6 },
  { x: '48%', y: '84%', delay: 0.6 },
];

export const NameDropProModal: React.FC<NameDropProModalProps> = ({
  isOpen,
  initialToken = null,
  onClose,
  currentUid,
  profile,
  isVerified,
  savedContacts,
  blockedUids,
  onAddContact,
  onRemoveContact,
  onBlockUser,
  onStartChat,
}) => {
  useBackOverlay(isOpen, onClose, 'nexus_namedrop_pro');

  const [mode, setMode] = useState<ModalMode>('drop');
  const [showCompatInfo, setShowCompatInfo] = useState(false);
  const [caps, setCaps] = useState<NameDropDeviceCapabilities>(() => detectNameDropCapabilities());
  const [adminConfig, setAdminConfig] = useState<NameDropAdminConfig | null>(null);

  // Two-way selection & intent
  const [intent, setIntent] = useState<NameDropShareIntent>('mutual');
  const [selectedFields, setSelectedFields] = useState<NameDropFieldSelection>(
    DEFAULT_NAMEDROP_FIELD_SELECTION
  );

  // Active live pairing session
  const [session, setSession] = useState<NameDropSessionView | null>(null);
  const [qrImageUrl, setQrImageUrl] = useState<string>('');
  const [countdownSec, setCountdownSec] = useState<number>(0);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [respondBusy, setRespondBusy] = useState(false);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [discoveredBlePeers, setDiscoveredBlePeers] = useState<
    Array<{ shortCode: string; rssi?: number }>
  >([]);

  // Camera QR Scanner state
  const [cameraState, setCameraState] = useState<
    'idle' | 'requesting' | 'active' | 'denied' | 'unavailable'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileScanRef = useRef<HTMLInputElement | null>(null);
  const joiningRef = useRef(false);

  // History & Contact Card actions
  const [history, setHistory] = useState<NameDropHistoryRecord[]>([]);
  const [savingContactUid, setSavingContactUid] = useState<string | null>(null);
  const [addedToContactsIds, setAddedToContactsIds] = useState<Set<string>>(() => new Set());
  const [reportTarget, setReportTarget] = useState<{
    sessionId: string;
    reportedUid: string;
    name: string;
    transport: NameDropTransportMethod;
  } | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  // Feedback banners
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [nfcWriting, setNfcWriting] = useState(false);

  const webNfcAbortRef = useRef<AbortController | null>(null);
  const savedHistorySessionsRef = useRef<Set<string>>(new Set());
  const prevStatusRef = useRef<string | null>(null);

  const contactUidSet = useMemo(
    () => new Set(savedContacts.map((c) => c.contactUid)),
    [savedContacts]
  );

  // Refresh device capabilities & public Admin policy on open
  useEffect(() => {
    if (!isOpen) return;
    setCaps(detectNameDropCapabilities());
    void fetchNameDropPublicConfig()
      .then((cfg) => {
        setAdminConfig(cfg);
      })
      .catch(() => {});
  }, [isOpen]);

  // Subscribe to owner NameDrop sharing history in Firestore
  useEffect(() => {
    if (!isOpen || !currentUid) return;
    return subscribeNameDropHistory(currentUid, setHistory);
  }, [isOpen, currentUid]);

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
    setCameraState('idle');
  }, []);

  const stopAllRadios = useCallback(() => {
    if (webNfcAbortRef.current) {
      webNfcAbortRef.current.abort();
      webNfcAbortRef.current = null;
    }
    stopNativeProximitySensors();
    stopCamera();
  }, [stopCamera]);

  // Strict cleanup on unmount / close / tab hidden (battery + security hygiene)
  useEffect(() => {
    if (!isOpen) {
      stopAllRadios();
      setSession(null);
      setQrImageUrl('');
      setErrorMsg('');
      setNoticeMsg('');
      prevStatusRef.current = null;
      return;
    }
    const handleVisibility = () => {
      if (document.hidden) {
        stopAllRadios();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      stopAllRadios();
    };
  }, [isOpen, stopAllRadios]);

  // Live SSE + poll subscription for active pairing session
  useEffect(() => {
    if (!isOpen || !session?.sessionId) return;
    return subscribeNameDropSessionStream(
      session.sessionId,
      (updated) => {
        setSession(updated);
      },
      () => {}
    );
  }, [isOpen, session?.sessionId]);

  // Track status transitions for haptic feedback + auto-record mutually approved history
  useEffect(() => {
    if (!session) {
      prevStatusRef.current = null;
      return;
    }
    const prev = prevStatusRef.current;
    prevStatusRef.current = session.status;

    if (prev !== 'connected' && session.status === 'connected') {
      triggerNameDropHaptic('pulse');
      setNoticeMsg('Phone connected! Review the details and confirm to exchange.');
    } else if (prev !== 'completed' && session.status === 'completed') {
      triggerNameDropHaptic('success');
      stopAllRadios();
      setNoticeMsg('NameDrop exchange completed!');

      // Persist owner-only sharing history record once
      if (
        session.receivedCard &&
        !savedHistorySessionsRef.current.has(session.sessionId)
      ) {
        savedHistorySessionsRef.current.add(session.sessionId);
        const dir =
          session.myDeliveredCard && session.receivedCard
            ? 'mutual'
            : session.receivedCard
              ? 'received'
              : 'sent';
        void saveNameDropHistoryRecord(
          currentUid,
          session.sessionId,
          session.receivedCard,
          session.transport,
          dir
        ).catch(() => {});
      }
    } else if (prev !== 'cancelled' && session.status === 'cancelled') {
      triggerNameDropHaptic('error');
      stopAllRadios();
    }
  }, [session, currentUid, stopAllRadios]);

  // Generate QR code image whenever qrLink updates
  useEffect(() => {
    if (!session?.qrLink) {
      setQrImageUrl('');
      return;
    }
    let cancelled = false;
    void generateNameDropQrDataUrl(session.qrLink)
      .then((url) => {
        if (!cancelled) setQrImageUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session?.qrLink]);

  // Countdown timer for waiting / connected session expiration
  useEffect(() => {
    if (!session || (session.status !== 'waiting' && session.status !== 'connected')) {
      setCountdownSec(0);
      return;
    }
    const updateTick = () => {
      const rem = Math.max(0, Math.ceil((session.expiresAtMs - Date.now()) / 1000));
      setCountdownSec(rem);
    };
    updateTick();
    const timer = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  const handleJoinWithRawInput = useCallback(
    async (raw: string, transport: NameDropTransportMethod = 'qr') => {
      if (!raw.trim() || joiningRef.current) return;
      joiningRef.current = true;
      setSessionBusy(true);
      setErrorMsg('');
      setNoticeMsg('');
      try {
        const joined = await joinNameDropSession({
          rawInput: raw.trim(),
          profile,
          uid: currentUid,
          isVerified,
          platform: caps.platformType,
          transport,
          intent,
          selectedFields,
        });
        stopCamera();
        setSession(joined);
        setMode('drop');
        triggerNameDropHaptic('pulse');
      } catch (err) {
        triggerNameDropHaptic('error');
        setErrorMsg(err instanceof Error ? err.message : 'Unable to connect to NameDrop session.');
      } finally {
        joiningRef.current = false;
        setSessionBusy(false);
      }
    },
    [profile, currentUid, isVerified, caps.platformType, intent, selectedFields, stopCamera]
  );

  // Auto-join when launched from ?nxnd= deep link or NFC tap intent
  useEffect(() => {
    if (!isOpen || !initialToken) return;
    void handleJoinWithRawInput(initialToken, 'link');
  }, [isOpen, initialToken, handleJoinWithRawInput]);

  // Listen for native Android/iOS NFC + BLE nearby events dispatched into window
  useEffect(() => {
    if (!isOpen) return;
    const onNfcToken = (ev: Event) => {
      const detail = (ev as CustomEvent<{ raw?: string }>).detail;
      if (detail?.raw) {
        void handleJoinWithRawInput(detail.raw, 'nfc');
      }
    };
    const onBlePeer = (ev: Event) => {
      const detail = (ev as CustomEvent<{ shortCode?: string; rssi?: number }>).detail;
      const code = detail?.shortCode;
      if (!code) return;
      setDiscoveredBlePeers((prev) => {
        if (prev.some((p) => p.shortCode === code)) return prev;
        return [{ shortCode: code, rssi: detail?.rssi }, ...prev].slice(0, 6);
      });
    };
    window.addEventListener('nexus-namedrop-nfc-token', onNfcToken);
    window.addEventListener('nexus-namedrop-ble-peer', onBlePeer);
    return () => {
      window.removeEventListener('nexus-namedrop-nfc-token', onNfcToken);
      window.removeEventListener('nexus-namedrop-ble-peer', onBlePeer);
    };
  }, [isOpen, handleJoinWithRawInput]);

  // Start NFC & BLE proximity listeners only while waiting/scanning inside modal
  useEffect(() => {
    if (!isOpen || !session || session.status !== 'waiting') return;
    const allowNfc = adminConfig ? adminConfig.nfcEnabled : true;
    const allowNearby = adminConfig ? adminConfig.nearbyDiscoveryEnabled : true;

    startNativeProximitySensors({
      shortCode: session.shortCode,
      pairingUrl: session.qrLink,
      allowNfc,
      allowNearby,
    });

    if (allowNfc && caps.webNfcSupported) {
      const abort = new AbortController();
      webNfcAbortRef.current = abort;
      void startWebNfcScan(abort.signal, (raw) => {
        void handleJoinWithRawInput(raw, 'nfc');
      }).catch(() => {});
    }

    return () => {
      if (webNfcAbortRef.current) {
        webNfcAbortRef.current.abort();
        webNfcAbortRef.current = null;
      }
      stopNativeProximitySensors();
    };
  }, [isOpen, session, adminConfig, caps.webNfcSupported, handleJoinWithRawInput]);

  // Camera QR scanner loop when in `scan` mode
  useEffect(() => {
    if (!isOpen || mode !== 'scan') {
      stopCamera();
      return;
    }

    let cancelled = false;
    let lastTick = 0;

    const startCam = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError('Camera unavailable here. Upload a QR screenshot or enter the 6-character code below.');
        return;
      }
      setCameraState('requesting');
      setCameraError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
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

        const tick = (ts: number) => {
          if (cancelled) return;
          if (!joiningRef.current && ts - lastTick >= 100) {
            lastTick = ts;
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (video && canvas && video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
              const scale = Math.min(1, 640 / Math.max(video.videoWidth || 1, video.videoHeight || 1));
              const w = Math.max(120, Math.round((video.videoWidth || 320) * scale));
              const h = Math.max(120, Math.round((video.videoHeight || 320) * scale));
              if (canvas.width !== w) canvas.width = w;
              if (canvas.height !== h) canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
                if (decoded?.data) {
                  void handleJoinWithRawInput(decoded.data, 'qr');
                }
              }
            }
          }
          if (!cancelled) rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        setCameraState(name === 'NotAllowedError' ? 'denied' : 'unavailable');
        setCameraError(
          name === 'NotAllowedError'
            ? 'Camera permission denied. Enable camera access or enter the pairing code below.'
            : 'Camera could not start. Upload a QR screenshot or enter the pairing code below.'
        );
      }
    };

    void startCam();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, mode, facingMode, handleJoinWithRawInput, stopCamera]);

  async function handleStartSession(selectedIntent: NameDropShareIntent) {
    setIntent(selectedIntent);
    setSessionBusy(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const created = await createNameDropSession({
        profile,
        uid: currentUid,
        isVerified,
        platform: caps.platformType,
        transport: caps.recommendedTransport,
        intent: selectedIntent,
        selectedFields,
      });
      setSession(created);
      setMode('drop');
      triggerNameDropHaptic('pulse');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start NameDrop session.');
    } finally {
      setSessionBusy(false);
    }
  }

  async function handleToggleField(key: NameDropFieldKey) {
    if (adminConfig && !adminConfig.allowedFields[key]) return;
    const nextFields: NameDropFieldSelection = {
      ...selectedFields,
      [key]: !selectedFields[key],
    };
    setSelectedFields(nextFields);
    if (session && (session.status === 'waiting' || session.status === 'connected')) {
      try {
        const updated = await updateNameDropSelection({
          sessionId: session.sessionId,
          intent,
          selectedFields: nextFields,
        });
        setSession(updated);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to update field selection.');
      }
    }
  }

  async function handleChangeIntent(nextIntent: NameDropShareIntent) {
    setIntent(nextIntent);
    if (session && (session.status === 'waiting' || session.status === 'connected')) {
      try {
        const updated = await updateNameDropSelection({
          sessionId: session.sessionId,
          intent: nextIntent,
          selectedFields,
        });
        setSession(updated);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to switch sharing mode.');
      }
    }
  }

  async function handleRespond(action: 'approve' | 'reject') {
    if (!session) return;
    setRespondBusy(true);
    setErrorMsg('');
    try {
      const updated = await respondToNameDropSession({
        sessionId: session.sessionId,
        action,
        intent,
        selectedFields,
      });
      setSession(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process confirmation.');
    } finally {
      setRespondBusy(false);
    }
  }

  async function handleScanImageUpload(file?: File) {
    if (!file) return;
    setErrorMsg('');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not read uploaded QR image.'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 960 / Math.max(img.width || 1, img.height || 1));
      canvas.width = Math.max(100, Math.round(img.width * scale));
      canvas.height = Math.max(100, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Image processing failed.');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(data.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (!decoded?.data) {
        throw new Error('No NEXUS NameDrop QR code found in this image.');
      }
      await handleJoinWithRawInput(decoded.data, 'qr');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'QR image decode failed.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function handleWriteNfcTag() {
    if (!session?.qrLink) return;
    setNfcWriting(true);
    setErrorMsg('');
    try {
      await writeWebNfcUrl(session.qrLink);
      triggerNameDropHaptic('success');
      setNoticeMsg('NFC tag written! Hold another phone close to pair immediately.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not write to NFC tag.');
    } finally {
      setNfcWriting(false);
    }
  }

  async function handleAddExchangedToContacts(card: NameDropExchangedCard) {
    setSavingContactUid(card.uid);
    setErrorMsg('');
    try {
      const pub = exchangedCardToPublicUserRecord(card);
      await onAddContact(pub);
      setAddedToContactsIds((prev) => new Set(prev).add(card.uid));
      triggerNameDropHaptic('success');
      setNoticeMsg(`${card.displayName} added to your NEXUS Contacts.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add contact.');
    } finally {
      setSavingContactUid(null);
    }
  }

  async function handleStartChatWithCard(card: {
    uid: string;
    displayName: string;
    username: string;
    avatarUrl?: string;
    avatarColor: string;
    verified?: boolean;
    bio?: string;
  }) {
    const cleanUser = card.username.replace(/^@+/, '');
    onClose();
    await onStartChat({
      uid: card.uid,
      fullName: card.displayName,
      username: `@${cleanUser}`,
      usernameLower: cleanUser.toLowerCase(),
      avatarUrl: card.avatarUrl,
      avatarColor: card.avatarColor || '#00A884',
      about: card.bio || '',
      verified: Boolean(card.verified),
      accountPrivacy: 'public',
      discoverable: true,
      followersCount: 0,
      followingCount: 0,
      postsCount: 0,
      online: false,
      lastSeenText: 'Connected via NameDrop',
    });
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportTarget || reportReason.trim().length < 3) return;
    setReportBusy(true);
    try {
      await submitNameDropAbuseReport({
        sessionId: reportTarget.sessionId,
        reportedUid: reportTarget.reportedUid,
        reason: reportReason.trim(),
        transport: reportTarget.transport,
      });
      setReportTarget(null);
      setReportReason('');
      setNoticeMsg('Abuse report submitted securely to NEXUS moderators.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setReportBusy(false);
    }
  }

  if (!isOpen) return null;

  const isInitiator = session ? session.initiator.uid === currentUid : true;
  const selfParticipant = session
    ? isInitiator
      ? session.initiator
      : session.peer
    : null;
  const otherParticipant = session
    ? isInitiator
      ? session.peer
      : session.initiator
    : null;

  const featureDisabledByAdmin = adminConfig && !adminConfig.enabled;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#060B0F] text-[#E9EDEF] overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="NEXUS NameDrop Pro"
    >
      {/* Ambient Neon Emerald & Subtle Gold Aura Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[620px] h-[620px] rounded-full blur-[120px] opacity-25"
          style={{
            background:
              'radial-gradient(circle, rgba(37,211,102,0.55) 0%, rgba(245,158,11,0.22) 50%, transparent 72%)',
          }}
        />
        <div
          className="absolute -bottom-40 left-1/2 -translate-x-1/2 w-[540px] h-[540px] rounded-full blur-[120px] opacity-20"
          style={{
            background:
              'radial-gradient(circle, rgba(245,158,11,0.45) 0%, rgba(0,168,132,0.28) 52%, transparent 72%)',
          }}
        />
        {(session?.status === 'waiting' || session?.status === 'connected') &&
          PARTICLE_DOTS.map((dot, idx) => (
            <motion.span
              key={idx}
              className="absolute w-1.5 h-1.5 rounded-full bg-[#25D366]/70"
              style={{ left: dot.x, top: dot.y }}
              animate={{ y: [-8, 8, -8], opacity: [0.25, 0.9, 0.25], scale: [0.85, 1.3, 0.85] }}
              transition={{ duration: 3.2, delay: dot.delay, repeat: Infinity, ease: 'easeInOut' }}
            />
          ))}
      </div>

      {/* Edge-to-Edge Header */}
      <header className="relative z-10 shrink-0 px-3 sm:px-5 pt-3 pb-2.5 border-b border-white/10 bg-[#0B141A]/80 backdrop-blur-xl">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-white/10 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-[#25D366] shrink-0" />
                <h1 className="text-base sm:text-lg font-display font-bold tracking-tight truncate">
                  NEXUS NameDrop Pro
                </h1>
              </div>
              <p className="text-[11px] text-[#8696A0] truncate">
                Encrypted phone-to-phone contact exchange
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowCompatInfo((v) => !v)}
            className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium flex items-center gap-1.5 shrink-0"
          >
            <Smartphone className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Device Compatibility</span>
            <span className="sm:hidden">Device</span>
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-3xl mx-auto mt-2.5 grid grid-cols-3 gap-1.5 bg-white/5 p-1 rounded-xl">
          {[
            { id: 'drop' as const, label: 'NameDrop', icon: Sparkles },
            { id: 'scan' as const, label: 'Scan & Connect', icon: ScanLine },
            { id: 'history' as const, label: `History (${history.length})`, icon: History },
          ].map((t) => {
            const Icon = t.icon;
            const active = mode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  active
                    ? 'bg-gradient-to-r from-[#25D366] to-[#00A884] text-[#060B0F] shadow-lg'
                    : 'text-[#8696A0] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Expandable Honest Compatibility Drawer */}
      {showCompatInfo && (
        <div className="relative z-20 shrink-0 bg-[#111B21]/95 border-b border-amber-400/25 px-4 py-3 text-xs">
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-300 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4" />
                <span>
                  Runtime: {caps.platformType.replace('_', ' ').toUpperCase()} ({caps.runtime.toUpperCase()})
                </span>
              </span>
              <button
                type="button"
                onClick={() => setShowCompatInfo(false)}
                className="text-[#8696A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px]">
              <span className={caps.nfcEnabled ? 'text-[#25D366]' : 'text-[#8696A0]'}>
                NFC: {caps.nfcEnabled ? 'Ready' : caps.nfcSupported ? 'Off in Settings' : 'Unsupported'}
              </span>
              <span className={caps.nearbyBleSupported ? 'text-[#25D366]' : 'text-[#8696A0]'}>
                Nearby BLE/Multipeer: {caps.nearbyBleSupported ? 'Available' : 'App Only'}
              </span>
              <span className={caps.cameraQrSupported ? 'text-[#25D366]' : 'text-rose-400'}>
                Camera QR: {caps.cameraQrSupported ? 'Supported' : 'Blocked/Unavailable'}
              </span>
            </div>
            <p className="text-[11px] text-[#AEBAC1] leading-relaxed">{caps.explanation}</p>
            {caps.os === 'android' && caps.runtime === 'native_apk' && caps.nfcSupported && !caps.nfcEnabled && (
              <button
                type="button"
                onClick={() => openNativeNfcSettings()}
                className="px-3 py-1.5 rounded-lg bg-amber-400/15 text-amber-300 border border-amber-400/30 font-semibold"
              >
                Open Android NFC Settings
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Scrollable Viewport */}
      <main className="relative z-10 flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 sm:px-5 py-4">
        <div className="max-w-3xl mx-auto space-y-4 pb-8">
          {featureDisabledByAdmin && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              NEXUS NameDrop Pro is currently paused by your workspace administrator.
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{errorMsg}</span>
              </span>
              <button type="button" onClick={() => setErrorMsg('')} aria-label="Dismiss error">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {noticeMsg && (
            <div className="p-3 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 text-xs text-[#25D366] flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{noticeMsg}</span>
              </span>
              <button type="button" onClick={() => setNoticeMsg('')} aria-label="Dismiss notice">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* ==============================================================
              MODE 1: DROP / ACTIVE CONNECTION HANDSHAKE
             ============================================================== */}
          {mode === 'drop' && (
            <>
              {/* IDLE LAUNCHER */}
              {!session && (
                <div className="space-y-5">
                  {/* Floating Center Avatar Stage */}
                  <div className="py-6 flex flex-col items-center text-center relative">
                    <div className="relative flex items-center justify-center">
                      <motion.div
                        className="absolute w-44 h-44 rounded-full border border-[#25D366]/35"
                        animate={{ scale: [0.95, 1.18, 0.95], opacity: [0.6, 0.15, 0.6] }}
                        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
                      />
                      <motion.div
                        className="absolute w-36 h-36 rounded-full border border-amber-400/35"
                        animate={{ scale: [1.02, 0.9, 1.02], opacity: [0.3, 0.7, 0.3] }}
                        transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                      />
                      <div className="relative p-1.5 rounded-full bg-gradient-to-tr from-[#25D366] via-emerald-300 to-amber-400 shadow-[0_0_40px_rgba(37,211,102,0.35)]">
                        <Avatar
                          src={profile.avatar}
                          name={profile.name}
                          color={profile.avatarColor}
                          size="xl"
                        />
                      </div>
                    </div>

                    <div className="mt-5 flex items-center justify-center gap-1.5">
                      <h2 className="text-lg font-display font-bold">{profile.name}</h2>
                      {isVerified && <VerifiedBadge size="md" />}
                    </div>
                    <p className="text-xs text-[#8696A0]">
                      @{profile.username.replace(/^@+/, '')} · NX-{currentUid.slice(0, 8).toUpperCase()}
                    </p>
                    <p className="mt-2 text-xs text-[#AEBAC1] max-w-md">{caps.explanation}</p>

                    {/* Primary Two-Way Launch Actions */}
                    <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-md">
                      <button
                        type="button"
                        disabled={sessionBusy || Boolean(featureDisabledByAdmin)}
                        onClick={() => void handleStartSession('share')}
                        className="h-12 px-4 rounded-2xl bg-gradient-to-r from-[#25D366] to-[#00A884] text-[#060B0F] text-sm font-bold shadow-[0_8px_28px_rgba(37,211,102,0.3)] hover:brightness-105 disabled:opacity-50 flex items-center justify-center gap-2 transition-all"
                      >
                        {sessionBusy && intent === 'share' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Share2 className="w-4 h-4" />
                        )}
                        <span>SHARE MY PROFILE</span>
                      </button>

                      <button
                        type="button"
                        disabled={sessionBusy || Boolean(featureDisabledByAdmin)}
                        onClick={() => setMode('scan')}
                        className="h-12 px-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-amber-400/35 text-amber-200 text-sm font-bold flex items-center justify-center gap-2 transition-all"
                      >
                        <ScanLine className="w-4 h-4 text-amber-400" />
                        <span>RECEIVE PROFILE</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={sessionBusy || Boolean(featureDisabledByAdmin)}
                      onClick={() => void handleStartSession('mutual')}
                      className="mt-2.5 text-xs font-semibold text-[#25D366] hover:underline flex items-center gap-1.5"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>Or start a Two-Way Share &amp; Receive Exchange</span>
                    </button>
                  </div>

                  {/* Pre-Share Privacy Field Selector */}
                  <section className="p-4 rounded-2xl bg-[#111B21]/85 border border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#25D366]">
                          Choose Info You Want to Share
                        </h3>
                        <p className="text-[11px] text-[#8696A0]">
                          Phone &amp; email stay hidden unless explicitly checked and approved.
                        </p>
                      </div>
                      <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {FIELD_DEFS.map((field) => {
                        const adminBlocked = adminConfig ? !adminConfig.allowedFields[field.key] : false;
                        const active = !adminBlocked && selectedFields[field.key];
                        return (
                          <button
                            key={field.key}
                            type="button"
                            disabled={adminBlocked}
                            onClick={() => void handleToggleField(field.key)}
                            className={`p-2.5 rounded-xl border text-left text-xs transition-all flex items-center justify-between gap-2 ${
                              adminBlocked
                                ? 'bg-white/5 border-white/5 text-[#8696A0]/50 cursor-not-allowed'
                                : active
                                  ? 'bg-[#25D366]/15 border-[#25D366]/50 text-white'
                                  : 'bg-white/5 border-white/10 text-[#8696A0] hover:border-white/25'
                            }`}
                          >
                            <span className="truncate font-medium">
                              {field.label}
                              {field.sensitive ? ' *' : ''}
                            </span>
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                                active ? 'bg-[#25D366] text-[#060B0F]' : 'bg-white/10'
                              }`}
                            >
                              {active && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </div>
              )}

              {/* WAITING FOR NEARBY PEER */}
              {session && session.status === 'waiting' && (
                <div className="space-y-4">
                  <div className="py-5 px-4 rounded-3xl bg-[#111B21]/85 border border-[#25D366]/30 flex flex-col items-center text-center relative overflow-hidden">
                    <div className="relative flex items-center justify-center my-2">
                      <motion.div
                        className="absolute w-36 h-36 rounded-full border-2 border-[#25D366]/45"
                        animate={{ scale: [0.9, 1.35], opacity: [0.75, 0] }}
                        transition={{ duration: 2, repeat: Infinity, ease: 'easeOut' }}
                      />
                      <motion.div
                        className="absolute w-36 h-36 rounded-full border border-amber-400/50"
                        animate={{ scale: [0.9, 1.5], opacity: [0.6, 0] }}
                        transition={{ duration: 2, delay: 0.7, repeat: Infinity, ease: 'easeOut' }}
                      />
                      <div className="p-1 rounded-full bg-gradient-to-tr from-[#25D366] to-amber-400">
                        <Avatar
                          src={profile.avatar}
                          name={profile.name}
                          color={profile.avatarColor}
                          size="xl"
                        />
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-2 text-xs font-bold text-[#25D366]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Waiting for second phone to pair · {countdownSec}s</span>
                    </div>

                    <p className="mt-1 text-[11px] text-[#8696A0] max-w-md">
                      {caps.nfcEnabled
                        ? 'Hold another NEXUS phone close for NFC/BLE tap, scan the QR code, or enter the temporary code.'
                        : 'Have your friend scan this expiring QR code or enter the 6-character pairing code.'}
                    </p>

                    {/* Ephemeral QR + 6-Char Pairing Code */}
                    <div className="mt-4 flex flex-col sm:flex-row items-center gap-4">
                      {qrImageUrl && (
                        <div className="p-2.5 rounded-2xl bg-white shadow-xl">
                          <img
                            src={qrImageUrl}
                            alt="Temporary NameDrop QR"
                            className="w-40 h-40 rounded-lg"
                          />
                        </div>
                      )}

                      <div className="space-y-2.5 text-left">
                        <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                          <span className="text-[10px] uppercase tracking-wider text-[#8696A0] block">
                            One-Time Pairing Code
                          </span>
                          <div className="mt-1 flex items-center gap-2">
                            <span className="text-2xl font-mono font-bold tracking-[0.22em] text-amber-300">
                              {session.shortCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(session.shortCode);
                                setCopiedCode(true);
                                setTimeout(() => setCopiedCode(false), 1800);
                              }}
                              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
                              aria-label="Copy code"
                            >
                              {copiedCode ? (
                                <Check className="w-4 h-4 text-[#25D366]" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {caps.shareSheetSupported && (
                            <button
                              type="button"
                              onClick={() => {
                                void navigator
                                  .share({
                                    title: 'NEXUS NameDrop Invite',
                                    text: `Connect with me on NEXUS NameDrop Pro using code ${session.shortCode}`,
                                    url: session.qrLink,
                                  })
                                  .catch(() => {});
                              }}
                              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5"
                            >
                              <Share2 className="w-3.5 h-3.5 text-[#25D366]" />
                              <span>Share Pairing Link</span>
                            </button>
                          )}

                          {caps.webNfcSupported && (
                            <button
                              type="button"
                              disabled={nfcWriting}
                              onClick={() => void handleWriteNfcTag()}
                              className="px-3 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-200 text-xs font-semibold flex items-center gap-1.5"
                            >
                              {nfcWriting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Nfc className="w-3.5 h-3.5" />
                              )}
                              <span>Tap NFC</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleRespond('reject')}
                      className="mt-5 px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold"
                    >
                      Cancel Session
                    </button>
                  </div>
                </div>
              )}

              {/* CONNECTED — DUAL FLOATING AVATARS + MUTUAL APPROVAL */}
              {session && session.status === 'connected' && selfParticipant && otherParticipant && (
                <div className="space-y-4">
                  <section className="p-4 sm:p-5 rounded-3xl bg-[#111B21]/90 border border-[#25D366]/45 space-y-5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#25D366] flex items-center gap-1.5">
                        <Wifi className="w-4 h-4" />
                        <span>Device Paired · Mutual Approval Required</span>
                      </span>
                      <span className="text-[#8696A0] flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{countdownSec}s</span>
                      </span>
                    </div>

                    {/* Dual Floating Circular Avatars & Energy Bridge */}
                    <div className="relative py-4 flex items-center justify-center gap-4 sm:gap-10">
                      <motion.div
                        className="flex flex-col items-center text-center max-w-[125px]"
                        animate={{ y: [-3, 3, -3] }}
                        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
                      >
                        <div className="p-1 rounded-full bg-gradient-to-tr from-[#25D366] to-emerald-300 shadow-[0_0_24px_rgba(37,211,102,0.35)]">
                          <Avatar
                            src={selfParticipant.avatarUrl}
                            name={selfParticipant.displayName}
                            color={selfParticipant.avatarColor}
                            size="lg"
                          />
                        </div>
                        <span className="mt-2 text-xs font-bold truncate max-w-full">
                          You
                        </span>
                        <span className="text-[10px] text-[#25D366]">
                          {selfParticipant.approved ? 'Confirmed ✓' : 'Selecting'}
                        </span>
                      </motion.div>

                      {/* Glowing Connection Wave Bridge */}
                      <div className="flex-1 max-w-[110px] flex flex-col items-center gap-1.5">
                        <motion.div
                          className="h-1 w-full rounded-full bg-gradient-to-r from-[#25D366] via-amber-300 to-[#25D366]"
                          animate={{ opacity: [0.45, 1, 0.45], scaleX: [0.92, 1.05, 0.92] }}
                          transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                        />
                        <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">
                          {session.transport.replace('_', ' ')}
                        </span>
                      </div>

                      <motion.div
                        className="flex flex-col items-center text-center max-w-[125px]"
                        animate={{ y: [3, -3, 3] }}
                        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
                      >
                        <div className="p-1 rounded-full bg-gradient-to-tr from-amber-400 to-[#25D366] shadow-[0_0_24px_rgba(245,158,11,0.35)]">
                          <Avatar
                            src={otherParticipant.avatarUrl}
                            name={otherParticipant.displayName}
                            color={otherParticipant.avatarColor}
                            size="lg"
                          />
                        </div>
                        <div className="mt-2 flex items-center justify-center gap-1 max-w-full">
                          <span className="text-xs font-bold truncate">
                            {otherParticipant.displayName}
                          </span>
                          {otherParticipant.verified && <VerifiedBadge size="sm" />}
                        </div>
                        <span className="text-[10px] text-[#8696A0] truncate max-w-full">
                          {otherParticipant.username} · {otherParticipant.nexusId}
                        </span>
                        <span
                          className={`text-[10px] ${
                            otherParticipant.approved ? 'text-[#25D366]' : 'text-amber-300'
                          }`}
                        >
                          {otherParticipant.approved ? 'Ready to Exchange ✓' : 'Reviewing...'}
                        </span>
                      </motion.div>
                    </div>

                    {/* Two-Way Direction Switcher */}
                    <div className="grid grid-cols-3 gap-1.5 bg-white/5 p-1 rounded-xl">
                      {[
                        { id: 'share' as const, label: 'Share Only' },
                        { id: 'mutual' as const, label: 'Share & Receive' },
                        { id: 'receive' as const, label: 'Receive Only' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void handleChangeIntent(opt.id)}
                          className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all ${
                            intent === opt.id
                              ? 'bg-[#25D366] text-[#060B0F]'
                              : 'text-[#8696A0] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {/* Select What to Share */}
                    {intent !== 'receive' && (
                      <div className="space-y-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#8696A0]">
                          Your Outbound Contact Card Fields
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {FIELD_DEFS.map((field) => {
                            const adminBlocked = adminConfig
                              ? !adminConfig.allowedFields[field.key]
                              : false;
                            const active = !adminBlocked && selectedFields[field.key];
                            return (
                              <button
                                key={field.key}
                                type="button"
                                disabled={adminBlocked}
                                onClick={() => void handleToggleField(field.key)}
                                className={`p-2 rounded-xl border text-[11px] flex items-center justify-between gap-1.5 ${
                                  adminBlocked
                                    ? 'bg-white/5 border-white/5 text-[#8696A0]/40'
                                    : active
                                      ? 'bg-[#25D366]/15 border-[#25D366]/50 text-white'
                                      : 'bg-white/5 border-white/10 text-[#8696A0]'
                                }`}
                              >
                                <span className="truncate">{field.label}</span>
                                {active && <Check className="w-3.5 h-3.5 text-[#25D366] shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Peer Preview Summary */}
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs space-y-1">
                      <span className="font-semibold text-amber-300">
                        {otherParticipant.displayName} is offering:
                      </span>
                      <p className="text-[11px] text-[#AEBAC1]">
                        {otherParticipant.intent === 'receive'
                          ? 'Receive-only mode (they are requesting your card without sending theirs).'
                          : FIELD_DEFS.filter((f) => otherParticipant.selectedFields[f.key])
                              .map((f) => f.label)
                              .join(' · ') || 'Basic identity only'}
                      </p>
                    </div>

                    {/* Mutual Approval Buttons */}
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={respondBusy}
                        onClick={() => void handleRespond('reject')}
                        className="h-11 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <X className="w-4 h-4" />
                        <span>Decline</span>
                      </button>

                      <button
                        type="button"
                        disabled={respondBusy || selfParticipant.approved}
                        onClick={() => void handleRespond('approve')}
                        className="h-11 rounded-xl bg-gradient-to-r from-[#25D366] to-[#00A884] text-[#060B0F] text-xs font-bold hover:brightness-105 disabled:opacity-60 flex items-center justify-center gap-1.5"
                      >
                        {respondBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" />
                        )}
                        <span>
                          {selfParticipant.approved
                            ? 'Waiting for Peer...'
                            : intent === 'receive'
                              ? 'Approve & Receive'
                              : 'Approve & Exchange'}
                        </span>
                      </button>
                    </div>
                  </section>
                </div>
              )}

              {/* COMPLETED — DIGITAL NEXUS PROFILE CARD */}
              {session && session.status === 'completed' && (
                <div className="space-y-4">
                  <motion.section
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="p-5 rounded-3xl bg-gradient-to-b from-[#111B21] to-[#0B141A] border border-[#25D366]/50 shadow-[0_0_45px_rgba(37,211,102,0.18)] space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#25D366]">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>NameDrop Exchange Successful</span>
                      </span>
                      <span className="text-[11px] text-[#8696A0]">
                        {new Date(session.completedAtMs || Date.now()).toLocaleDateString()}
                      </span>
                    </div>

                    {session.receivedCard ? (
                      <div className="space-y-4">
                        {/* Digital Contact Card Header */}
                        <div className="flex items-center gap-3.5">
                          <div className="p-1 rounded-full bg-gradient-to-tr from-[#25D366] to-amber-400">
                            <Avatar
                              src={session.receivedCard.avatarUrl}
                              name={session.receivedCard.displayName}
                              color={session.receivedCard.avatarColor}
                              size="xl"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <h3 className="text-lg font-display font-bold truncate">
                                {session.receivedCard.displayName}
                              </h3>
                              {session.receivedCard.verified && <VerifiedBadge size="md" />}
                            </div>
                            <p className="text-xs text-[#25D366] font-medium">
                              {session.receivedCard.username}
                            </p>
                            <p className="text-[11px] text-[#8696A0]">
                              NEXUS ID: {session.receivedCard.nexusId}
                            </p>
                          </div>
                        </div>

                        {session.receivedCard.bio && (
                          <p className="text-xs text-[#D1D7DB] leading-relaxed bg-white/5 p-3 rounded-xl">
                            {session.receivedCard.bio}
                          </p>
                        )}

                        {/* Selected Approved Contact Details */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {session.receivedCard.phone && (
                            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2">
                              <Phone className="w-4 h-4 text-[#25D366] shrink-0" />
                              <span className="truncate">{session.receivedCard.phone}</span>
                            </div>
                          )}
                          {session.receivedCard.email && (
                            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2">
                              <Mail className="w-4 h-4 text-amber-400 shrink-0" />
                              <span className="truncate">{session.receivedCard.email}</span>
                            </div>
                          )}
                          {session.receivedCard.profileLink && (
                            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2 sm:col-span-2">
                              <Link2 className="w-4 h-4 text-sky-400 shrink-0" />
                              <span className="truncate">{session.receivedCard.profileLink}</span>
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {contactUidSet.has(session.receivedCard.uid) ||
                          addedToContactsIds.has(session.receivedCard.uid) ? (
                            <div className="h-11 rounded-xl bg-[#25D366]/15 border border-[#25D366]/40 text-[#25D366] text-xs font-bold flex items-center justify-center gap-1.5">
                              <UserCheck className="w-4 h-4" />
                              <span>In NEXUS Contacts</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={savingContactUid === session.receivedCard.uid}
                              onClick={() =>
                                session.receivedCard &&
                                void handleAddExchangedToContacts(session.receivedCard)
                              }
                              className="h-11 rounded-xl bg-[#25D366] text-[#060B0F] text-xs font-bold hover:brightness-105 flex items-center justify-center gap-1.5"
                            >
                              {savingContactUid === session.receivedCard.uid ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <UserPlus className="w-4 h-4" />
                              )}
                              <span>Add to NEXUS Contacts</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              session.receivedCard &&
                              void handleStartChatWithCard(session.receivedCard)
                            }
                            className="h-11 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
                          >
                            <MessageCircle className="w-4 h-4 text-[#25D366]" />
                            <span>Start Chat</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setSession(null)}
                            className="text-[#25D366] font-semibold hover:underline"
                          >
                            Start Another NameDrop
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              session.receivedCard &&
                              setReportTarget({
                                sessionId: session.sessionId,
                                reportedUid: session.receivedCard.uid,
                                name: session.receivedCard.displayName,
                                transport: session.transport,
                              })
                            }
                            className="text-rose-400 hover:underline flex items-center gap-1"
                          >
                            <Flag className="w-3 h-3" />
                            <span>Report Abuse</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center py-4 space-y-2">
                        <p className="text-sm font-semibold">Your approved profile card was shared!</p>
                        <p className="text-xs text-[#8696A0]">
                          Your friend received the fields you selected.
                        </p>
                        <button
                          type="button"
                          onClick={() => setSession(null)}
                          className="mt-2 px-4 py-2 rounded-xl bg-[#25D366] text-[#060B0F] text-xs font-bold"
                        >
                          Done
                        </button>
                      </div>
                    )}
                  </motion.section>
                </div>
              )}

              {/* CANCELLED / EXPIRED */}
              {session && (session.status === 'cancelled' || session.status === 'expired') && (
                <section className="p-6 rounded-3xl bg-[#111B21]/90 border border-rose-500/30 text-center space-y-3">
                  <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
                  <h3 className="text-sm font-bold">
                    {session.status === 'expired'
                      ? 'Pairing Session Expired'
                      : 'NameDrop Exchange Cancelled'}
                  </h3>
                  <p className="text-xs text-[#8696A0]">
                    {session.cancelReason ||
                      'No contact information was shared. You can start a new session anytime.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSession(null)}
                    className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#060B0F] text-xs font-bold"
                  >
                    Start Fresh NameDrop
                  </button>
                </section>
              )}
            </>
          )}

          {/* ==============================================================
              MODE 2: SCAN QR / NEARBY BLE / NFC / CODE JOIN
             ============================================================== */}
          {mode === 'scan' && (
            <div className="space-y-4">
              {/* Manual 6-char code or link input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleJoinWithRawInput(manualCodeInput, 'link');
                }}
                className="p-4 rounded-2xl bg-[#111B21]/85 border border-white/10 space-y-2.5"
              >
                <label className="block text-xs font-bold text-amber-300">
                  Enter 6-Character NameDrop Code or Link
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualCodeInput}
                    onChange={(e) => setManualCodeInput(e.target.value)}
                    placeholder="e.g. K7M4P9 or https://..."
                    className="flex-1 h-11 px-3.5 rounded-xl bg-white/5 border border-white/10 text-sm font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-[#25D366]/60"
                  />
                  <button
                    type="submit"
                    disabled={sessionBusy || !manualCodeInput.trim()}
                    className="h-11 px-4 rounded-xl bg-[#25D366] text-[#060B0F] text-xs font-bold disabled:opacity-50"
                  >
                    Connect
                  </button>
                </div>
              </form>

              {/* Nearby BLE Discovered Phones (Native Android / iOS Multipeer) */}
              {discoveredBlePeers.length > 0 && (
                <div className="p-4 rounded-2xl bg-[#111B21]/85 border border-[#25D366]/35 space-y-2">
                  <span className="text-xs font-bold text-[#25D366] flex items-center gap-1.5">
                    <Radio className="w-4 h-4 animate-pulse" />
                    <span>Nearby Phones Detected</span>
                  </span>
                  <div className="space-y-1.5">
                    {discoveredBlePeers.map((peer) => (
                      <button
                        key={peer.shortCode}
                        type="button"
                        onClick={() => void handleJoinWithRawInput(peer.shortCode, 'nearby_ble')}
                        className="w-full p-2.5 rounded-xl bg-white/5 hover:bg-[#25D366]/15 border border-white/10 flex items-center justify-between text-xs"
                      >
                        <span className="font-mono font-bold text-amber-300">
                          Session {peer.shortCode}
                        </span>
                        <span className="text-[#25D366] font-semibold">Tap to Connect →</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Camera QR Scanner + Upload */}
              <div className="p-4 rounded-2xl bg-[#111B21]/85 border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[#25D366]" />
                    <span>Scan Friend&apos;s NameDrop QR</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                      }
                      className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px]"
                    >
                      Flip Camera
                    </button>
                    <input
                      ref={fileScanRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void handleScanImageUpload(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileScanRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] flex items-center gap-1"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>Upload QR</span>
                    </button>
                  </div>
                </div>

                {cameraError ? (
                  <div className="p-5 rounded-xl bg-black/40 border border-white/10 text-center text-xs text-[#AEBAC1] space-y-2">
                    <Camera className="w-7 h-7 text-amber-400 mx-auto" />
                    <p>{cameraError}</p>
                  </div>
                ) : (
                  <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] max-h-[320px] flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    <canvas ref={canvasRef} className="hidden" />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="w-48 h-48 rounded-2xl border-2 border-[#25D366] shadow-[0_0_24px_rgba(37,211,102,0.45)]" />
                    </div>
                    {cameraState === 'requesting' && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-xs gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                        <span>Starting camera...</span>
                      </div>
                    )}
                  </div>
                )}

                {caps.os === 'ios' && caps.runtime === 'native_ios' && (
                  <button
                    type="button"
                    onClick={() => void triggerIosCoreNfcScan()}
                    className="w-full h-10 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-200 text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <Nfc className="w-4 h-4" />
                    <span>Scan NFC Tag (CoreNFC)</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ==============================================================
              MODE 3: CONTACT SHARING HISTORY & SAVED CARDS
             ============================================================== */}
          {mode === 'history' && (
            <div className="space-y-3">
              {history.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#111B21]/80 border border-white/10 text-center space-y-2">
                  <History className="w-8 h-8 text-[#25D366] mx-auto opacity-80" />
                  <p className="text-sm font-semibold">No NameDrop exchanges yet</p>
                  <p className="text-xs text-[#8696A0]">
                    Exchanged contacts appear here with connection date, quick chat, contact sync, and block controls.
                  </p>
                </div>
              ) : (
                history.map((rec) => {
                  const isSaved = contactUidSet.has(rec.peerUid);
                  const isBlocked = blockedUids.has(rec.peerUid);
                  return (
                    <article
                      key={rec.id}
                      className="p-4 rounded-2xl bg-[#111B21]/85 border border-white/10 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            src={rec.avatarUrl}
                            name={rec.displayName}
                            color={rec.avatarColor}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <h3 className="text-sm font-bold truncate">{rec.displayName}</h3>
                              {rec.verified && <VerifiedBadge size="sm" />}
                            </div>
                            <p className="text-[11px] text-[#8696A0] truncate">
                              {rec.username} · {rec.transport.toUpperCase()} ·{' '}
                              {new Date(rec.connectedAtMs).toLocaleDateString()}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void deleteNameDropHistoryRecord(currentUid, rec.id)}
                          aria-label="Delete history entry"
                          className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {(rec.phone || rec.email || rec.bio) && (
                        <div className="text-[11px] text-[#AEBAC1] space-y-0.5 bg-white/5 p-2.5 rounded-xl">
                          {rec.bio && <p>{rec.bio}</p>}
                          {rec.phone && <p>Phone: {rec.phone}</p>}
                          {rec.email && <p>Email: {rec.email}</p>}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isSaved ? (
                          <button
                            type="button"
                            onClick={() => void onRemoveContact(rec.peerUid)}
                            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/20 text-[11px] font-semibold"
                          >
                            Remove Contact
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void onAddContact(
                                exchangedCardToPublicUserRecord({
                                  uid: rec.peerUid,
                                  nexusId: rec.peerNexusId,
                                  displayName: rec.displayName,
                                  username: rec.username,
                                  avatarUrl: rec.avatarUrl,
                                  avatarColor: rec.avatarColor,
                                  verified: rec.verified,
                                  bio: rec.bio,
                                  sharedFields: rec.sharedFields,
                                  exchangedAtMs: rec.connectedAtMs,
                                })
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#25D366] text-[#060B0F] text-[11px] font-bold"
                          >
                            Add to Contacts
                          </button>
                        )}

                        {!isBlocked && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleStartChatWithCard({
                                uid: rec.peerUid,
                                displayName: rec.displayName,
                                username: rec.username,
                                avatarUrl: rec.avatarUrl,
                                avatarColor: rec.avatarColor,
                                verified: rec.verified,
                                bio: rec.bio,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold"
                          >
                            Start Chat
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            void onBlockUser({
                              uid: rec.peerUid,
                              fullName: rec.displayName,
                              username: rec.username,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-300 text-[11px] font-semibold ml-auto flex items-center gap-1"
                        >
                          <Ban className="w-3 h-3" />
                          <span>{isBlocked ? 'Blocked' : 'Block'}</span>
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          )}
        </div>
      </main>

      {/* Abuse Report Modal Overlay */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSubmitReport(e)}
            className="w-full max-w-md p-5 rounded-2xl bg-[#111B21] border border-white/15 space-y-3"
          >
            <h3 className="text-sm font-bold text-rose-300">
              Report NameDrop User ({reportTarget.name})
            </h3>
            <textarea
              rows={3}
              required
              minLength={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Describe spam, unwanted solicitation, or abuse..."
              className="w-full p-3 rounded-xl bg-white/5 border border-white/10 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/50"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-white/10 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold"
              >
                {reportBusy ? 'Sending...' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
