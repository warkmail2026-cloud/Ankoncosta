import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  MessageSquareText,
  Phone,
  Video,
  Calendar,
  Fingerprint,
  Info,
  AtSign,
  Ban,
  ShieldCheck,
  UserPlus,
  UserCheck,
  Flag,
  Pin,
  Volume2,
  VolumeX,
  Trash2,
  Tag,
  Check,
  Loader2,
  Heart,
} from 'lucide-react';
import {
  CustomBadgeDefinition,
  FeatureFlagsConfig,
  PlanTierConfig,
  PublicUserRecord,
  SubscriptionPlanId,
} from '../types';
import {
  isPublicPlanBadgeActive,
  PublicPlanBadgeEntry,
  subscribePublicPlanBadgeForUser,
} from '../services/planPaymentService';
import { SubscriptionPlanTag } from './SubscriptionPlanTag';
import { canUseFeature } from '../services/featureService';
import {
  MAX_NICKNAME_LENGTH,
  resolveDisplayNameWithNickname,
  sanitizeNicknameInput,
} from '../services/nicknameService';
import { SlidingProfileAvatar } from './SlidingProfileAvatar';
import { VerifiedBadge, VipBadge } from './VerifiedBadge';
import { MarketplaceIdentityBadges } from './marketplace/MarketplaceIdentityBadges';
import {
  OfficialAdminAvatarRing,
  OfficialAdminBadges,
  OfficialAdminOnlineDot,
  OfficialAdminProfileBackdrop,
  OfficialAdminSubtitle,
} from './OfficialAdminBadges';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import {
  WinterFreezeAvatarFrame,
  WinterFreezeProfileBackdrop,
  WinterFreezeScreenOverlay,
} from './SeasonalAnimationSystem';

interface UserProfileModalProps {
  user: PublicUserRecord | null;
  isBlocked?: boolean;
  isSavedContact?: boolean;
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  onClose: () => void;
  onMessageUser: (user: PublicUserRecord) => void;
  onCallUser: (user: PublicUserRecord, type: 'audio' | 'video') => void;
  onToggleBlock?: (user: PublicUserRecord) => Promise<void> | void;
  onToggleContact?: (user: PublicUserRecord) => Promise<void> | void;
  onReportUser?: (user: PublicUserRecord) => void;
  hasActiveChat?: boolean;
  isChatPinned?: boolean;
  isChatMuted?: boolean;
  onTogglePinChat?: () => void;
  onToggleMuteChat?: () => void;
  onDeleteChat?: () => Promise<void> | void;
  isAdminProfileHidden?: boolean;
  isAdminChatHidden?: boolean;
  isOfficialAdmin?: boolean;
  officialAdminTitle?: string;
  onOpenSupportChat?: () => void;
  isSelf?: boolean;
  customNickname?: string;
  onSetNickname?: (targetUid: string, nickname: string) => Promise<void>;
  customBadges?: CustomBadgeDefinition[];
  assignedBadgeIds?: string[];
  onOpenFriendshipHub?: (user: PublicUserRecord) => void;
  isPeerVip?: boolean;
  peerPlanBadge?: PublicPlanBadgeEntry | null;
  planConfigs?: Record<SubscriptionPlanId, PlanTierConfig>;
  streakCount?: number;
  streakEnabled?: boolean;
  streakAtRisk?: boolean;
  onOpenStreakDetails?: () => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  user,
  isBlocked = false,
  isSavedContact = false,
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
  onClose,
  onMessageUser,
  onCallUser,
  onToggleBlock,
  onToggleContact,
  onReportUser,
  hasActiveChat = false,
  isChatPinned = false,
  isChatMuted = false,
  onTogglePinChat,
  onToggleMuteChat,
  onDeleteChat,
  isAdminProfileHidden = false,
  isAdminChatHidden = false,
  isOfficialAdmin = false,
  officialAdminTitle = 'OFFICIAL NEXUS ADMIN',
  onOpenSupportChat,
  isSelf = false,
  customNickname = '',
  onSetNickname,
  customBadges = [],
  assignedBadgeIds = [],
  onOpenFriendshipHub,
  isPeerVip = false,
  peerPlanBadge = null,
  planConfigs,
  streakCount = 0,
  streakEnabled = false,
  streakAtRisk = false,
  onOpenStreakDetails,
}) => {
  const [blockBusy, setBlockBusy] = useState(false);
  const [contactBusy, setContactBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState(customNickname || '');
  const [nicknameBusy, setNicknameBusy] = useState(false);
  const [nicknameSaved, setNicknameSaved] = useState(false);
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  const [livePeerBadge, setLivePeerBadge] = useState<PublicPlanBadgeEntry | null>(peerPlanBadge);
  const [subNowMs, setSubNowMs] = useState(() => Date.now());
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  useScrollRestoration([user?.uid], bodyScrollRef);

  useEffect(() => {
    setNicknameDraft(customNickname || '');
    setNicknameError(null);
    setNicknameSaved(false);
  }, [user?.uid, customNickname]);

  useEffect(() => {
    setLivePeerBadge(peerPlanBadge);
  }, [peerPlanBadge, user?.uid]);

  useEffect(() => {
    if (!user?.uid || isAdminProfileHidden || isBlocked) return;
    return subscribePublicPlanBadgeForUser(user.uid, (entry) => {
      setLivePeerBadge(entry);
    });
  }, [user?.uid, isAdminProfileHidden, isBlocked]);

  const effectiveBadgeRaw = livePeerBadge ?? peerPlanBadge;
  useEffect(() => {
    setSubNowMs(Date.now());
    const exp = Number(effectiveBadgeRaw?.expiresAtMs || 0);
    if (!exp || exp <= 0) return;
    const remaining = exp - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(
      () => setSubNowMs(Date.now()),
      Math.min(2_147_000_000, remaining + 40)
    );
    return () => window.clearTimeout(timer);
  }, [effectiveBadgeRaw?.expiresAtMs, effectiveBadgeRaw?.planId]);

  if (!user) return null;

  const activePeerBadge =
    !isAdminProfileHidden && !isBlocked && isPublicPlanBadgeActive(effectiveBadgeRaw, subNowMs)
      ? effectiveBadgeRaw
      : null;
  const activePeerPlanName = activePeerBadge
    ? activePeerBadge.planName || planConfigs?.[activePeerBadge.planId]?.name
    : undefined;
  const effectiveIsPeerVip = Boolean(
    activePeerBadge?.vipBadge || (isPeerVip && !effectiveBadgeRaw?.expiresAtMs)
  );
  const effectivePeerVerified = Boolean(user.verified || activePeerBadge?.blueVerified);

  const resolvedUser =
    !isSelf && !isAdminProfileHidden
      ? resolveDisplayNameWithNickname(
          user.uid,
          user.fullName,
          customNickname ? { [user.uid]: customNickname } : undefined
        )
      : {
          displayName: isAdminProfileHidden ? 'Administrator' : user.fullName,
          originalName: user.fullName,
          nickname: '',
          hasCustomNickname: false,
        };

  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const voiceGate = canUseFeature(featureFlags, 'calls', 'voiceCalls', fCtx);
  const videoGate = canUseFeature(featureFlags, 'calls', 'videoCalls', fCtx);
  const contactGate = canUseFeature(featureFlags, 'social', 'contacts', fCtx);
  const onlineGate = canUseFeature(featureFlags, 'chat', 'onlineStatus', fCtx);
  const lastSeenGate = canUseFeature(featureFlags, 'chat', 'lastSeen', fCtx);
  const privateGate = canUseFeature(featureFlags, 'chat', 'privateMessaging', fCtx);

  const handleToggleBlock = async () => {
    if (!onToggleBlock || blockBusy) return;
    setBlockBusy(true);
    setActionError(null);
    try {
      await onToggleBlock(user);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update block setting.');
    } finally {
      setBlockBusy(false);
    }
  };

  const handleToggleContact = async () => {
    if (!onToggleContact || contactBusy) return;
    setContactBusy(true);
    setActionError(null);
    try {
      await onToggleContact(user);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update contacts.');
    } finally {
      setContactBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="relative w-full max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden shadow-2xl animate-sheet-up">
        <WinterFreezeScreenOverlay />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#202C33] shrink-0">
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
            Contact info
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div ref={bodyScrollRef} className="flex-1 overflow-y-auto custom-scrollbar pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]">

        <div
          className={`relative overflow-hidden p-6 flex flex-col items-center text-center border-b border-slate-100 dark:border-[#202C33] ${
            isOfficialAdmin && !isAdminProfileHidden
              ? 'official-admin-spotlight-card'
              : ''
          }`}
        >
          {isOfficialAdmin && !isAdminProfileHidden && <OfficialAdminProfileBackdrop />}
          <WinterFreezeProfileBackdrop variant="header" />
          <div className="relative z-10 animate-avatar-zoom mb-3">
            <WinterFreezeAvatarFrame>
            {isOfficialAdmin && !isAdminProfileHidden ? (
              <OfficialAdminAvatarRing size="xl">
                <SlidingProfileAvatar
                  uid={user.uid}
                  name={user.fullName}
                  src={user.avatarUrl}
                  color={user.avatarColor}
                  isOnline={onlineGate.allowed && user.online}
                  size="xl"
                  enabled={!isSelf && !isAdminProfileHidden}
                />
              </OfficialAdminAvatarRing>
            ) : !isAdminProfileHidden && effectivePeerVerified ? (
              <div className={effectiveIsPeerVip ? 'nx-vip-verified-frame' : 'nx-blue-verified-frame'}>
                <SlidingProfileAvatar
                  uid={user.uid}
                  name={user.fullName}
                  src={user.avatarUrl}
                  color={user.avatarColor}
                  isOnline={onlineGate.allowed && user.online}
                  size="xl"
                  enabled={!isSelf && !isAdminProfileHidden}
                />
              </div>
            ) : (
              <SlidingProfileAvatar
                uid={user.uid}
                name={isAdminProfileHidden ? 'Administrator' : user.fullName}
                src={isAdminProfileHidden ? '' : user.avatarUrl}
                color={user.avatarColor}
                isOnline={!isAdminProfileHidden && onlineGate.allowed && user.online}
                size="xl"
                enabled={!isSelf && !isAdminProfileHidden}
              />
            )}
            </WinterFreezeAvatarFrame>
          </div>
          <div className="relative z-10 flex items-center justify-center gap-1.5 flex-wrap">
            <h4
              className={`text-xl font-display font-bold ${
                isOfficialAdmin && !isAdminProfileHidden
                  ? 'text-[#6EE7B7]'
                  : 'text-slate-900 dark:text-[#E9EDEF]'
              }`}
            >
              {isAdminProfileHidden ? 'Administrator' : resolvedUser.displayName}
            </h4>
            {!isAdminProfileHidden &&
              (isOfficialAdmin ? (
                <OfficialAdminBadges size="md" showPill />
              ) : (
                <>
                  {effectivePeerVerified && <VerifiedBadge size="md" />}
                  {effectiveIsPeerVip && <VipBadge size="md" />}
                </>
              ))}
            {!isAdminProfileHidden && (
              <MarketplaceIdentityBadges
                uid={user.uid}
                displayName={resolvedUser.displayName}
                avatar={user.avatarUrl}
                username={user.username}
                size="sm"
                forceShowHidden={isSelf}
              />
            )}
          </div>
          {!isAdminProfileHidden && resolvedUser.hasCustomNickname && (
            <p className="relative z-10 text-xs text-slate-500 dark:text-[#8696A0] mt-0.5">
              Original: {user.fullName}
            </p>
          )}
          <p className="relative z-10 text-sm font-medium text-[#00A884] dark:text-[#34D399] mt-0.5">
            {isAdminProfileHidden ? 'Protected Super Admin Account' : user.username}
          </p>
          {!isAdminProfileHidden && activePeerBadge && (
            <div className="relative z-10 mt-1 flex justify-center">
              <SubscriptionPlanTag
                align="center"
                planId={activePeerBadge.planId}
                planName={activePeerPlanName}
                expiresAtMs={activePeerBadge.expiresAtMs}
              />
            </div>
          )}
          {!isAdminProfileHidden && streakEnabled && (
            <div className="relative z-10 mt-2 flex justify-center">
              <button
                type="button"
                onClick={() => onOpenStreakDetails?.()}
                disabled={!onOpenStreakDetails}
                aria-label={`Chat streak: ${streakCount} days`}
                title={
                  streakAtRisk
                    ? `Streak at risk (${streakCount}d) — tap for details`
                    : `Chat streak: ${streakCount} days`
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#202C33] border ${
                  streakAtRisk
                    ? 'border-amber-400/55 hover:border-amber-400'
                    : 'border-[#25D366]/35 hover:border-[#25D366]/65'
                } text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] tabular-nums transition-colors disabled:cursor-default`}
              >
                <span aria-hidden="true">🔥</span>
                <span className="text-[#00A884] dark:text-[#25D366]">{streakCount}</span>
              </button>
            </div>
          )}
          {isOfficialAdmin && !isAdminProfileHidden && (
            <div className="relative z-10 mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#051B14]/85 border border-[#25D366]/45">
              <OfficialAdminOnlineDot online={onlineGate.allowed && user.online} />
              <OfficialAdminSubtitle title={officialAdminTitle} />
            </div>
          )}
          {!isAdminProfileHidden && assignedBadgeIds.length > 0 && customBadges.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
              {assignedBadgeIds
                .map((bid) => customBadges.find((b) => b.id === bid))
                .filter((b): b is CustomBadgeDefinition => Boolean(b))
                .map((badge) => (
                  <span
                    key={badge.id}
                    title={badge.description || badge.label}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold border"
                    style={{
                      backgroundColor: `${badge.color || '#25D366'}18`,
                      borderColor: `${badge.color || '#25D366'}45`,
                      color: badge.color || '#25D366',
                    }}
                  >
                    <span>{badge.emoji}</span>
                    <span>{badge.label}</span>
                  </span>
                ))}
            </div>
          )}
          {!isAdminProfileHidden && (onlineGate.allowed || lastSeenGate.allowed) && (
            <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
              {user.online
                ? onlineGate.allowed
                  ? 'online'
                  : ''
                : lastSeenGate.allowed
                  ? user.lastSeenText
                  : ''}
            </p>
          )}

          {isAdminChatHidden ? (
            <div className="w-full mt-5 space-y-2">
              <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
                Direct messaging with this Administrator is restricted. Use NEXUS AI SUPPORT for assistance.
              </div>
              {onOpenSupportChat && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenSupportChat();
                    onClose();
                  }}
                  className="w-full py-2.5 px-4 rounded-2xl bg-[#00A884] hover:bg-[#008F72] text-white text-xs font-semibold"
                >
                  Open NEXUS AI SUPPORT
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3 w-full mt-5">
              <button
                type="button"
                disabled={!privateGate.allowed}
                onClick={() => {
                  onMessageUser(user);
                  onClose();
                }}
                className="card-hover-lift py-2.5 px-3 rounded-2xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-[#00A884] dark:text-[#25D366] text-xs font-semibold flex flex-col items-center gap-1 transition-all active:scale-95 disabled:opacity-40"
              >
                <MessageSquareText className="w-4 h-4" />
                <span>Message</span>
              </button>
              <button
                type="button"
                disabled={!voiceGate.allowed}
                onClick={() => {
                  onCallUser(user, 'audio');
                  onClose();
                }}
                className="card-hover-lift py-2.5 px-3 rounded-2xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-slate-800 dark:text-[#E9EDEF] text-xs font-semibold flex flex-col items-center gap-1 transition-all active:scale-95 disabled:opacity-40"
              >
                <Phone className="w-4 h-4 text-[#25D366]" />
                <span>Audio</span>
              </button>
              <button
                type="button"
                disabled={!videoGate.allowed}
                onClick={() => {
                  onCallUser(user, 'video');
                  onClose();
                }}
                className="card-hover-lift py-2.5 px-3 rounded-2xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-slate-800 dark:text-[#E9EDEF] text-xs font-semibold flex flex-col items-center gap-1 transition-all active:scale-95 disabled:opacity-40"
              >
                <Video className="w-4 h-4 text-[#25D366]" />
                <span>Video</span>
              </button>
            </div>
          )}
          {!isSelf && !isAdminProfileHidden && !isAdminChatHidden && onOpenFriendshipHub && (
            <button
              type="button"
              onClick={() => {
                onOpenFriendshipHub(user);
                onClose();
              }}
              className="mt-3 w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-rose-500/15 via-emerald-500/15 to-sky-500/15 hover:from-rose-500/25 hover:to-sky-500/25 border border-emerald-500/30 text-slate-900 dark:text-[#E9EDEF] text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              <Heart className="w-4 h-4 text-rose-400" />
              <span>Open Friendship Spaces (Time Capsule, Journey, Garden...)</span>
            </button>
          )}
        </div>

        <div className="p-5 space-y-3.5 text-sm">
          {!isSelf && !isAdminProfileHidden && onSetNickname && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (nicknameBusy) return;
                setNicknameBusy(true);
                setNicknameError(null);
                setNicknameSaved(false);
                try {
                  const cleaned = sanitizeNicknameInput(nicknameDraft);
                  await onSetNickname(user.uid, cleaned);
                  setNicknameDraft(cleaned);
                  setNicknameSaved(true);
                  window.setTimeout(() => setNicknameSaved(false), 1800);
                } catch (err) {
                  setNicknameError(err instanceof Error ? err.message : 'Failed to save nickname.');
                } finally {
                  setNicknameBusy(false);
                }
              }}
              className="p-3 rounded-2xl bg-slate-50 dark:bg-[#202C33]/70 border border-slate-200 dark:border-[#2A3942] space-y-2"
            >
              <div className="flex items-center justify-between">
                <label
                  htmlFor="user-profile-nickname-input"
                  className="text-xs font-semibold text-slate-600 dark:text-[#8696A0] flex items-center gap-1.5"
                >
                  <Tag className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                  <span>Set Nickname (Local only)</span>
                </label>
                {nicknameSaved && (
                  <span className="text-[11px] font-semibold text-[#00A884] dark:text-[#25D366] flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    Saved
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="user-profile-nickname-input"
                  type="text"
                  maxLength={MAX_NICKNAME_LENGTH}
                  value={nicknameDraft}
                  onChange={(e) => {
                    setNicknameDraft(e.target.value);
                    setNicknameError(null);
                  }}
                  placeholder={`Set nickname for ${user.fullName}...`}
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
                <button
                  type="submit"
                  disabled={nicknameBusy}
                  className="h-9 px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-semibold shrink-0 disabled:opacity-50 flex items-center gap-1"
                >
                  {nicknameBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Save'}
                </button>
                {resolvedUser.hasCustomNickname && (
                  <button
                    type="button"
                    disabled={nicknameBusy}
                    onClick={async () => {
                      if (nicknameBusy) return;
                      setNicknameBusy(true);
                      setNicknameError(null);
                      try {
                        await onSetNickname(user.uid, '');
                        setNicknameDraft('');
                        setNicknameSaved(true);
                        window.setTimeout(() => setNicknameSaved(false), 1800);
                      } catch (err) {
                        setNicknameError(
                          err instanceof Error ? err.message : 'Failed to clear nickname.'
                        );
                      } finally {
                        setNicknameBusy(false);
                      }
                    }}
                    className="h-9 px-2.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs font-medium text-rose-500 hover:bg-rose-500/10 shrink-0 disabled:opacity-50"
                  >
                    Clear
                  </button>
                )}
              </div>
              {nicknameError && (
                <p className="text-[11px] text-rose-500 font-medium">{nicknameError}</p>
              )}
            </form>
          )}

          <div className="flex items-start gap-3">
            <Info className="w-4 h-4 text-[#8696A0] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">About</p>
              <p className="text-slate-900 dark:text-[#E9EDEF] mt-0.5">
                {isAdminProfileHidden
                  ? 'Profile details hidden by Administrator.'
                  : user.about || 'About info not visible'}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <AtSign className="w-4 h-4 text-[#8696A0] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">Username</p>
              <p className="text-slate-900 dark:text-[#E9EDEF] mt-0.5">{user.username}</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Calendar className="w-4 h-4 text-[#8696A0] shrink-0 mt-0.5" />
            <div>
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">Member since</p>
              <p className="text-slate-900 dark:text-[#E9EDEF] mt-0.5 tabular-nums">
                {user.createdAtText}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Fingerprint className="w-4 h-4 text-[#8696A0] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-[#8696A0]">Unique User ID</p>
              <p className="text-xs font-mono text-slate-600 dark:text-[#8696A0] truncate mt-0.5">
                {user.uid}
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-[#202C33] space-y-2">
            {onToggleContact && contactGate.visible && (
              <button
                type="button"
                disabled={contactBusy || !contactGate.allowed}
                onClick={handleToggleContact}
                className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                  isSavedContact
                    ? 'bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] hover:bg-[#25D366]/25'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-200 dark:hover:bg-[#2A3942]'
                }`}
              >
                {isSavedContact ? (
                  <>
                    <UserCheck className="w-4 h-4" />
                    <span>{contactBusy ? 'Updating...' : 'Saved in Contacts (Tap to remove)'}</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4 text-[#25D366]" />
                    <span>{contactBusy ? 'Saving...' : 'Add to Contacts'}</span>
                  </>
                )}
              </button>
            )}

            {hasActiveChat && (onTogglePinChat || onToggleMuteChat || onDeleteChat) && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                {onTogglePinChat && (
                  <button
                    type="button"
                    onClick={() => onTogglePinChat()}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] flex items-center justify-center gap-1.5"
                  >
                    <Pin className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                    <span>{isChatPinned ? 'Unpin chat' : 'Pin chat'}</span>
                  </button>
                )}
                {onToggleMuteChat && (
                  <button
                    type="button"
                    onClick={() => onToggleMuteChat()}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-[#202C33] hover:bg-slate-200 dark:hover:bg-[#2A3942] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] flex items-center justify-center gap-1.5"
                  >
                    {isChatMuted ? (
                      <Volume2 className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-[#8696A0]" />
                    )}
                    <span>{isChatMuted ? 'Unmute' : 'Mute'}</span>
                  </button>
                )}
              </div>
            )}

            {hasActiveChat && onDeleteChat && (
              <button
                type="button"
                onClick={async () => {
                  await onDeleteChat();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete chat</span>
              </button>
            )}

            {onToggleBlock && (
              <button
                type="button"
                disabled={blockBusy}
                onClick={handleToggleBlock}
                className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                  isBlocked
                    ? 'bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] hover:bg-[#25D366]/25'
                    : 'bg-rose-500/10 text-rose-500 hover:bg-rose-500/20'
                }`}
              >
                {isBlocked ? (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>{blockBusy ? 'Updating...' : `Unblock ${resolvedUser.displayName}`}</span>
                  </>
                ) : (
                  <>
                    <Ban className="w-4 h-4" />
                    <span>{blockBusy ? 'Blocking...' : `Block ${resolvedUser.displayName}`}</span>
                  </>
                )}
              </button>
            )}

            {onReportUser && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReportUser(user);
                }}
                className="w-full py-2 px-4 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>Report {resolvedUser.displayName}</span>
              </button>
            )}

            {actionError && (
              <p className="text-xs text-rose-500 mt-2 text-center">{actionError}</p>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};
