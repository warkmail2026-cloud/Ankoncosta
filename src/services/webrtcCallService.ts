import {
  Database,
  get as rtdbGet,
  onChildAdded,
  onDisconnect,
  onValue,
  push as rtdbPush,
  ref as rtdbRef,
  remove as rtdbRemove,
  set as rtdbSet,
  update as rtdbUpdate,
} from 'firebase/database';
import { rtdb } from '../firebase';
import { SystemConfig, WebRtcCallSignal } from '../types';

function requireRtdb(): Database {
  if (!rtdb) {
    throw new Error('Firebase Realtime Database is not initialized for WebRTC signaling.');
  }
  return rtdb;
}

export function buildIceServers(systemConfig?: SystemConfig): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ];
  if (systemConfig?.turnServers && systemConfig.turnServers.trim()) {
    const urls = systemConfig.turnServers
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.push({
        urls,
        username: systemConfig.turnUsername || undefined,
        credential: systemConfig.turnCredential || undefined,
      });
    }
  }
  return servers;
}

export async function requestCallMediaStream(
  callType: 'audio' | 'video',
  facingMode: 'user' | 'environment' = 'user',
  lowDataMode = false
): Promise<MediaStream> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new Error('Your browser does not support WebRTC microphone/camera capture.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video:
        callType === 'video'
          ? lowDataMode
            ? { facingMode, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 15 } }
            : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }
          : false,
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error(
        `Permission denied: please allow ${callType === 'video' ? 'camera & microphone' : 'microphone'} access in browser settings.`
      );
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw new Error(`No ${callType === 'video' ? 'camera or microphone' : 'microphone'} device was detected.`);
    }
    if (callType === 'video') {
      // Graceful fallback to audio-only if camera hardware fails while mic works
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } catch {
        // throw original below
      }
    }
    throw new Error(err instanceof Error ? err.message : 'Unable to access media devices.');
  }
}

export function subscribeIncomingCalls(
  uid: string,
  onIncoming: (calls: WebRtcCallSignal[]) => void
): () => void {
  if (!rtdb) {
    onIncoming([]);
    return () => {};
  }
  const dbRtdb = rtdb;
  const ref = rtdbRef(dbRtdb, `user_incoming_calls/${uid}`);
  return onValue(
    ref,
    (snapshot) => {
      const val = snapshot.val() as Record<string, WebRtcCallSignal> | null;
      if (!val) {
        onIncoming([]);
        return;
      }
      const now = Date.now();
      const active: WebRtcCallSignal[] = [];
      for (const [key, item] of Object.entries(val)) {
        if (!item) continue;
        // Ignore stale ringing records older than 90 seconds
        if (item.status === 'ringing' && now - Number(item.createdAtMs || 0) < 90_000) {
          active.push({ ...item, callId: item.callId || key });
        } else if (now - Number(item.createdAtMs || 0) >= 90_000) {
          void rtdbRemove(rtdbRef(dbRtdb, `user_incoming_calls/${uid}/${key}`)).catch(() => {});
        }
      }
      onIncoming(active.sort((a, b) => b.createdAtMs - a.createdAtMs));
    },
    () => onIncoming([])
  );
}

export async function checkPeerBusy(peerUid: string): Promise<boolean> {
  if (!rtdb) return false;
  try {
    const snap = await rtdbGet(rtdbRef(rtdb, `user_incoming_calls/${peerUid}`));
    const val = snap.val() as Record<string, WebRtcCallSignal> | null;
    if (!val) return false;
    const now = Date.now();
    return Object.values(val).some(
      (c) => (c.status === 'ringing' || c.status === 'accepted') && now - Number(c.createdAtMs || 0) < 120_000
    );
  } catch {
    return false;
  }
}

export interface ManagedCallSession {
  callId: string;
  pc: RTCPeerConnection | null;
  groupPeers: Map<string, RTCPeerConnection>;
  lowDataMode: boolean;
  setQualityMode: (lowData: boolean) => Promise<void>;
  cleanup: () => Promise<void>;
  switchCamera: (stream: MediaStream, nextFacing: 'user' | 'environment') => Promise<MediaStream>;
}

async function applySenderQualityParams(
  pc: RTCPeerConnection | null,
  groupPeers: Map<string, RTCPeerConnection>,
  localStream: MediaStream,
  lowData: boolean
): Promise<void> {
  const applyToPeer = async (peer: RTCPeerConnection | null) => {
    if (!peer) return;
    const senders = peer.getSenders();
    await Promise.allSettled(
      senders.map(async (sender) => {
        const kind = sender.track?.kind;
        if (!kind) return;
        const p = sender.getParameters();
        if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
        p.encodings[0].maxBitrate =
          kind === 'video' ? (lowData ? 250_000 : 1_500_000) : lowData ? 24_000 : 96_000;
        await sender.setParameters(p);
      })
    );
  };
  await applyToPeer(pc);
  await Promise.allSettled(Array.from(groupPeers.values()).map((gp) => applyToPeer(gp)));

  const videoTrack = localStream.getVideoTracks()[0];
  if (videoTrack && typeof videoTrack.applyConstraints === 'function') {
    try {
      await videoTrack.applyConstraints(
        lowData
          ? { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 15 } }
          : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 30 } }
      );
    } catch {
      // Some mobile cameras lock active resolution constraints; sender bitrate still applies cleanly
    }
  }
}

export async function initiateOutgoingWebRtcCall(params: {
  callerUid: string;
  callerName: string;
  callerAvatar?: string;
  callerColor?: string;
  calleeUid: string;
  calleeName: string;
  calleeAvatar?: string;
  calleeColor?: string;
  chatId?: string;
  callType: 'audio' | 'video';
  isGroupCall: boolean;
  participantUids?: string[];
  localStream: MediaStream;
  systemConfig?: SystemConfig;
  lowDataMode?: boolean;
  onRemoteStream: (peerUid: string, stream: MediaStream) => void;
  onRemotePeerLeft?: (peerUid: string) => void;
  onStatusChange: (status: WebRtcCallSignal['status'], reason?: string) => void;
}): Promise<ManagedCallSession> {
  const callId = `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const participants: Record<string, boolean> = { [params.callerUid]: true };
  if (params.calleeUid && !params.isGroupCall) {
    participants[params.calleeUid] = true;
  }
  (params.participantUids || []).forEach((u) => {
    if (u) participants[u] = true;
  });

  if (!params.isGroupCall && params.calleeUid) {
    const isBusy = await checkPeerBusy(params.calleeUid);
    if (isBusy) {
      params.onStatusChange('busy', `${params.calleeName} is currently on another call.`);
    }
  }

  const dbRtdb = requireRtdb();
  const pc = new RTCPeerConnection({ iceServers: buildIceServers(params.systemConfig) });
  const remoteStream = new MediaStream();
  const groupPeers = new Map<string, RTCPeerConnection>();

  params.localStream.getTracks().forEach((track) => {
    const sender = pc.addTrack(track, params.localStream);
    if ((params as { lowDataMode?: boolean }).lowDataMode) {
      const p = sender.getParameters();
      if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
      p.encodings[0].maxBitrate = track.kind === 'video' ? 250_000 : 24_000;
      void sender.setParameters(p).catch(() => {});
    }
  });

  pc.ontrack = (ev) => {
    ev.streams[0]?.getTracks().forEach((t) => remoteStream.addTrack(t));
    if (ev.streams.length === 0 && ev.track) {
      remoteStream.addTrack(ev.track);
    }
    params.onRemoteStream(params.calleeUid || 'peer', remoteStream);
  };

  pc.onicecandidate = (ev) => {
    if (!ev.candidate) return;
    void rtdbPush(rtdbRef(dbRtdb, `webrtc_calls/${callId}/iceCaller`), ev.candidate.toJSON());
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') {
      params.onStatusChange('accepted');
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      params.onStatusChange('ended', 'Network connection lost.');
    }
  };

  const offer = await pc.createOffer({
    offerToReceiveAudio: true,
    offerToReceiveVideo: params.callType === 'video',
  });
  await pc.setLocalDescription(offer);

  const nowMs = Date.now();
  const signalPayload: WebRtcCallSignal = {
    callId,
    callerUid: params.callerUid,
    callerName: params.callerName,
    callerAvatar: params.callerAvatar || '',
    callerColor: params.callerColor || '#00A884',
    calleeUid: params.calleeUid,
    calleeName: params.calleeName,
    calleeAvatar: params.calleeAvatar || '',
    calleeColor: params.calleeColor || '#00A884',
    chatId: params.chatId || '',
    callType: params.callType,
    isGroupCall: params.isGroupCall,
    participantUids: Object.keys(participants),
    status: 'ringing',
    offerSdp: JSON.stringify(offer),
    createdAtMs: nowMs,
  };

  const callRef = rtdbRef(dbRtdb, `webrtc_calls/${callId}`);
  await rtdbSet(callRef, { ...signalPayload, participants });
  void onDisconnect(rtdbRef(dbRtdb, `webrtc_calls/${callId}/status`)).set('ended');

  // Notify callee(s) via user_incoming_calls
  const notifyUids = params.isGroupCall
    ? (params.participantUids || []).filter((u) => u && u !== params.callerUid)
    : params.calleeUid
      ? [params.calleeUid]
      : [];

  for (const targetUid of notifyUids) {
    await rtdbSet(rtdbRef(dbRtdb, `user_incoming_calls/${targetUid}/${callId}`), {
      callId,
      callerUid: params.callerUid,
      callerName: params.callerName,
      callerAvatar: params.callerAvatar || '',
      callerColor: params.callerColor || '#00A884',
      calleeUid: targetUid,
      calleeName: params.calleeName,
      chatId: params.chatId || '',
      callType: params.callType,
      isGroupCall: params.isGroupCall,
      status: 'ringing',
      createdAtMs: nowMs,
    });
  }

  let answerApplied = false;
  const unsubCall = onValue(callRef, async (snap) => {
    const data = snap.val() as WebRtcCallSignal | null;
    if (!data) return;
    if (data.status === 'rejected') {
      params.onStatusChange('rejected', `${params.calleeName} declined the call.`);
    } else if (data.status === 'busy') {
      params.onStatusChange('busy', `${params.calleeName} is busy on another call.`);
    } else if (data.status === 'ended') {
      params.onStatusChange('ended');
    } else if (data.status === 'accepted' && data.answerSdp && !answerApplied) {
      answerApplied = true;
      try {
        const desc = JSON.parse(data.answerSdp) as RTCSessionDescriptionInit;
        await pc.setRemoteDescription(new RTCSessionDescription(desc));
        params.onStatusChange('accepted');
      } catch {
        // Ignore race condition if already set
      }
    }
  });

  const unsubCalleeIce = onChildAdded(rtdbRef(dbRtdb, `webrtc_calls/${callId}/iceCallee`), async (snap) => {
    const candidate = snap.val() as RTCIceCandidateInit | null;
    if (candidate) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore ICE candidate before remote description
      }
    }
  });

  // Auto timeout after 40s if still ringing
  const ringTimer = window.setTimeout(async () => {
    const s = await rtdbGet(rtdbRef(dbRtdb, `webrtc_calls/${callId}/status`));
    if (s.val() === 'ringing') {
      await rtdbUpdate(callRef, { status: 'timeout', endedAtMs: Date.now() });
      params.onStatusChange('timeout', 'No answer.');
    }
  }, 40_000);

  const cleanup = async () => {
    window.clearTimeout(ringTimer);
    unsubCall();
    unsubCalleeIce();
    try {
      await rtdbUpdate(callRef, { status: 'ended', endedAtMs: Date.now() });
      for (const targetUid of notifyUids) {
        await rtdbRemove(rtdbRef(dbRtdb, `user_incoming_calls/${targetUid}/${callId}`));
      }
    } catch {
      // Best-effort cleanup
    }
    pc.close();
    groupPeers.forEach((gp) => gp.close());
    params.localStream.getTracks().forEach((t) => t.stop());
  };

  const switchCamera = async (stream: MediaStream, nextFacing: 'user' | 'environment'): Promise<MediaStream> => {
    const newVideoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    const newTrack = newVideoStream.getVideoTracks()[0];
    const oldTrack = stream.getVideoTracks()[0];
    if (newTrack) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);
      if (oldTrack) {
        oldTrack.stop();
        stream.removeTrack(oldTrack);
      }
      stream.addTrack(newTrack);
    }
    return stream;
  };

  let currentLowData = Boolean(params.lowDataMode);
  const session: ManagedCallSession = {
    callId,
    pc,
    groupPeers,
    lowDataMode: currentLowData,
    setQualityMode: async (lowData: boolean) => {
      currentLowData = lowData;
      session.lowDataMode = lowData;
      await applySenderQualityParams(pc, groupPeers, params.localStream, lowData);
    },
    cleanup,
    switchCamera,
  };
  return session;
}

export async function answerIncomingWebRtcCall(params: {
  signal: WebRtcCallSignal;
  myUid: string;
  localStream: MediaStream;
  systemConfig?: SystemConfig;
  lowDataMode?: boolean;
  onRemoteStream: (peerUid: string, stream: MediaStream) => void;
  onStatusChange: (status: WebRtcCallSignal['status'], reason?: string) => void;
}): Promise<ManagedCallSession> {
  const { signal, myUid } = params;
  const dbRtdb = requireRtdb();
  const callRef = rtdbRef(dbRtdb, `webrtc_calls/${signal.callId}`);
  const snap = await rtdbGet(callRef);
  const fullData = snap.val() as WebRtcCallSignal | null;
  if (!fullData || !fullData.offerSdp) {
    throw new Error('Call offer has expired or was cancelled.');
  }

  let offerDesc: RTCSessionDescriptionInit;
  try {
    offerDesc = JSON.parse(fullData.offerSdp) as RTCSessionDescriptionInit;
  } catch {
    throw new Error('Call offer is invalid or has expired.');
  }

  const pc = new RTCPeerConnection({ iceServers: buildIceServers(params.systemConfig) });
  const remoteStream = new MediaStream();
  const groupPeers = new Map<string, RTCPeerConnection>();

  params.localStream.getTracks().forEach((t) => {
    const sender = pc.addTrack(t, params.localStream);
    if (params.lowDataMode) {
      const p = sender.getParameters();
      if (!p.encodings || p.encodings.length === 0) p.encodings = [{}];
      p.encodings[0].maxBitrate = t.kind === 'video' ? 250_000 : 24_000;
      void sender.setParameters(p).catch(() => {});
    }
  });

  pc.ontrack = (ev) => {
    ev.streams[0]?.getTracks().forEach((t) => remoteStream.addTrack(t));
    if (ev.streams.length === 0 && ev.track) {
      remoteStream.addTrack(ev.track);
    }
    params.onRemoteStream(signal.callerUid, remoteStream);
  };

  pc.onicecandidate = (ev) => {
    if (!ev.candidate) return;
    void rtdbPush(rtdbRef(dbRtdb, `webrtc_calls/${signal.callId}/iceCallee`), ev.candidate.toJSON());
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') {
      params.onStatusChange('accepted');
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      params.onStatusChange('ended', 'Network connection lost.');
    }
  };

  await pc.setRemoteDescription(new RTCSessionDescription(offerDesc));

  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  await rtdbUpdate(callRef, {
    status: 'accepted',
    answerSdp: JSON.stringify(answer),
    acceptedAtMs: Date.now(),
  });
  await rtdbUpdate(rtdbRef(dbRtdb, `user_incoming_calls/${myUid}/${signal.callId}`), {
    status: 'accepted',
  });

  const unsubCallerIce = onChildAdded(
    rtdbRef(dbRtdb, `webrtc_calls/${signal.callId}/iceCaller`),
    async (cSnap) => {
      const candidate = cSnap.val() as RTCIceCandidateInit | null;
      if (candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // ignore
        }
      }
    }
  );

  const unsubCallStatus = onValue(callRef, (s) => {
    const d = s.val() as WebRtcCallSignal | null;
    if (d && (d.status === 'ended' || d.status === 'rejected' || d.status === 'timeout')) {
      params.onStatusChange(d.status);
    }
  });

  const cleanup = async () => {
    unsubCallerIce();
    unsubCallStatus();
    try {
      await rtdbUpdate(callRef, { status: 'ended', endedAtMs: Date.now() });
      await rtdbRemove(rtdbRef(dbRtdb, `user_incoming_calls/${myUid}/${signal.callId}`));
    } catch {
      // ignore
    }
    pc.close();
    params.localStream.getTracks().forEach((t) => t.stop());
  };

  const switchCamera = async (stream: MediaStream, nextFacing: 'user' | 'environment'): Promise<MediaStream> => {
    const newVideoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    const newTrack = newVideoStream.getVideoTracks()[0];
    const oldTrack = stream.getVideoTracks()[0];
    if (newTrack) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);
      if (oldTrack) {
        oldTrack.stop();
        stream.removeTrack(oldTrack);
      }
      stream.addTrack(newTrack);
    }
    return stream;
  };

  let currentLowData = Boolean(params.lowDataMode);
  const session: ManagedCallSession = {
    callId: signal.callId,
    pc,
    groupPeers,
    lowDataMode: currentLowData,
    setQualityMode: async (lowData: boolean) => {
      currentLowData = lowData;
      session.lowDataMode = lowData;
      await applySenderQualityParams(pc, groupPeers, params.localStream, lowData);
    },
    cleanup,
    switchCamera,
  };
  return session;
}

export async function rejectOrBusyIncomingCall(
  signal: WebRtcCallSignal,
  myUid: string,
  reason: 'rejected' | 'busy'
): Promise<void> {
  if (!rtdb) return;
  try {
    await rtdbUpdate(rtdbRef(rtdb, `webrtc_calls/${signal.callId}`), {
      status: reason,
      endedAtMs: Date.now(),
    });
    await rtdbRemove(rtdbRef(rtdb, `user_incoming_calls/${myUid}/${signal.callId}`));
  } catch {
    // ignore
  }
}

export function startRingToneLoop(
  isOutgoingRingback: boolean,
  ringtoneName = 'Emerald Pulse'
): () => void {
  if (!isOutgoingRingback && ringtoneName === 'Silent') {
    return () => {};
  }
  let stopped = false;
  let timer: number | null = null;

  const tick = () => {
    if (stopped) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = ringtoneName === 'Classic Ring' && !isOutgoingRingback ? 'triangle' : 'sine';
      if (isOutgoingRingback) {
        osc.frequency.setValueAtTime(440, now);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        osc.start(now);
        osc.stop(now + 0.68);
      } else if (ringtoneName === 'Classic Ring') {
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.setValueAtTime(740, now + 0.14);
        osc.frequency.setValueAtTime(587.33, now + 0.28);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
        osc.start(now);
        osc.stop(now + 0.54);
      } else if (ringtoneName === 'Warm Marimba') {
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.14);
        osc.frequency.setValueAtTime(783.99, now + 0.28);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
        osc.start(now);
        osc.stop(now + 0.54);
      } else {
        osc.frequency.setValueAtTime(659.25, now);
        osc.frequency.setValueAtTime(880, now + 0.16);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        osc.start(now);
        osc.stop(now + 0.5);
      }
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 750);
    } catch {
      // Ignore Web Audio gesture restriction
    }
  };

  tick();
  timer = window.setInterval(tick, 2200);
  return () => {
    stopped = true;
    if (timer !== null) window.clearInterval(timer);
  };
}
