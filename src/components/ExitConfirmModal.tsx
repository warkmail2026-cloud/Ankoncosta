import React, { useCallback, useEffect, useState } from 'react';
import { LogOut, Volume2, VolumeX } from 'lucide-react';
import {
  stopExitPopupSadVoice,
  triggerExitPopupSadVoice,
} from '../services/exitVoiceService';

interface ExitConfirmModalProps {
  open: boolean;
  onStay: () => void;
  onExit: () => void;
}

export const ExitConfirmModal: React.FC<ExitConfirmModalProps> = ({
  open,
  onStay,
  onExit,
}) => {
  const [isVoiceSpeaking, setIsVoiceSpeaking] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);

  const handleStay = useCallback(() => {
    stopExitPopupSadVoice();
    setIsVoiceSpeaking(false);
    onStay();
  }, [onStay]);

  const handleExit = useCallback(() => {
    stopExitPopupSadVoice();
    setIsVoiceSpeaking(false);
    onExit();
  }, [onExit]);

  useEffect(() => {
    if (!open) {
      stopExitPopupSadVoice();
      setIsVoiceSpeaking(false);
      setVoiceMuted(false);
      return;
    }

    const cleanupVoice = triggerExitPopupSadVoice({
      onSpeakingChange: setIsVoiceSpeaking,
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleStay();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      cleanupVoice();
      stopExitPopupSadVoice();
      setIsVoiceSpeaking(false);
    };
  }, [open, handleStay]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="nexus-exit-dialog-title"
      aria-describedby="nexus-exit-dialog-desc"
      onClick={handleStay}
      className="fixed inset-0 z-[1500] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xs sm:max-w-sm rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] p-6 shadow-2xl text-center space-y-4 animate-sheet-up overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-32 rounded-full bg-gradient-to-b from-cyan-400/15 via-[#25D366]/10 to-transparent blur-2xl"
        />

        {/* Mute / Replay Audio Control */}
        <button
          type="button"
          onClick={() => {
            if (isVoiceSpeaking || !voiceMuted) {
              stopExitPopupSadVoice();
              setIsVoiceSpeaking(false);
              setVoiceMuted(true);
            } else {
              setVoiceMuted(false);
              triggerExitPopupSadVoice({
                onSpeakingChange: setIsVoiceSpeaking,
              });
            }
          }}
          aria-label={voiceMuted ? 'Play voice prompt' : 'Mute voice prompt'}
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-slate-600 dark:text-[#8696A0] flex items-center justify-center transition-colors"
        >
          {voiceMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />}
        </button>

        {/* Expressive Sad Emoji Emblem */}
        <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-gradient-to-tr from-[#00A884]/25 via-cyan-400/20 to-amber-300/20 blur-md"
          />
          <div className="relative w-16 h-16 rounded-2xl bg-slate-50 dark:bg-[#182229] border border-cyan-500/30 dark:border-[#25D366]/35 shadow-inner flex items-center justify-center">
            <span
              role="img"
              aria-label="Sad face"
              className="text-4xl leading-none select-none"
            >
              😢
            </span>
          </div>
        </div>

        <div className="space-y-1.5 relative">
          <h2
            id="nexus-exit-dialog-title"
            className="text-lg font-display font-bold text-slate-900 dark:text-[#E9EDEF]"
          >
            Already leaving us?
          </h2>
          <p
            id="nexus-exit-dialog-desc"
            className="text-sm text-slate-600 dark:text-[#A3B3BC] leading-relaxed"
          >
            We&apos;ll miss you! Are you sure you want to leave?
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1 relative">
          <button
            type="button"
            autoFocus
            onClick={handleStay}
            className="min-h-[44px] px-4 py-2.5 rounded-full bg-gradient-to-r from-[#25D366] to-[#00A884] hover:brightness-105 text-[#0B141A] text-sm font-bold shadow-lg shadow-[#25D366]/20 transition-all"
          >
            Not Now
          </button>
          <button
            type="button"
            onClick={handleExit}
            className="min-h-[44px] px-4 py-2.5 rounded-full bg-slate-100 dark:bg-[#202C33] hover:bg-rose-500/15 hover:text-rose-400 text-slate-700 dark:text-[#E9EDEF] text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors border border-slate-200 dark:border-[#2A3942]"
          >
            <LogOut className="w-4 h-4" />
            <span>Exit</span>
          </button>
        </div>
      </div>
    </div>
  );
};
