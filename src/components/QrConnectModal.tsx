import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  Lock,
  MessageCircle,
  QrCode,
  Radio,
  RefreshCw,
  ScanLine,
  Share2,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  Community,
  DiscoverFollowRecord,
  DiscoverProfile,
  ResolvedQrResult,
  UserProfile,
} from '../types';
import {
  buildQrLinkForToken,
  buildUserQrToken,
  dataUrlToPngFile,
  generateQrDataUrl,
  renderBrandedQrPngDataUrl,
  resolveScannedQr,
} from '../services/qrConnectService';
import {
  fetchMyQrToken,
  MyQrTokenState,
  regenerateMyQrToken,
  revokeMyQrToken,
} from '../services/nextGenService';
import {
  fetchMyFollowEdges,
  followUser,
  unfollowOrCancelFollow,
} from '../services/discoverService';
import { toggleJoinCommunityInFirestore } from '../services/chatService';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface QrConnectModalProps {
  isOpen: boolean;
  initialTab?: 'my' | 'scan';
  initialRawQr?: string | null;
  profile: UserProfile;
  currentUid: string;
  isVerified?: boolean;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  communities?: Community[];
  onClose: () => void;
  onMessageProfile: (prof: DiscoverProfile) => void;
  onOpenPublicProfile: (uid: string, initial?: DiscoverProfile | null) => void;
  onCommunityJoined?: (communityId: string) => void;
  onOpenNameDrop?: () => void;
}

function triggerQrHaptic(kind: 'success' | 'error'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'success') {
      navigator.vibrate(45);
    } else {
      navigator.vibrate([80, 50, 80]);
    }
  } catch {
    // Ignore vibration restrictions in unsupported contexts
  }
}

export const QrConnectModal: React.FC<QrConnectModalProps> = ({
  isOpen,
  initialTab = 'my',
  initialRawQr = null,
  profile,
  currentUid,
  isVerified = false,
  blockedUids,
  blockedByPeerUids,
  communities = [],
  onClose,
  onMessageProfile,
  onOpenPublicProfile,
  onCommunityJoined,
  onOpenNameDrop,
}) => {
  const [activeTab, setActiveTab] = useState<'my' | 'scan'>(initialTab);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [busyExport, setBusyExport] = useState(false);

  // Scanner state
  const [cameraState, setCameraState] = useState<
    'idle' | 'requesting' | 'active' | 'denied' | 'unavailable'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [verifyingQr, setVerifyingQr] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanErrorVisualActive, setScanErrorVisualActive] = useState(false);
  const [scanErrorShakeKey, setScanErrorShakeKey] = useState(0);
  const [cameraRetryNonce, setCameraRetryNonce] = useState(0);
  const [resolved, setResolved] = useState<ResolvedQrResult | null>(null);
  const [followEdges, setFollowEdges] = useState<DiscoverFollowRecord[]>([]);
  const [followBusy, setFollowBusy] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [myQrTokenState, setMyQrTokenState] = useState<MyQrTokenState | null>(null);
  const [qrTokenBusy, setQrTokenBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const verifyingRef = useRef<boolean>(false);
  const errorVisualTimerRef = useRef<number | null>(null);
  const lastDecodedRef = useRef<{ raw: string; at: number }>({ raw: '', at: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraScanTriggeredRef = useRef<boolean>(false);

  const profileToken = useMemo(
    () => buildUserQrToken(currentUid, myQrTokenState?.version),
    [currentUid, myQrTokenState?.version]
  );
  const profileQrLink = useMemo(() => buildQrLinkForToken(profileToken), [profileToken]);

  const showToast = useCallback((msg: string) => {
    setActionToast(msg);
    window.setTimeout(() => {
      setActionToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const clearScanErrorFeedback = useCallback(() => {
    if (errorVisualTimerRef.current !== null) {
      window.clearTimeout(errorVisualTimerRef.current);
      errorVisualTimerRef.current = null;
    }
    setScanError(null);
    setScanErrorVisualActive(false);
    lastDecodedRef.current = { raw: '', at: 0 };
  }, []);

  const triggerScanErrorFeedback = useCallback((message: string) => {
    triggerQrHaptic('error');
    setScanError(message);
    setScanErrorVisualActive(true);
    setScanErrorShakeKey((k) => k + 1);
    if (errorVisualTimerRef.current !== null) {
      window.clearTimeout(errorVisualTimerRef.current);
    }
    errorVisualTimerRef.current = window.setTimeout(() => {
      setScanErrorVisualActive(false);
      errorVisualTimerRef.current = null;
    }, 2400);
  }, []);

  // Reset tab & scanner feedback when opened
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialRawQr ? 'scan' : initialTab);
    clearScanErrorFeedback();
    verifyingRef.current = false;
    cameraScanTriggeredRef.current = initialTab === 'scan' && !initialRawQr;
    if (!initialRawQr) {
      setResolved(null);
    }
    if (currentUid) {
      void fetchMyQrToken()
        .then(setMyQrTokenState)
        .catch(() => {});
    }
  }, [isOpen, initialTab, initialRawQr, currentUid, clearScanErrorFeedback]);

  useEffect(() => {
    return () => {
      if (errorVisualTimerRef.current !== null) {
        window.clearTimeout(errorVisualTimerRef.current);
      }
    };
  }, []);

  // Generate real QR code data URL
  useEffect(() => {
    if (!isOpen || !currentUid) return;
    let cancelled = false;
    void generateQrDataUrl(profileQrLink, 340)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUid, profileQrLink]);

  // Load follow edges for scanned profile button state
  useEffect(() => {
    if (!isOpen || !currentUid) return;
    void fetchMyFollowEdges(currentUid)
      .then(setFollowEdges)
      .catch(() => {});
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
  }, []);

  const handleValidateQrString = useCallback(
    async (raw: string, source: 'camera' | 'gallery' | 'deeplink' = 'deeplink') => {
      const cleaned = raw.trim();
      if (!cleaned) {
        triggerScanErrorFeedback('This QR code does not contain a valid user profile ID.');
        return;
      }
      if (verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifyingQr(true);
      clearScanErrorFeedback();
      setResolved(null);
      try {
        const res = await resolveScannedQr({
          raw: cleaned,
          currentUid,
          blockedUids,
          blockedByPeerUids,
          communities,
        });
        if (
          (res.kind === 'profile' || res.kind === 'official_profile') &&
          res.profile?.uid
        ) {
          triggerQrHaptic('success');
          if (source === 'camera' || source === 'gallery' || cameraScanTriggeredRef.current) {
            cameraScanTriggeredRef.current = false;
            stopCamera();
            onClose();
            onOpenPublicProfile(res.profile.uid, res.profile);
            return;
          }
          setResolved(res);
          stopCamera();
          return;
        }
        if (res.kind === 'profile' || res.kind === 'official_profile') {
          triggerScanErrorFeedback('This QR code does not contain a valid user profile ID.');
          return;
        }
        triggerQrHaptic('success');
        setResolved(res);
        stopCamera();
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message.trim() : '';
        const friendly =
          rawMessage && !rawMessage.startsWith('{') && !rawMessage.includes('"error"')
            ? rawMessage
            : 'This QR code does not contain a valid user profile ID.';
        triggerScanErrorFeedback(friendly);
      } finally {
        verifyingRef.current = false;
        setVerifyingQr(false);
      }
    },
    [
      currentUid,
      blockedUids,
      blockedByPeerUids,
      communities,
      stopCamera,
      onClose,
      onOpenPublicProfile,
      clearScanErrorFeedback,
      triggerScanErrorFeedback,
    ]
  );

  // Auto-resolve initial deep-linked QR (?nxqr=...)
  useEffect(() => {
    if (!isOpen || !initialRawQr) return;
    void handleValidateQrString(initialRawQr, 'deeplink');
  }, [isOpen, initialRawQr, handleValidateQrString]);

  // Start camera & jsQR loop when in Scan tab without a resolved card
  useEffect(() => {
    if (!isOpen || activeTab !== 'scan' || resolved) {
      stopCamera();
      return;
    }

    let cancelled = false;
    let lastTick = 0;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError(
          'Camera scanning is not available in this browser context. Upload a QR image from your gallery instead.'
        );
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
          if (!verifyingRef.current && ts - lastTick >= 90) {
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
                    void handleValidateQrString(decoded.data, 'camera');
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
          setCameraError(
            'Camera permission was denied. Enable camera access in your browser site settings or upload a QR image below.'
          );
        } else {
          setCameraState('unavailable');
          setCameraError(
            'Could not access device camera. Ensure no other app is using it or upload a QR image.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, activeTab, resolved, facingMode, cameraRetryNonce, handleValidateQrString, stopCamera]);

  if (!isOpen) return null;

  const triggerPngDownload = (dataUrl: string, filename: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const buildMyCardPng = async (): Promise<string> => {
    return renderBrandedQrPngDataUrl({
      qrValue: profileQrLink,
      title: profile.name || 'Nexus User',
      subtitle: profile.username || '@user',
      avatarUrl: profile.avatar,
      avatarColor: profile.avatarColor || '#00A884',
      badgeLabel: isVerified ? 'VERIFIED NEXUS QR' : 'NEXUS QR CONNECT',
    });
  };

  const handleDownloadQrPng = async () => {
    if (busyExport) return;
    setBusyExport(true);
    try {
      const pngUrl = await buildMyCardPng();
      const safeName = (profile.username || profile.name || 'profile')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 24);
      triggerPngDownload(pngUrl, `nexus-qr-${safeName || 'user'}.png`);
      showToast('QR code downloaded as PNG');
    } catch {
      showToast('Failed to generate PNG');
    } finally {
      setBusyExport(false);
    }
  };

  const handleSaveToDevice = async () => {
    if (busyExport) return;
    setBusyExport(true);
    try {
      const pngUrl = await buildMyCardPng();
      const file = await dataUrlToPngFile(pngUrl, 'nexus-profile-qr.png');
      if (
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: `${profile.name} (${profile.username}) — NEXUS QR`,
          files: [file],
        });
        showToast('Saved QR card');
      } else {
        triggerPngDownload(pngUrl, 'nexus-profile-qr.png');
        showToast('QR card saved to device downloads');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        showToast('Could not save QR card');
      }
    } finally {
      setBusyExport(false);
    }
  };

  const handleShareQr = async () => {
    if (busyExport) return;
    setBusyExport(true);
    try {
      if (typeof navigator.share === 'function') {
        const pngUrl = await buildMyCardPng();
        const file = await dataUrlToPngFile(pngUrl, 'nexus-qr.png');
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `Connect with ${profile.name} on NEXUS CHAT X`,
            text: `Scan my QR or open my Nexus profile link: ${profileQrLink}`,
            url: profileQrLink,
            files: [file],
          });
        } else {
          await navigator.share({
            title: `Connect with ${profile.name} on NEXUS CHAT X`,
            text: `Add me on NEXUS CHAT X (${profile.username})`,
            url: profileQrLink,
          });
        }
        showToast('Shared profile QR');
      } else {
        await navigator.clipboard.writeText(profileQrLink);
        showToast('Profile link copied for sharing');
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        await navigator.clipboard.writeText(profileQrLink).catch(() => {});
        showToast('Profile link copied to clipboard');
      }
    } finally {
      setBusyExport(false);
    }
  };

  const handleCopyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(profileQrLink);
      setCopiedLink(true);
      showToast('Public profile link copied');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast('Copy failed — check clipboard permissions');
    }
  };

  const handleGalleryImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    clearScanErrorFeedback();

    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxSide = 1024;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        canvas.width = Math.max(60, Math.round(img.width * scale));
        canvas.height = Math.max(60, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          triggerScanErrorFeedback('Unable to decode QR image in this browser.');
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, canvas.width, canvas.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!code?.data) {
          triggerScanErrorFeedback('No valid profile QR code found inside that image.');
          return;
        }
        void handleValidateQrString(code.data, 'gallery');
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      triggerScanErrorFeedback('Could not load selected image.');
    };
    img.src = objUrl;
  };

  const resolvedProfile = resolved?.profile || null;
  const followEdgeToResolved = resolvedProfile
    ? followEdges.find((e) => e.followerUid === currentUid && e.targetUid === resolvedProfile.uid)
    : undefined;
  const isFollowedByResolved = resolvedProfile
    ? followEdges.some(
        (e) =>
          e.followerUid === resolvedProfile.uid &&
          e.targetUid === currentUid &&
          e.status === 'accepted'
      )
    : false;

  const handleFollowToggle = async () => {
    if (!resolvedProfile || followBusy) return;
    setFollowBusy(true);
    setScanError(null);
    try {
      if (followEdgeToResolved) {
        await unfollowOrCancelFollow(currentUid, resolvedProfile.uid);
        setFollowEdges((prev) =>
          prev.filter(
            (e) => !(e.followerUid === currentUid && e.targetUid === resolvedProfile.uid)
          )
        );
      } else {
        const created = await followUser({
          currentUser: {
            uid: currentUid,
            name: profile.name,
            username: profile.username,
            avatar: profile.avatar,
            avatarColor: profile.avatarColor || '#00A884',
          },
          targetProfile: resolvedProfile,
        });
        setFollowEdges((prev) => [
          ...prev.filter((e) => e.id !== created.id),
          created,
        ]);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Follow action failed.');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleJoinScannedCommunity = async () => {
    if (!resolved?.community || joinBusy) return;
    setJoinBusy(true);
    try {
      await toggleJoinCommunityInFirestore(resolved.community.id, currentUid);
      onCommunityJoined?.(resolved.community.id);
      setResolved((prev) =>
        prev?.community
          ? {
              ...prev,
              community: {
                ...prev.community,
                isJoined: !prev.community.isJoined,
                membersCount: prev.community.isJoined
                  ? Math.max(0, prev.community.membersCount - 1)
                  : prev.community.membersCount + 1,
              },
            }
          : prev
      );
      showToast(resolved.community.isJoined ? 'Left community' : 'Joined community!');
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not update membership.');
    } finally {
      setJoinBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nexus QR Connect"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 animate-fade-in"
    >
      <div className="relative w-full sm:max-w-md max-h-[92dvh] bg-[#111B21] text-[#E9EDEF] border border-[#2A3942] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden shadow-2xl animate-sheet-up">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 bg-[#202C33] border-b border-[#2A3942] shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-[#25D366]/15 text-[#25D366] flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-[15.5px] font-display font-bold leading-tight">
                Nexus QR Connect
              </h2>
              <p className="text-[11px] text-[#8696A0]">Private, verified connection link</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenNameDrop && (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onClose();
                  onOpenNameDrop();
                }}
                className="px-2.5 py-1.5 rounded-full bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/35 text-[11px] font-semibold text-[#25D366] flex items-center gap-1 transition-colors"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>NameDrop Pro</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              aria-label="Close QR modal"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#8696A0] hover:text-white hover:bg-[#2A3942] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-2 bg-[#0B141A] border-b border-[#202C33] shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('my');
              clearScanErrorFeedback();
            }}
            className={`py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'my'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF]'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>My QR Code</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('scan');
              clearScanErrorFeedback();
            }}
            className={`py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'scan'
                ? 'bg-[#25D366] text-[#0B141A]'
                : 'text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF]'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>Scan Code</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] space-y-4">
          {actionToast && (
            <div className="px-3.5 py-2 rounded-xl bg-[#25D366]/15 border border-[#25D366]/40 text-xs text-[#25D366] font-medium flex items-center justify-center gap-1.5 animate-fade-in">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{actionToast}</span>
            </div>
          )}

          {activeTab === 'my' ? (
            <div className="space-y-4">
              {/* Branded Profile QR Card */}
              <div className="rounded-3xl bg-[#0B141A] border border-[#2A3942] p-5 text-center space-y-3 shadow-inner">
                <div className="flex flex-col items-center">
                  <Avatar
                    name={profile.name}
                    src={profile.avatar}
                    color={profile.avatarColor}
                    size="lg"
                  />
                  <div className="mt-2.5 flex items-center justify-center gap-1.5">
                    <h3 className="text-base font-display font-bold text-[#E9EDEF]">
                      {profile.name}
                    </h3>
                    {Boolean(profile.verified || isVerified) && <VerifiedBadge size="sm" />}
                  </div>
                  <p className="text-xs text-[#8696A0]">{profile.username}</p>
                </div>

                <div className="inline-flex items-center justify-center p-3.5 rounded-2xl bg-white shadow-md">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR code for ${profile.username}`}
                      className="w-48 h-48 object-contain"
                    />
                  ) : (
                    <div className="w-48 h-48 flex items-center justify-center">
                      <Loader2 className="w-7 h-7 animate-spin text-[#00A884]" />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#8696A0]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                  <span>Contains only your public Nexus ID — never phone, email, or tokens</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busyExport}
                  onClick={() => void handleShareQr()}
                  className="py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-60 text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share QR</span>
                </button>
                <button
                  type="button"
                  disabled={busyExport}
                  onClick={() => void handleDownloadQrPng()}
                  className="py-2.5 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Download className="w-4 h-4 text-[#25D366]" />
                  <span>Download PNG</span>
                </button>
                <button
                  type="button"
                  disabled={busyExport}
                  onClick={() => void handleSaveToDevice()}
                  className="py-2.5 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Smartphone className="w-4 h-4 text-[#25D366]" />
                  <span>Save to Device</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyProfileLink()}
                  className="py-2.5 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-4 h-4 text-[#25D366]" />
                      <span className="text-[#25D366]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[#25D366]" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
              </div>

              {/* QR Version, Regeneration & Revocation Controls */}
              <div className="rounded-2xl bg-[#0B141A] border border-[#202C33] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#8696A0]">
                    QR Token Version:{' '}
                    <strong className="text-[#E9EDEF]">v{myQrTokenState?.version || 1}</strong>
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      myQrTokenState?.suspendedByAdmin || myQrTokenState?.revokedAll
                        ? 'text-rose-400'
                        : 'text-[#25D366]'
                    }`}
                  >
                    {myQrTokenState?.suspendedByAdmin
                      ? 'Suspended'
                      : myQrTokenState?.revokedAll
                        ? 'Revoked'
                        : 'Active'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={qrTokenBusy || Boolean(myQrTokenState?.suspendedByAdmin)}
                    onClick={async () => {
                      setQrTokenBusy(true);
                      try {
                        const next = await regenerateMyQrToken();
                        setMyQrTokenState(next);
                        showToast(`Regenerated QR v${next.version}. Previous QR deactivated.`);
                      } catch (e) {
                        showToast(e instanceof Error ? e.message : 'Regenerate failed');
                      } finally {
                        setQrTokenBusy(false);
                      }
                    }}
                    className="py-2 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#25D366] ${qrTokenBusy ? 'animate-spin' : ''}`} />
                    <span>Regenerate QR</span>
                  </button>
                  <button
                    type="button"
                    disabled={qrTokenBusy}
                    onClick={async () => {
                      setQrTokenBusy(true);
                      try {
                        const next = await revokeMyQrToken();
                        setMyQrTokenState(next);
                        showToast('Current QR revoked. Tap Regenerate when ready.');
                      } catch (e) {
                        showToast(e instanceof Error ? e.message : 'Revoke failed');
                      } finally {
                        setQrTokenBusy(false);
                      }
                    }}
                    className="py-2 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-xs font-semibold text-rose-300 flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    <span>Revoke QR</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleGalleryImagePick}
                className="hidden"
              />
              <canvas ref={canvasRef} className="hidden" />

              {!resolved ? (
                <>
                  {/* Real Camera Viewfinder */}
                  <div
                    key={scanErrorVisualActive ? `err-${scanErrorShakeKey}` : 'normal'}
                    className={`relative aspect-square w-full max-w-[320px] mx-auto rounded-3xl overflow-hidden bg-black border transition-colors ${
                      scanErrorVisualActive
                        ? 'border-rose-500 ring-2 ring-rose-500/40 animate-qr-error-shake'
                        : 'border-[#2A3942]'
                    }`}
                  >
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full h-full object-cover"
                    />

                    {/* Scanner Animated Frame */}
                    {cameraState === 'active' && (
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <div className={`absolute inset-0 transition-colors ${scanErrorVisualActive ? 'bg-rose-950/35' : 'bg-black/35'}`} />
                        <div
                          className={`relative w-56 h-56 rounded-2xl border bg-transparent shadow-[0_0_0_9999px_rgba(11,20,26,0.45)] overflow-hidden transition-colors ${
                            scanErrorVisualActive ? 'border-rose-400/70' : 'border-white/25'
                          }`}
                        >
                          <span
                            className={`absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 rounded-tl-xl transition-colors ${
                              scanErrorVisualActive ? 'border-rose-500' : 'border-[#25D366]'
                            }`}
                          />
                          <span
                            className={`absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 rounded-tr-xl transition-colors ${
                              scanErrorVisualActive ? 'border-rose-500' : 'border-[#25D366]'
                            }`}
                          />
                          <span
                            className={`absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 rounded-bl-xl transition-colors ${
                              scanErrorVisualActive ? 'border-rose-500' : 'border-[#25D366]'
                            }`}
                          />
                          <span
                            className={`absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 rounded-br-xl transition-colors ${
                              scanErrorVisualActive ? 'border-rose-500' : 'border-[#25D366]'
                            }`}
                          />
                          {!scanErrorVisualActive && (
                            <div className="absolute inset-x-2 h-0.5 bg-gradient-to-r from-transparent via-[#25D366] to-transparent shadow-[0_0_12px_#25D366] animate-qr-scan" />
                          )}
                          {scanErrorVisualActive && (
                            <div className="absolute inset-x-3 bottom-3 px-2.5 py-1.5 rounded-xl bg-rose-950/90 border border-rose-500/60 text-[11px] font-semibold text-rose-200 flex items-center justify-center gap-1.5 shadow-lg">
                              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              <span>Invalid Profile ID</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Permission / Loading States */}
                    {cameraState === 'requesting' && (
                      <div className="absolute inset-0 bg-[#0B141A]/90 flex flex-col items-center justify-center p-6 text-center space-y-2.5">
                        <Loader2 className="w-8 h-8 animate-spin text-[#25D366]" />
                        <p className="text-xs font-medium text-[#E9EDEF]">
                          Requesting camera permission...
                        </p>
                      </div>
                    )}

                    {(cameraState === 'denied' || cameraState === 'unavailable') && (
                      <div className="absolute inset-0 bg-[#0B141A]/95 flex flex-col items-center justify-center p-6 text-center space-y-3">
                        <div className="w-12 h-12 rounded-full bg-[#202C33] flex items-center justify-center text-[#25D366]">
                          <Camera className="w-6 h-6" />
                        </div>
                        <p className="text-xs text-[#E9EDEF] font-semibold">
                          {cameraState === 'denied' ? 'Camera Permission Required' : 'Camera Unavailable'}
                        </p>
                        <p className="text-[11px] text-[#8696A0] leading-relaxed">
                          {cameraError}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              clearScanErrorFeedback();
                              setCameraRetryNonce((n) => n + 1);
                            }}
                            className="px-3.5 py-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-bold flex items-center gap-1"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Retry Camera</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3.5 py-1.5 rounded-full bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF]"
                          >
                            Upload QR Image
                          </button>
                        </div>
                      </div>
                    )}

                    {verifyingQr && (
                      <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-2">
                        <Loader2 className="w-8 h-8 animate-spin text-[#25D366]" />
                        <p className="text-xs font-semibold text-[#25D366]">
                          Validating QR securely...
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Scanner Controls */}
                  <div className="flex items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 rounded-full bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                    >
                      <ImagePlus className="w-4 h-4 text-[#25D366]" />
                      <span>Scan from Gallery</span>
                    </button>
                    {cameraState === 'active' && (
                      <button
                        type="button"
                        onClick={() =>
                          setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                        }
                        className="px-4 py-2 rounded-full bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-[#25D366]" />
                        <span>Flip Camera</span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                /* Validated Scanned Result Sheet */
                <div className="rounded-3xl bg-[#0B141A] border border-[#2A3942] p-5 space-y-4 animate-panel-slide">
                  {resolvedProfile ? (
                    <>
                      <div className="flex items-center gap-3.5">
                        <Avatar
                          name={resolvedProfile.fullName}
                          src={resolvedProfile.avatarUrl}
                          color={resolvedProfile.avatarColor}
                          isOnline={resolvedProfile.online}
                          size="lg"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="text-base font-display font-bold truncate">
                              {resolvedProfile.fullName}
                            </h3>
                            {resolved.verified && <VerifiedBadge size="sm" />}
                          </div>
                          <p className="text-xs text-[#8696A0] truncate">
                            {resolvedProfile.username}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {resolved.badgeLabel && (
                              <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#25D366] text-[10px] font-bold">
                                {resolved.badgeLabel}
                              </span>
                            )}
                            {resolvedProfile.accountPrivacy === 'private' && (
                              <span className="px-2 py-0.5 rounded-full bg-[#202C33] text-[#8696A0] text-[10px] font-semibold inline-flex items-center gap-1">
                                <Lock className="w-3 h-3" />
                                <span>Private Account</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {resolvedProfile.about && (
                        <p className="text-xs text-[#E9EDEF]/85 bg-[#111B21] rounded-2xl p-3 border border-[#202C33]">
                          {resolvedProfile.about}
                        </p>
                      )}

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={followBusy}
                          onClick={() => void handleFollowToggle()}
                          className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                            followEdgeToResolved
                              ? 'bg-[#202C33] text-[#E9EDEF] border border-[#2A3942]'
                              : 'bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A]'
                          }`}
                        >
                          {followBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : followEdgeToResolved?.status === 'accepted' ? (
                            <>
                              <UserCheck className="w-4 h-4 text-[#25D366]" />
                              <span>Following</span>
                            </>
                          ) : followEdgeToResolved?.status === 'pending' ? (
                            <>
                              <Lock className="w-4 h-4 text-amber-400" />
                              <span>Requested</span>
                            </>
                          ) : (
                            <>
                              <UserPlus className="w-4 h-4" />
                              <span>
                                {isFollowedByResolved
                                  ? 'Follow Back'
                                  : resolvedProfile.accountPrivacy === 'private'
                                    ? 'Request Follow'
                                    : 'Follow'}
                              </span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            onClose();
                            onMessageProfile(resolvedProfile);
                          }}
                          className="py-2.5 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          <MessageCircle className="w-4 h-4 text-[#25D366]" />
                          <span>Message</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          stopCamera();
                          onClose();
                          onOpenPublicProfile(resolvedProfile.uid, resolvedProfile);
                        }}
                        className="w-full py-2.5 rounded-xl bg-[#111B21] hover:bg-[#202C33] border border-[#2A3942] text-xs font-semibold text-[#25D366] flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>View Full Public Profile</span>
                      </button>
                    </>
                  ) : resolved.kind === 'community' && resolved.community ? (
                    <div className="space-y-3 text-center">
                      <div className="w-14 h-14 mx-auto rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center">
                        <Globe className="w-7 h-7" />
                      </div>
                      <div>
                        <p className="text-[11px] font-bold text-[#25D366] uppercase tracking-wider">
                          {resolved.badgeLabel || 'Community QR'}
                        </p>
                        <h3 className="text-base font-display font-bold mt-1">{resolved.title}</h3>
                        {resolved.subtitle && (
                          <p className="text-xs text-[#8696A0] mt-1">{resolved.subtitle}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={joinBusy}
                        onClick={() => void handleJoinScannedCommunity()}
                        className="w-full py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        {joinBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : resolved.community.isJoined ? (
                          <span>Joined Community (Tap to Leave)</span>
                        ) : (
                          <span>Join Community</span>
                        )}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3 text-center">
                      <div className="w-14 h-14 mx-auto rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center">
                        <ShieldCheck className="w-7 h-7" />
                      </div>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#25D366]/15 text-[#25D366] text-[11px] font-bold">
                        {resolved.badgeLabel || 'Official NEXUS QR'}
                      </span>
                      <h3 className="text-base font-display font-bold">{resolved.title}</h3>
                      {resolved.subtitle && (
                        <p className="text-xs text-[#8696A0]">{resolved.subtitle}</p>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setResolved(null);
                      clearScanErrorFeedback();
                    }}
                    className="w-full py-2 text-xs text-[#8696A0] hover:text-[#E9EDEF] font-medium"
                  >
                    Scan another QR code
                  </button>
                </div>
              )}

              {scanError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-rose-500/15 border border-rose-500/45 p-3.5 flex items-start gap-2.5 text-xs text-rose-200 animate-fade-in shadow-lg shadow-rose-950/20"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-rose-200">Invalid QR Code</p>
                    <p className="mt-0.5 text-rose-300 leading-relaxed">{scanError}</p>
                  </div>
                  <button
                    type="button"
                    onClick={clearScanErrorFeedback}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/35 text-[11px] font-semibold text-rose-100 shrink-0 transition-colors"
                  >
                    Scan Again
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Animated Floating Camera Scanner Button */}
        {(activeTab === 'my' || resolved !== null) && (
          <button
            type="button"
            onClick={() => {
              cameraScanTriggeredRef.current = true;
              setResolved(null);
              clearScanErrorFeedback();
              setActiveTab('scan');
            }}
            aria-label="Scan another user's QR code with camera"
            title="Scan Profile QR"
            className="animate-qr-fab absolute bottom-4 right-4 z-20 w-13 h-13 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] shadow-xl shadow-black/45 flex items-center justify-center transition-transform active:scale-95 border-2 border-[#0B141A]"
          >
            <Camera className="w-6 h-6" />
          </button>
        )}
      </div>
    </div>
  );
};
