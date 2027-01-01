import React, { useEffect, useMemo, useState } from 'react';
import { Gamepad2, Play, ShieldAlert, X } from 'lucide-react';
import { GameInviteRecord, GameRoomState } from '../../types';
import {
  formatReadableGameError,
  joinGameRoomByCode,
  respondToGameInvite,
  subscribeMyGameInvites,
} from '../../services/gamesMultiplayerService';
import { Avatar } from '../Avatar';

interface GlobalGameInvitesModalProps {
  currentUid: string;
  currentName: string;
  currentAvatar?: string;
  onJoinRoom: (room: GameRoomState) => void;
}

export const GlobalGameInvitesModal: React.FC<GlobalGameInvitesModalProps> = ({
  currentUid,
  currentName,
  currentAvatar,
  onJoinRoom,
}) => {
  const [invites, setInvites] = useState<GameInviteRecord[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!currentUid) {
      setInvites([]);
      return;
    }
    const unsub = subscribeMyGameInvites(currentUid, (list) => {
      setInvites(list);
    });
    return unsub;
  }, [currentUid]);

  const activeInvite = useMemo(
    () => invites.find((inv) => !dismissedIds[inv.inviteId]) || null,
    [invites, dismissedIds]
  );

  useEffect(() => {
    setError('');
  }, [activeInvite?.inviteId]);

  if (!activeInvite) return null;

  const dismissCurrent = (inviteId: string) => {
    setDismissedIds((prev) => ({ ...prev, [inviteId]: true }));
  };

  const handleAccept = async (invite: GameInviteRecord) => {
    setBusy(true);
    setError('');
    try {
      const room = await joinGameRoomByCode({
        codeOrRoomId: invite.roomCode || invite.roomId,
        uid: currentUid,
        name: currentName,
        avatar: currentAvatar || '',
        autoReady: true,
      });
      await respondToGameInvite(currentUid, invite.inviteId, 'accepted', invite.fromUid).catch(
        () => {}
      );
      dismissCurrent(invite.inviteId);
      onJoinRoom(room);
    } catch (err) {
      const msg = formatReadableGameError(err);
      await respondToGameInvite(currentUid, invite.inviteId, 'expired', invite.fromUid).catch(
        () => {}
      );
      setError(`${msg} This invitation has been marked as expired.`);
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async (invite: GameInviteRecord) => {
    setBusy(true);
    setError('');
    try {
      await respondToGameInvite(currentUid, invite.inviteId, 'declined', invite.fromUid);
      dismissCurrent(invite.inviteId);
      setInvites((prev) => prev.filter((i) => i.inviteId !== invite.inviteId));
    } catch (err) {
      setError(formatReadableGameError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1350] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div className="w-full max-w-md bg-[#111B21] border border-[#222E35] rounded-3xl shadow-2xl overflow-hidden animate-sheet-up text-[#E9EDEF]">
        <div className="px-5 py-4 bg-[#202C33] border-b border-[#2A3942] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#25D366]/20 border border-[#25D366]/30 text-[#25D366] flex items-center justify-center">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Live Multiplayer Invitation</h3>
              <p className="text-[11px] text-[#8696A0]">
                {invites.length} pending game request{invites.length > 1 ? 's' : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss invitation popup"
            onClick={() => dismissCurrent(activeInvite.inviteId)}
            className="p-1.5 text-[#8696A0] hover:text-[#E9EDEF] rounded-xl hover:bg-[#2A3942] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center gap-4 bg-[#0B141A] rounded-2xl p-4 border border-[#222E35]">
            <Avatar name={activeInvite.fromName} src={activeInvite.fromAvatar} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-[#E9EDEF] truncate">
                  {activeInvite.fromName}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-[#25D366]/15 text-[#25D366] text-[10px] font-bold uppercase tracking-wider shrink-0">
                  Invited You
                </span>
              </div>
              <p className="text-xs text-[#8696A0] mt-0.5 truncate">
                Game: <strong className="text-[#E9EDEF]">{activeInvite.gameName || 'Multiplayer Match'}</strong>
              </p>
              <p className="text-[11px] font-mono text-[#25D366] mt-1">
                Room Code: {activeInvite.roomCode || activeInvite.roomId}
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-400 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDecline(activeInvite)}
              className="py-3 px-4 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#8696A0] hover:text-[#E9EDEF] transition disabled:opacity-50"
            >
              Decline
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAccept(activeInvite)}
              className="py-3 px-4 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#25D366]/20 transition disabled:opacity-50"
            >
              {busy ? (
                <div className="w-4 h-4 border-2 border-[#0B141A]/30 border-t-[#0B141A] rounded-full animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              <span>Accept &amp; Join</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
