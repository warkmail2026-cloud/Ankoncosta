import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Gauge,
  Lock,
  Mic,
  MicOff,
  PhoneIncoming,
  PhoneOff,
  RefreshCw,
  Sparkles,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { WebRtcCallSignal } from '../types';
import { Avatar } from './Avatar';

interface IncomingCallModalProps {
  signal: WebRtcCallSignal | null;
  onAccept: (signal: WebRtcCallSignal) => void;
  onDecline: (signal: WebRtcCallSignal) => void;
}

export const IncomingCallModal: React.FC<IncomingCallModalProps> = ({
  signal,
  onAccept,
  onDecline,
}) => {
  if (!signal) return null;

  return (
    <div className="fixed inset-x-0 safe-top-offset z-[80] px-4 flex justify-center animate-notif-slide">
      <div className="w-full max-w-md rounded-3xl bg-[#111B21]/95 backdrop-blur-xl border border-[#25D366]/40 shadow-2xl p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <Avatar
            name={signal.callerName}
            src={signal.callerAvatar}
            color={signal.callerColor || '#00A884'}
            size="lg"
            isOnline
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#25D366] uppercase tracking-wider">
              Incoming {signal.isGroupCall ? 'Group ' : ''}
              {signal.callType === 'video' ? 'Video Call' : 'Voice Call'}
            </p>
            <h3 className="text-lg font-display font-bold text-[#E9EDEF] truncate">
              {signal.callerName}
            </h3>
            <p className="text-xs text-[#8696A0]">NEXUS CHAT PRO encrypted call</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onDecline(signal)}
            aria-label="Decline call"
            className="w-12 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg transition-transform active:scale-95"
          >
            <PhoneOff className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => onAccept(signal)}
            aria-label="Accept call"
            className="w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] flex items-center justify-center shadow-lg transition-transform active:scale-95"
          >
            {signal.callType === 'video' ? (
              <Video className="w-5 h-5" />
            ) : (
              <PhoneIncoming className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ActiveCallOverlayProps {
  call: {
    contactName: string;
    callType: 'audio' | 'video';
    avatar?: string;
    color?: string;
    isGroupCall?: boolean;
    statusText?: string;
    connected: boolean;
    errorMessage?: string | null;
    localStream?: MediaStream | null;
    remoteStream?: MediaStream | null;
    lowDataMode?: boolean;
  } | null;
  onSwitchCamera?: () => Promise<void> | void;
  onToggleQualityMode?: () => Promise<void> | void;
  onEndCall: (durationSeconds: number) => void;
}

export const ActiveCallOverlay: React.FC<ActiveCallOverlayProps> = ({
  call,
  onSwitchCamera,
  onToggleQualityMode,
  onEndCall,
}) => {
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [videoOn, setVideoOn] = useState(true);
  const [switchingCam, setSwitchingCam] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!call) {
      setSeconds(0);
      setMuted(false);
      setSpeaker(true);
      setVideoOn(true);
      return;
    }
    setVideoOn(call.callType === 'video');
  }, [call?.contactName, call?.callType]);

  useEffect(() => {
    if (!call || !call.connected) return;
    const interval = window.setInterval(() => {
      setSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [call, call?.connected]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = call?.localStream || null;
    }
  }, [call?.localStream, videoOn]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = call?.remoteStream || null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = call?.remoteStream || null;
      remoteAudioRef.current.muted = !speaker;
    }
  }, [call?.remoteStream, speaker]);

  if (!call) return null;

  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');
  const hasRemoteVideo = Boolean(call.remoteStream && call.remoteStream.getVideoTracks().length > 0);
  const hasLocalVideo = Boolean(call.localStream && call.localStream.getVideoTracks().length > 0 && videoOn);

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    call.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
  };

  const handleToggleVideo = () => {
    const nextVideo = !videoOn;
    setVideoOn(nextVideo);
    call.localStream?.getVideoTracks().forEach((t) => {
      t.enabled = nextVideo;
    });
  };

  const handleSwitchCam = async () => {
    if (!onSwitchCamera || switchingCam) return;
    setSwitchingCam(true);
    try {
      await onSwitchCamera();
    } finally {
      setSwitchingCam(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] bg-gradient-to-b from-[#0B141A] via-[#111B21] to-[#071A15] text-white flex flex-col justify-between px-4 sm:px-6 pt-[max(1.25rem,env(safe-area-inset-top,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] safe-x overflow-hidden">
      {/* Hidden/Remote Audio Output */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Fullscreen Remote Video Feed when connected on video */}
      {call.callType === 'video' && hasRemoteVideo && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover z-0"
        />
      )}

      {/* Top Encrypted Header + Direct Audio/Data Mode Toggle */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2">
        <div className="flex items-center gap-1.5 text-xs text-[#D1D7DB] bg-black/35 backdrop-blur-sm px-3 py-1 rounded-full">
          <Lock className="w-3.5 h-3.5 text-[#25D366]" />
          <span>
            {call.isGroupCall ? 'Group WebRTC Call · End-to-end encrypted' : 'WebRTC P2P · End-to-end encrypted'}
          </span>
        </div>

        {onToggleQualityMode && (
          <button
            type="button"
            onClick={() => void onToggleQualityMode()}
            aria-label={call.lowDataMode ? 'Switch to High Quality Audio' : 'Switch to Data Saver mode'}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors backdrop-blur-sm ${
              call.lowDataMode
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/40 hover:bg-amber-500/30'
                : 'bg-[#25D366]/20 text-[#25D366] border-[#25D366]/45 hover:bg-[#25D366]/30'
            }`}
          >
            {call.lowDataMode ? (
              <>
                <Gauge className="w-3.5 h-3.5" />
                <span>Data Saver (24kbps)</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>High Quality Audio</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Center Avatar / Caller Info (shown on voice calls or while video connecting) */}
      {(!hasRemoteVideo || call.callType === 'audio') && (
        <div className="relative z-10 flex flex-col items-center text-center my-auto">
          <Avatar
            name={call.contactName}
            src={call.avatar}
            color={call.color || '#00A884'}
            size="xl"
            className="ring-4 ring-[#25D366]/35 mb-5"
          />
          <h2 className="text-2xl font-display font-bold">{call.contactName}</h2>
          <p className="text-sm text-[#8696A0] mt-2 font-mono tabular-nums">
            {call.connected
              ? `${mins}:${secs}`
              : call.statusText || (call.callType === 'video' ? 'Video calling...' : 'Calling...')}
          </p>
        </div>
      )}

      {/* Connected Timer Overlay for Video */}
      {hasRemoteVideo && call.callType === 'video' && (
        <div className="relative z-10 flex flex-col items-center mt-2">
          <h2 className="text-lg font-display font-bold drop-shadow">{call.contactName}</h2>
          <span className="text-xs font-mono tabular-nums px-2.5 py-0.5 rounded-full bg-black/45 mt-1">
            {mins}:{secs}
          </span>
        </div>
      )}

      {/* Local Camera PIP */}
      {call.callType === 'video' && hasLocalVideo && (
        <div className="absolute right-4 bottom-28 z-20 w-28 h-40 rounded-2xl overflow-hidden border-2 border-white/25 bg-[#0B141A] shadow-2xl">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover scale-x-[-1]"
          />
        </div>
      )}

      {/* Permission / Connection Error Banner */}
      {call.errorMessage && (
        <div className="relative z-20 max-w-md w-full mx-auto rounded-2xl bg-rose-500/20 border border-rose-500/40 px-4 py-3 text-xs text-rose-200 flex items-start gap-2 mb-3">
          <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
          <span>{call.errorMessage}</span>
        </div>
      )}

      {/* Call Control Bar */}
      <div className="relative z-20 max-w-md w-full mx-auto bg-[#202C33]/90 backdrop-blur-md rounded-3xl p-3 sm:p-4 flex flex-wrap items-center justify-around gap-2 border border-white/10">
        <button
          type="button"
          onClick={() => setSpeaker((prev) => !prev)}
          aria-label="Toggle speaker"
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
            speaker ? 'bg-white/20 text-white' : 'bg-white/5 text-[#8696A0]'
          }`}
        >
          {speaker ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </button>

        {call.callType === 'video' && (
          <>
            <button
              type="button"
              onClick={handleToggleVideo}
              aria-label="Toggle camera"
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                videoOn ? 'bg-white/20 text-white' : 'bg-white/5 text-[#8696A0]'
              }`}
            >
              {videoOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
            </button>
            {onSwitchCamera && (
              <button
                type="button"
                disabled={switchingCam}
                onClick={() => void handleSwitchCam()}
                aria-label="Switch front or back camera"
                className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-5 h-5 ${switchingCam ? 'animate-spin' : ''}`} />
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={handleToggleMute}
          aria-label="Toggle mute"
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
            muted ? 'bg-white text-[#0B141A]' : 'bg-white/10 text-white'
          }`}
        >
          {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={() => onEndCall(seconds)}
          aria-label="End call"
          className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-colors"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
