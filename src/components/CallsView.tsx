import React, { useRef, useState } from 'react';
import {
  Phone,
  Video,
  Link2,
  ArrowDownLeft,
  ArrowUpRight,
  Search,
  X,
  Check,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { CallRecord, Conversation, FeatureFlagsConfig } from '../types';
import { canUseFeature } from '../services/featureService';
import { NicknameMap, resolveDisplayNameWithNickname } from '../services/nicknameService';
import { Avatar } from './Avatar';
import { OverflowMenu } from './OverflowMenu';
import { AdminConfirmDialog } from './AdminConfirmDialog';
import { usePreservedScroll } from '../hooks/useScrollRestoration';

interface CallsViewProps {
  calls: CallRecord[];
  conversations?: Conversation[];
  nicknamesMap?: NicknameMap;
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  onStartCall: (contactName: string, callType: 'audio' | 'video', avatar?: string, color?: string) => void;
  onClearCalls: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
  onOpenNewGroup: () => void;
  onOpenStarred: () => void;
  onOpenAdmin: () => void;
  onOpenQrConnect?: () => void;
  onLogout?: () => void;
}

export const CallsView: React.FC<CallsViewProps> = ({
  calls,
  conversations = [],
  nicknamesMap = {},
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
  onStartCall,
  onClearCalls,
  onOpenSettings,
  onOpenProfile,
  onOpenNewGroup,
  onOpenStarred,
  onOpenAdmin,
  onOpenQrConnect,
  onLogout,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [linkCopied, setLinkCopied] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const callsScrollRef = useRef<HTMLDivElement>(null);
  usePreservedScroll(callsScrollRef, 'calls:main');

  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const voiceGate = canUseFeature(featureFlags, 'calls', 'voiceCalls', fCtx);
  const videoGate = canUseFeature(featureFlags, 'calls', 'videoCalls', fCtx);
  const groupCallGate = canUseFeature(featureFlags, 'calls', 'groupCalls', fCtx);

  const resolveCallDisplayName = (call: CallRecord): string => {
    if (call.isGroupCall) return call.contactName;
    const match = conversations.find((c) => !c.isGroup && c.peerUid && c.name === call.contactName);
    return resolveDisplayNameWithNickname(match?.peerUid, call.contactName, nicknamesMap).displayName;
  };

  const filteredCalls = calls.filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const displayName = resolveCallDisplayName(c).toLowerCase();
    return c.contactName.toLowerCase().includes(q) || displayName.includes(q);
  });

  const handleCopyCallLink = () => {
    const roomId = `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    const callUrl = origin ? `${origin}/?call=${roomId}` : `?call=${roomId}`;
    navigator.clipboard?.writeText(callUrl).catch(() => {});
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 2200);
  };

  return (
    <div className="relative flex flex-col h-full w-full max-w-full overflow-x-hidden bg-white dark:bg-[#111B21]">
      {/* Header */}
      <header className="relative z-20 safe-header flex items-center justify-between gap-2 px-3.5 sm:px-4 bg-white dark:bg-[#111B21] border-b border-slate-100 dark:border-[#202C33] shrink-0">
        {searchOpen ? (
          <div className="flex items-center gap-2 w-full">
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search call history..."
              className="flex-1 min-w-0 h-10 px-4 rounded-full bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
              aria-label="Close search"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-600 dark:text-[#8696A0]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <>
            <h1 className="text-[20px] font-display font-bold text-slate-900 dark:text-[#E9EDEF] truncate">
              Calls
            </h1>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search calls"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <Search className="w-5 h-5" />
              </button>
              <OverflowMenu
                onOpenSettings={onOpenSettings}
                onOpenProfile={onOpenProfile}
                onOpenNewGroup={onOpenNewGroup}
                onOpenStarred={onOpenStarred}
                onOpenAdmin={onOpenAdmin}
                showAdmin={isAdminUser}
                onOpenQrConnect={onOpenQrConnect}
                onLogout={onLogout}
              />
            </div>
          </>
        )}
      </header>

      {/* Content */}
      <div ref={callsScrollRef} className="flex-1 min-h-0 overflow-y-auto scroll-gpu-list custom-scrollbar pb-[max(6rem,calc(5rem+env(safe-area-inset-bottom,0px)))]">
        {(!voiceGate.allowed || !videoGate.allowed) && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center gap-2 text-xs text-amber-400">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {!voiceGate.allowed && !videoGate.allowed
                ? voiceGate.reason || 'Voice and video calling is temporarily restricted by administrator.'
                : !voiceGate.allowed
                  ? voiceGate.reason || 'Voice calls are temporarily restricted.'
                  : videoGate.reason || 'Video calls are temporarily restricted.'}
            </span>
          </div>
        )}

        {/* Create Call Link */}
        <button
          type="button"
          onClick={handleCopyCallLink}
          className="w-full flex items-center gap-3.5 px-4 py-3.5 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 transition-colors text-left"
        >
          <div className="w-12 h-12 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shrink-0">
            {linkCopied ? <Check className="w-5 h-5 stroke-[2.5]" /> : <Link2 className="w-5 h-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[15.5px] font-semibold text-slate-900 dark:text-[#E9EDEF]">
              {linkCopied ? 'Call link copied!' : 'Create call link'}
            </p>
            <p className="text-[13px] text-slate-500 dark:text-[#8696A0] truncate mt-0.5">
              Share a link for your NEXUS CHAT PRO audio or video call
            </p>
          </div>
        </button>

        {/* Recent Header */}
        <div className="px-4 pt-3 pb-1.5 flex items-center justify-between">
          <h2 className="text-[13.5px] font-semibold text-slate-500 dark:text-[#8696A0]">
            Recent
          </h2>
          {calls.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="text-xs font-medium text-slate-500 dark:text-[#8696A0] hover:text-rose-500 flex items-center gap-1 px-2 py-1 rounded-lg"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear log</span>
            </button>
          )}
        </div>

        {/* Call History List */}
        {filteredCalls.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-slate-100 dark:bg-[#202C33] flex items-center justify-center text-slate-400 dark:text-[#8696A0]">
              <Phone className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
              No recent calls
            </p>
            <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
              Start an audio or video call from any chat or contact.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#202C33]/40">
            {filteredCalls.map((call) => {
              const isMissed = call.direction === 'missed';
              const shownName = resolveCallDisplayName(call);
              return (
                <div
                  key={call.id}
                  data-no-ripple="true"
                  className="cwf-chat-row-cv nx-no-press nx-row-fast flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#202C33]/50"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Avatar
                      name={shownName}
                      src={call.avatar}
                      color={call.avatarColor}
                      isGroup={call.isGroupCall}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-[15.5px] font-semibold truncate ${
                          isMissed
                            ? 'text-rose-500'
                            : 'text-slate-900 dark:text-[#E9EDEF]'
                        }`}
                      >
                        {shownName}
                      </p>
                      <div className="flex items-center gap-1.5 text-[13px] text-slate-500 dark:text-[#8696A0] mt-0.5 tabular-nums">
                        {call.direction === 'outgoing' ? (
                          <ArrowUpRight className="w-3.5 h-3.5 text-[#25D366] shrink-0" />
                        ) : (
                          <ArrowDownLeft
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isMissed ? 'text-rose-500' : 'text-[#25D366]'
                            }`}
                          />
                        )}
                        <span className="truncate">
                          {call.timestamp}
                          {call.duration ? ` · ${call.duration}` : ' · Missed'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {((call.isGroupCall ? groupCallGate : voiceGate).visible) && (
                      <button
                        type="button"
                        disabled={!(call.isGroupCall ? groupCallGate : voiceGate).allowed}
                        onClick={() =>
                          onStartCall(
                            call.contactName,
                            'audio',
                            call.avatar,
                            call.avatarColor
                          )
                        }
                        title={
                          (call.isGroupCall ? groupCallGate : voiceGate).allowed
                            ? `Audio call ${call.contactName}`
                            : (call.isGroupCall ? groupCallGate : voiceGate).reason || 'Restricted'
                        }
                        aria-label={`Audio call ${call.contactName}`}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#00A884] dark:text-[#25D366] hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors disabled:opacity-35"
                      >
                        <Phone className="w-5 h-5" />
                      </button>
                    )}
                    {((call.isGroupCall ? groupCallGate : videoGate).visible) && (
                      <button
                        type="button"
                        disabled={!(call.isGroupCall ? groupCallGate : videoGate).allowed}
                        onClick={() =>
                          onStartCall(
                            call.contactName,
                            'video',
                            call.avatar,
                            call.avatarColor
                          )
                        }
                        title={
                          (call.isGroupCall ? groupCallGate : videoGate).allowed
                            ? `Video call ${call.contactName}`
                            : (call.isGroupCall ? groupCallGate : videoGate).reason || 'Restricted'
                        }
                        aria-label={`Video call ${call.contactName}`}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#00A884] dark:text-[#25D366] hover:bg-slate-100 dark:hover:bg-[#202C33] transition-colors disabled:opacity-35"
                      >
                        <Video className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AdminConfirmDialog
        open={confirmClearOpen}
        title="Clear call history?"
        description="This permanently removes your recorded voice and video call logs from this account."
        confirmLabel="Clear Call Log"
        tone="danger"
        onConfirm={() => {
          setConfirmClearOpen(false);
          onClearCalls();
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
};
