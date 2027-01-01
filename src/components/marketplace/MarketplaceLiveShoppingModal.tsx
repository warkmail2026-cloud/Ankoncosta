import React, { useEffect, useRef, useState } from 'react';
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  limit as fsLimit,
} from 'firebase/firestore';
import {
  Camera,
  CameraOff,
  Heart,
  Mic,
  MicOff,
  Pin,
  Radio,
  Send,
  ShoppingBag,
  Users,
  Video,
  X,
} from 'lucide-react';
import { db } from '../../firebase';
import {
  endLiveSession,
  fetchLiveShoppingSessions,
  formatMarketplacePrice,
  likeLiveSession,
  pinLiveProduct,
  startLiveShopping,
  type LiveSessionWithProducts,
} from '../../services/marketplaceService';
import { buildIceServers } from '../../services/webrtcCallService';
import type { MarketplaceCurrency, MarketplaceProduct, MarketplaceSeller } from '../../types/marketplace';

interface MarketplaceLiveShoppingModalProps {
  currentUserUid: string;
  currentUserName: string;
  seller?: MarketplaceSeller | null;
  sellerProducts?: MarketplaceProduct[];
  isAdmin?: boolean;
  initialMode?: 'watch' | 'host';
  initialSessionId?: string | null;
  currency: MarketplaceCurrency;
  exchangeRateUsdToBdt: number;
  onAddToCart: (p: MarketplaceProduct) => void;
  onBuyNow: (p: MarketplaceProduct) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

interface LiveChatMessage {
  id: string;
  uid: string;
  name: string;
  text: string;
  createdAtMs: number;
}

const MAX_MESH_PEERS = 12;

export const MarketplaceLiveShoppingModal: React.FC<MarketplaceLiveShoppingModalProps> = ({
  currentUserUid,
  currentUserName,
  seller,
  sellerProducts = [],
  isAdmin = false,
  initialMode = 'watch',
  initialSessionId = null,
  currency,
  exchangeRateUsdToBdt,
  onAddToCart,
  onBuyNow,
  onClose,
  onToast,
}) => {
  const canHost = Boolean(
    seller && (seller.status === 'approved' || seller.status === 'vip_grace') && (seller.liveShoppingApproved || isAdmin)
  );

  const [mode, setMode] = useState<'browse' | 'host_setup' | 'broadcasting' | 'watching'>(
    initialMode === 'host' && canHost ? 'host_setup' : 'browse'
  );
  const [sessions, setSessions] = useState<LiveSessionWithProducts[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [activeSession, setActiveSession] = useState<LiveSessionWithProducts | null>(null);

  // Host Setup State
  const [streamTitle, setStreamTitle] = useState('');
  const [streamDesc, setStreamDesc] = useState('');
  const [selectedPinIds, setSelectedPinIds] = useState<string[]>([]);
  const [startingStream, setStartingStream] = useState(false);

  // Media & WebRTC State
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const viewerPeerRef = useRef<RTCPeerConnection | null>(null);
  const processedHostCandidatesRef = useRef<Set<string>>(new Set());
  const processedViewerCandidatesRef = useRef<Map<string, Set<string>>>(new Map());

  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mediaStatus, setMediaStatus] = useState('');
  const [likesCount, setLikesCount] = useState(0);
  const [viewerCount, setViewerCount] = useState(1);

  // Chat State
  const [chatMessages, setChatMessages] = useState<LiveChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  const cleanupWebRtc = () => {
    hostPeersRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // ignore
      }
    });
    hostPeersRef.current.clear();
    processedViewerCandidatesRef.current.clear();

    if (viewerPeerRef.current) {
      try {
        viewerPeerRef.current.close();
      } catch {
        // ignore
      }
      viewerPeerRef.current = null;
    }
    processedHostCandidatesRef.current.clear();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      localStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const loadSessions = async () => {
    setLoadingList(true);
    try {
      const res = await fetchLiveShoppingSessions();
      const list = res.sessions || [];
      setSessions(list);
      if (initialSessionId && mode === 'browse') {
        const matched = list.find((s) => s.sessionId === initialSessionId);
        if (matched) {
          setActiveSession(matched);
          setLikesCount(matched.likesCount || 0);
          setViewerCount(matched.viewerCount || 1);
          setMode('watching');
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to fetch live streams.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    if (mode === 'browse') {
      void loadSessions();
    }
  }, [mode]);

  useEffect(() => {
    return () => {
      cleanupWebRtc();
    };
  }, []);

  // Subscribe to Firestore Live Chat + Session State when watching or broadcasting
  useEffect(() => {
    if (!activeSession || (mode !== 'broadcasting' && mode !== 'watching')) return;
    const sessionId = activeSession.sessionId;

    const chatQ = query(
      collection(db, 'marketplace_live_sessions', sessionId, 'messages'),
      orderBy('createdAtMs', 'asc'),
      fsLimit(80)
    );
    const unsubChat = onSnapshot(
      chatQ,
      (snap) => {
        const list: LiveChatMessage[] = snap.docs.map((d) => {
          const data = d.data() as Partial<LiveChatMessage>;
          return {
            id: d.id,
            uid: String(data.uid || ''),
            name: String(data.name || 'Shopper'),
            text: String(data.text || ''),
            createdAtMs: Number(data.createdAtMs || Date.now()),
          };
        });
        setChatMessages(list);
      },
      () => {}
    );

    const unsubSession = onSnapshot(
      doc(db, 'marketplace_live_sessions', sessionId),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as { status?: string; featuredProductId?: string | null };
        if (d.status === 'ended' && mode === 'watching') {
          onToast('Seller has ended this Live Shopping stream.');
          cleanupWebRtc();
          setActiveSession(null);
          setMode('browse');
        }
        if (d.featuredProductId !== undefined) {
          setActiveSession((prev) => (prev ? { ...prev, featuredProductId: d.featuredProductId } : prev));
        }
      },
      () => {}
    );

    return () => {
      unsubChat();
      unsubSession();
    };
  }, [activeSession?.sessionId, mode]);

  // HOST WEBRTC BROADCASTER SIGNALING
  useEffect(() => {
    if (mode !== 'broadcasting' || !activeSession) return;
    const sessionId = activeSession.sessionId;
    const stream = localStreamRef.current;
    if (!stream) return;

    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }

    const viewersRef = collection(db, 'marketplace_live_sessions', sessionId, 'viewers');
    const unsubViewers = onSnapshot(
      viewersRef,
      async (snap) => {
        setViewerCount(Math.max(1, snap.size + 1));
        for (const vDoc of snap.docs) {
          const viewerUid = vDoc.id;
          if (viewerUid === currentUserUid) continue;
          const vData = vDoc.data() as {
            status?: string;
            offer?: RTCSessionDescriptionInit;
            answer?: RTCSessionDescriptionInit;
            viewerCandidates?: string[];
          };

          if (!hostPeersRef.current.has(viewerUid) && hostPeersRef.current.size < MAX_MESH_PEERS) {
            const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
            hostPeersRef.current.set(viewerUid, pc);
            processedViewerCandidatesRef.current.set(viewerUid, new Set());

            stream.getTracks().forEach((track) => pc.addTrack(track, stream));

            pc.onicecandidate = (evt) => {
              if (!evt.candidate) return;
              void updateDoc(doc(db, 'marketplace_live_sessions', sessionId, 'viewers', viewerUid), {
                hostCandidates: arrayUnion(JSON.stringify(evt.candidate.toJSON())),
              }).catch(() => {});
            };

            pc.onconnectionstatechange = () => {
              if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                pc.close();
                hostPeersRef.current.delete(viewerUid);
              }
            };

            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              await setDoc(
                doc(db, 'marketplace_live_sessions', sessionId, 'viewers', viewerUid),
                {
                  offer: { type: offer.type, sdp: offer.sdp || '' },
                  status: 'offer_sent',
                },
                { merge: true }
              );
            } catch {
              // ignore offer error
            }
          }

          const pc = hostPeersRef.current.get(viewerUid);
          if (!pc) continue;

          if (vData.answer && !pc.currentRemoteDescription) {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(vData.answer));
            } catch {
              // ignore
            }
          }

          if (Array.isArray(vData.viewerCandidates)) {
            const seen = processedViewerCandidatesRef.current.get(viewerUid) || new Set<string>();
            for (const raw of vData.viewerCandidates) {
              if (seen.has(raw)) continue;
              seen.add(raw);
              try {
                const candidate = JSON.parse(raw) as RTCIceCandidateInit;
                if (pc.remoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(candidate));
                }
              } catch {
                // ignore
              }
            }
          }
        }
      },
      () => {}
    );

    return () => {
      unsubViewers();
    };
  }, [mode, activeSession?.sessionId, currentUserUid]);

  // VIEWER WEBRTC SIGNALING
  useEffect(() => {
    if (mode !== 'watching' || !activeSession) return;
    const sessionId = activeSession.sessionId;
    setMediaStatus('Connecting live camera & audio stream...');

    const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
    viewerPeerRef.current = pc;
    processedHostCandidatesRef.current.clear();

    const remoteStream = new MediaStream();
    if (videoRef.current) {
      videoRef.current.srcObject = remoteStream;
    }

    pc.ontrack = (evt) => {
      evt.streams[0]?.getTracks().forEach((track) => {
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
      if (videoRef.current) {
        videoRef.current.srcObject = remoteStream;
      }
      setMediaStatus('');
    };

    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      void updateDoc(doc(db, 'marketplace_live_sessions', sessionId, 'viewers', currentUserUid), {
        viewerCandidates: arrayUnion(JSON.stringify(evt.candidate.toJSON())),
      }).catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setMediaStatus('');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        setMediaStatus('Connection interrupted. Retrying...');
      }
    };

    const viewerDocRef = doc(db, 'marketplace_live_sessions', sessionId, 'viewers', currentUserUid);
    void setDoc(
      viewerDocRef,
      {
        uid: currentUserUid,
        name: currentUserName,
        status: 'joining',
        createdAtMs: Date.now(),
      },
      { merge: true }
    ).catch(() => {});

    const unsubViewer = onSnapshot(
      viewerDocRef,
      async (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as {
          offer?: RTCSessionDescriptionInit;
          answer?: RTCSessionDescriptionInit;
          hostCandidates?: string[];
        };
        if (data.offer && !pc.currentRemoteDescription) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await setDoc(
              viewerDocRef,
              {
                answer: { type: answer.type, sdp: answer.sdp || '' },
                status: 'connected',
              },
              { merge: true }
            );
          } catch {
            // ignore
          }
        }
        if (Array.isArray(data.hostCandidates) && pc.remoteDescription) {
          for (const raw of data.hostCandidates) {
            if (processedHostCandidatesRef.current.has(raw)) continue;
            processedHostCandidatesRef.current.add(raw);
            try {
              const cand = JSON.parse(raw) as RTCIceCandidateInit;
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch {
              // ignore
            }
          }
        }
      },
      () => {}
    );

    return () => {
      unsubViewer();
      cleanupWebRtc();
    };
  }, [mode, activeSession?.sessionId, currentUserUid, currentUserName]);

  const handleStartLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (streamTitle.trim().length < 3) {
      onToast('Enter a live title (min 3 characters).');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      onToast('WebRTC camera streaming is not supported in this browser.');
      return;
    }

    setStartingStream(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      localStreamRef.current = stream;

      const res = await startLiveShopping({
        title: streamTitle.trim(),
        description: streamDesc.trim(),
        pinnedProductIds: selectedPinIds,
      });

      const hydrated: LiveSessionWithProducts = {
        ...res.session,
        pinnedProducts: sellerProducts.filter((p) => res.session.pinnedProductIds.includes(p.id)),
      };

      await setDoc(doc(db, 'marketplace_live_sessions', res.session.sessionId), {
        sessionId: res.session.sessionId,
        sellerOwnerUid: currentUserUid,
        sellerStoreName: res.session.sellerStoreName,
        featuredProductId: res.session.featuredProductId || null,
        status: 'live',
        startedAtMs: Date.now(),
      });

      setActiveSession(hydrated);
      setLikesCount(0);
      setViewerCount(1);
      setMode('broadcasting');
      onToast('You are LIVE!');
    } catch (err) {
      cleanupWebRtc();
      onToast(err instanceof Error ? err.message : 'Camera or microphone permission is required to go live.');
    } finally {
      setStartingStream(false);
    }
  };

  const handleEndLive = async () => {
    if (!activeSession) return;
    const sid = activeSession.sessionId;
    try {
      await endLiveSession(sid);
      await updateDoc(doc(db, 'marketplace_live_sessions', sid), {
        status: 'ended',
        endedAtMs: Date.now(),
      }).catch(() => {});
      onToast('Live Shopping stream ended.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not end live session.');
    } finally {
      cleanupWebRtc();
      setActiveSession(null);
      setMode('browse');
    }
  };

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  };

  const toggleCam = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCamOff(nextOff);
  };

  const handlePinProduct = async (productId: string) => {
    if (!activeSession) return;
    try {
      await pinLiveProduct(activeSession.sessionId, productId);
      await updateDoc(doc(db, 'marketplace_live_sessions', activeSession.sessionId), {
        featuredProductId: productId,
      }).catch(() => {});
      setActiveSession((prev) => (prev ? { ...prev, featuredProductId: productId } : prev));
      onToast('Featured product pinned to live viewers!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to pin product.');
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !chatInput.trim()) return;
    const text = chatInput.trim().slice(0, 240);
    setChatInput('');
    try {
      await addDoc(collection(db, 'marketplace_live_sessions', activeSession.sessionId, 'messages'), {
        uid: currentUserUid,
        name: currentUserName,
        text,
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
      });
    } catch {
      onToast('Could not send chat message.');
    }
  };

  const handleLike = async () => {
    if (!activeSession) return;
    setLikesCount((c) => c + 1);
    try {
      const res = await likeLiveSession(activeSession.sessionId);
      setLikesCount(res.likesCount);
    } catch {
      // ignore optimistic mismatch
    }
  };

  const pinnedList = activeSession?.pinnedProducts || [];
  const featuredProduct =
    pinnedList.find((p) => p.id === activeSession?.featuredProductId) || pinnedList[0] || null;

  return (
    <div className="fixed inset-0 z-[135] flex items-center justify-center bg-black/75 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-700/60 bg-[#0B141A] text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#061812] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
              <Radio className="h-3 w-3 animate-pulse" /> Live Shopping
            </span>
            <h2 className="truncate text-sm font-extrabold">
              {activeSession ? activeSession.title : 'NEXUS Live Commerce Studio'}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {mode === 'browse' && canHost && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPinIds(sellerProducts.slice(0, 4).map((p) => p.id));
                  setMode('host_setup');
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#00A859] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#008E4B]"
              >
                <Video className="h-3.5 w-3.5" /> Go Live as Seller
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (mode === 'broadcasting') {
                  void handleEndLive();
                } else {
                  cleanupWebRtc();
                  onClose();
                }
              }}
              className="rounded-xl bg-white/10 p-2 hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {mode === 'browse' && (
          <div className="flex-1 overflow-y-auto p-5">
            {loadingList ? (
              <p className="py-12 text-center text-xs text-slate-400">Loading active Live Shopping rooms...</p>
            ) : sessions.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 p-10 text-center">
                <Radio className="h-10 w-10 text-rose-500" />
                <p className="mt-3 text-sm font-extrabold">No Sellers Are Live Right Now</p>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  Real seller WebRTC broadcasts appear here the moment an approved seller starts a Live Shopping room.
                </p>
                {canHost && (
                  <button
                    type="button"
                    onClick={() => setMode('host_setup')}
                    className="mt-4 rounded-xl bg-[#00A859] px-5 py-2.5 text-xs font-extrabold text-white"
                  >
                    Start My Live Stream
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sessions.map((s) => (
                  <div
                    key={s.sessionId}
                    className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#111B21] p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-black">
                          LIVE
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-300">
                          <Users className="h-3.5 w-3.5" /> {s.viewerCount}
                        </span>
                      </div>
                      <h3 className="mt-2.5 text-sm font-extrabold text-white">{s.title}</h3>
                      <p className="mt-0.5 text-xs text-emerald-400">{s.sellerStoreName}</p>
                      {s.description && <p className="mt-1.5 line-clamp-2 text-[11px] text-slate-400">{s.description}</p>}
                      <p className="mt-2 text-[11px] text-slate-400">
                        {s.pinnedProducts?.length || s.pinnedProductIds.length} pinned products
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSession(s);
                        setLikesCount(s.likesCount || 0);
                        setViewerCount(s.viewerCount || 1);
                        setMode('watching');
                      }}
                      className="mt-4 w-full rounded-xl bg-[#F85606] py-2.5 text-xs font-extrabold text-white hover:bg-[#E04800]"
                    >
                      Join Live Stream
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === 'host_setup' && (
          <form onSubmit={handleStartLive} className="flex-1 space-y-4 overflow-y-auto p-5">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              Your device camera &amp; microphone will broadcast live via WebRTC to marketplace shoppers.
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-300">Live Stream Title *</label>
                <input
                  required
                  value={streamTitle}
                  onChange={(e) => setStreamTitle(e.target.value)}
                  placeholder="e.g., Mega Unboxing + Flash Deals Tonight!"
                  className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2.5 text-xs text-white outline-none focus:border-[#00A859]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-slate-300">Camera Facing Mode</label>
                <select
                  value={facingMode}
                  onChange={(e) => setFacingMode(e.target.value as 'user' | 'environment')}
                  className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2.5 text-xs text-white"
                >
                  <option value="user">Front Camera</option>
                  <option value="environment">Rear / Product Camera</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-300">Stream Description (Optional)</label>
              <textarea
                rows={2}
                value={streamDesc}
                onChange={(e) => setStreamDesc(e.target.value)}
                placeholder="Tell shoppers what deals you are showcasing..."
                className="w-full rounded-xl border border-white/15 bg-[#111B21] px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="mb-2 block text-[11px] font-bold text-slate-300">
                Pin Products to Live Showcase ({selectedPinIds.length}/12)
              </label>
              {sellerProducts.length === 0 ? (
                <p className="text-xs text-slate-400">You have no active products yet.</p>
              ) : (
                <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                  {sellerProducts.map((p) => {
                    const checked = selectedPinIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-2 text-xs ${
                          checked ? 'border-[#00A859] bg-emerald-500/10' : 'border-white/10 bg-[#111B21]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedPinIds((prev) =>
                              checked ? prev.filter((id) => id !== p.id) : [...prev.slice(0, 11), p.id]
                            )
                          }
                        />
                        <span className="line-clamp-1 flex-1 font-semibold">{p.name}</span>
                        <span className="font-bold text-emerald-400">৳{p.sellingPriceBdt}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={startingStream}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <Radio className="h-4 w-4" />
                {startingStream ? 'Connecting Camera...' : 'Start Live Broadcast'}
              </button>
              <button
                type="button"
                onClick={() => setMode('browse')}
                className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {(mode === 'broadcasting' || mode === 'watching') && activeSession && (
          <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-3">
            {/* Video Stage */}
            <div className="relative flex flex-col justify-between bg-black lg:col-span-2">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted={mode === 'broadcasting'}
                className="h-72 w-full object-cover sm:h-[440px] lg:h-full"
              />

              {mediaStatus && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 p-4 text-center text-xs font-semibold text-slate-200">
                  {mediaStatus}
                </div>
              )}

              {/* Top Overlay */}
              <div className="absolute left-3 right-3 top-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-xs backdrop-blur">
                  <span className="font-bold text-white">{activeSession.sellerStoreName}</span>
                  <span className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Users className="h-3.5 w-3.5" /> {viewerCount}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLike()}
                  className="inline-flex items-center gap-1 rounded-full bg-rose-600/90 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-600"
                >
                  <Heart className="h-3.5 w-3.5 fill-white" /> {likesCount}
                </button>
              </div>

              {/* Host Controls or Featured Product Bar */}
              <div className="space-y-2 bg-gradient-to-t from-black via-black/80 to-transparent p-3">
                {mode === 'broadcasting' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleMic}
                      className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold"
                    >
                      {micMuted ? <MicOff className="h-3.5 w-3.5 text-rose-400" /> : <Mic className="h-3.5 w-3.5" />}
                      {micMuted ? 'Unmute' : 'Mute'}
                    </button>
                    <button
                      type="button"
                      onClick={toggleCam}
                      className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold"
                    >
                      {camOff ? <CameraOff className="h-3.5 w-3.5 text-rose-400" /> : <Camera className="h-3.5 w-3.5" />}
                      {camOff ? 'Cam On' : 'Cam Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEndLive()}
                      className="ml-auto rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-extrabold text-white"
                    >
                      End Stream
                    </button>
                  </div>
                )}

                {featuredProduct && (
                  <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-white/15 bg-[#111B21]/95 p-2.5 backdrop-blur">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-slate-800">
                        {featuredProduct.images[0] && (
                          <img src={featuredProduct.images[0]} alt={featuredProduct.name} className="h-full w-full object-cover" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-400">
                          <Pin className="h-3 w-3" /> Pinned Item
                        </p>
                        <p className="truncate text-xs font-bold text-white">{featuredProduct.name}</p>
                        <p className="text-xs font-black text-[#00D676]">
                          {formatMarketplacePrice(featuredProduct.sellingPriceBdt, currency, exchangeRateUsdToBdt)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onAddToCart(featuredProduct)}
                        className="rounded-xl bg-white/15 px-3 py-2 text-[11px] font-bold text-white hover:bg-white/25"
                      >
                        + Cart
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onBuyNow(featuredProduct);
                        }}
                        className="rounded-xl bg-[#F85606] px-3 py-2 text-[11px] font-extrabold text-white hover:bg-[#E04800]"
                      >
                        Buy Now
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right Sidebar: Pinned Switcher + Live Chat */}
            <div className="flex max-h-[380px] flex-col border-t border-white/10 bg-[#111B21] lg:max-h-full lg:border-l lg:border-t-0">
              {pinnedList.length > 0 && (
                <div className="border-b border-white/10 p-3">
                  <p className="mb-2 flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    <ShoppingBag className="h-3.5 w-3.5 text-[#F85606]" /> Showcase Products ({pinnedList.length})
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {pinnedList.map((p) => (
                      <div
                        key={p.id}
                        className={`flex w-44 shrink-0 items-center gap-2 rounded-xl border p-2 ${
                          p.id === activeSession.featuredProductId
                            ? 'border-[#F85606] bg-[#F85606]/10'
                            : 'border-white/10 bg-[#0B141A]'
                        }`}
                      >
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-slate-800">
                          {p.images[0] && <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11px] font-bold">{p.name}</p>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span className="text-[11px] font-extrabold text-emerald-400">৳{p.sellingPriceBdt}</span>
                            {mode === 'broadcasting' ? (
                              <button
                                type="button"
                                onClick={() => void handlePinProduct(p.id)}
                                className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-bold"
                              >
                                Pin
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onAddToCart(p)}
                                className="rounded bg-[#F85606] px-1.5 py-0.5 text-[9px] font-bold"
                              >
                                Add
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Live Chat Feed */}
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {chatMessages.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">Say hello in live chat!</p>
                ) : (
                  chatMessages.map((msg) => (
                    <div key={msg.id} className="rounded-xl bg-[#0B141A] px-3 py-2 text-xs">
                      <span className="font-extrabold text-emerald-400">{msg.name}: </span>
                      <span className="text-slate-200">{msg.text}</span>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendChat} className="flex items-center gap-2 border-t border-white/10 p-2.5">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask about size, stock, or deal..."
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0B141A] px-3 py-2 text-xs text-white outline-none focus:border-[#00A859]"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="rounded-xl bg-[#00A859] p-2 text-white disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
