import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Users,
  Camera,
  UserPlus,
  Shield,
  ShieldOff,
  UserMinus,
  LogOut,
  Check,
  Search,
  Edit3,
  Ban,
  MessageSquareText,
  Tag,
  ArrowUpDown,
  Loader2,
} from 'lucide-react';
import { Conversation, GroupMemberInfo, PublicUserRecord } from '../types';
import { compressAvatarImage, searchUserByUsernameOrPhone } from '../services/firebaseUserService';
import {
  MAX_NICKNAME_LENGTH,
  NicknameMap,
  resolveDisplayNameWithNickname,
  sanitizeNicknameInput,
} from '../services/nicknameService';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { MarketplaceIdentityBadges } from './marketplace/MarketplaceIdentityBadges';
import { useSafeBackdropDismiss } from '../hooks/useSafeBackdropDismiss';

interface GroupInfoModalProps {
  isOpen: boolean;
  conversation: Conversation | null;
  currentUid: string;
  nicknamesMap?: NicknameMap;
  onSetNickname?: (targetUid: string, nickname: string) => Promise<void>;
  onClose: () => void;
  onUpdateGroupMetadata: (
    groupId: string,
    updates: { name: string; description: string; avatarUrl?: string }
  ) => Promise<void>;
  onAddMember: (groupId: string, user: PublicUserRecord) => Promise<void>;
  onRemoveMember: (groupId: string, targetUid: string) => Promise<void>;
  onToggleAdmin: (groupId: string, targetUid: string, makeAdmin: boolean) => Promise<void>;
  onLeaveGroup: (groupId: string) => Promise<void>;
  blockedUids?: Set<string>;
  isContactUid?: (uid: string) => boolean;
  onMessageMember?: (member: GroupMemberInfo) => void;
  onToggleBlockUser?: (user: { uid: string; fullName: string; username: string }) => Promise<void> | void;
  onDeleteContact?: (uid: string, name: string) => Promise<void> | void;
  peerVerifiedMap?: Record<string, boolean>;
}

export const GroupInfoModal: React.FC<GroupInfoModalProps> = ({
  isOpen,
  conversation,
  currentUid,
  nicknamesMap = {},
  onSetNickname,
  onClose,
  onUpdateGroupMetadata,
  onAddMember,
  onRemoveMember,
  onToggleAdmin,
  onLeaveGroup,
  blockedUids,
  isContactUid,
  onMessageMember,
  onToggleBlockUser,
  onDeleteContact,
  peerVerifiedMap,
}) => {
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [avatarDraft, setAvatarDraft] = useState<string | undefined>(undefined);
  const [savingMeta, setSavingMeta] = useState(false);

  const [showAddMember, setShowAddMember] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [foundUser, setFoundUser] = useState<PublicUserRecord | null>(null);
  const [actionBusyUid, setActionBusyUid] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [contextMember, setContextMember] = useState<GroupMemberInfo | null>(null);
  const {
    onBackdropPointerDown: onMemberSheetPointerDown,
    onBackdropPointerMove: onMemberSheetPointerMove,
    onBackdropPointerCancel: onMemberSheetPointerCancel,
    onBackdropClick: onMemberSheetClick,
    onBackdropContextMenu: onMemberSheetContextMenu,
  } = useSafeBackdropDismiss(Boolean(contextMember), () => setContextMember(null), 320);

  // Participant filtering, sorting & local nickname editing state
  const [memberFilterQuery, setMemberFilterQuery] = useState('');
  const [memberSortBy, setMemberSortBy] = useState<'original' | 'nickname'>('original');
  const [nicknameDraft, setNicknameDraft] = useState('');
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  const [nicknameSaved, setNicknameSaved] = useState(false);

  const memberHoldTimerRef = React.useRef<number | null>(null);
  const memberPointerStartRef = React.useRef<{ x: number; y: number } | null>(null);

  const clearMemberHoldTimer = () => {
    if (memberHoldTimerRef.current) {
      window.clearTimeout(memberHoldTimerRef.current);
      memberHoldTimerRef.current = null;
    }
    memberPointerStartRef.current = null;
  };

  useEffect(() => {
    setEditing(false);
    setShowAddMember(false);
    setSearchQuery('');
    setFoundUser(null);
    setStatusError(null);
    setConfirmLeave(false);
    setContextMember(null);
    setMemberFilterQuery('');
  }, [conversation?.id, isOpen]);

  useEffect(() => {
    if (conversation && !editing) {
      setNameDraft(conversation.name);
      setDescDraft(conversation.description || '');
      setAvatarDraft(conversation.avatar);
    }
  }, [conversation, editing]);

  useEffect(() => {
    if (!contextMember) {
      setNicknameDraft('');
      setNicknameError(null);
      setNicknameSaved(false);
      return;
    }
    setNicknameDraft(nicknamesMap[contextMember.uid] || '');
    setNicknameError(null);
    setNicknameSaved(false);
  }, [contextMember, nicknamesMap]);

  const rawMembers = useMemo(
    () => (conversation?.isGroup ? conversation.members || [] : []),
    [conversation]
  );

  const filteredAndSortedMembers = useMemo(() => {
    const q = memberFilterQuery.trim().toLowerCase();
    const filtered = rawMembers.filter((m) => {
      if (!q) return true;
      const resolved = resolveDisplayNameWithNickname(m.uid, m.fullName, nicknamesMap);
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.username.toLowerCase().includes(q) ||
        (resolved.hasCustomNickname && resolved.nickname.toLowerCase().includes(q))
      );
    });

    return [...filtered].sort((a, b) => {
      if (memberSortBy === 'nickname') {
        const keyA = resolveDisplayNameWithNickname(a.uid, a.fullName, nicknamesMap).displayName;
        const keyB = resolveDisplayNameWithNickname(b.uid, b.fullName, nicknamesMap).displayName;
        const cmp = keyA.localeCompare(keyB, undefined, { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
      }
      const origCmp = a.fullName.localeCompare(b.fullName, undefined, { sensitivity: 'base' });
      if (origCmp !== 0) return origCmp;
      return a.uid.localeCompare(b.uid);
    });
  }, [rawMembers, memberFilterQuery, memberSortBy, nicknamesMap]);

  if (!isOpen || !conversation || !conversation.isGroup) return null;

  const isAdmin = Boolean(conversation.adminIds?.includes(currentUid));
  const members = rawMembers;

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusError(null);
    try {
      const dataUrl = await compressAvatarImage(file);
      setAvatarDraft(dataUrl);
      setSavingMeta(true);
      await onUpdateGroupMetadata(conversation.id, {
        name: nameDraft.trim() || conversation.name,
        description: descDraft.trim(),
        avatarUrl: dataUrl,
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not update group photo.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    setSavingMeta(true);
    setStatusError(null);
    try {
      await onUpdateGroupMetadata(conversation.id, {
        name: nameDraft.trim(),
        description: descDraft.trim(),
        avatarUrl: avatarDraft,
      });
      setEditing(false);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to update group details.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSearchUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setStatusError(null);
    setFoundUser(null);
    try {
      const res = await searchUserByUsernameOrPhone(searchQuery);
      if (!res) {
        setStatusError('No registered user found with that exact @username or phone number.');
      } else if (members.some((m) => m.uid === res.uid)) {
        setStatusError(`${res.fullName} is already in this group.`);
      } else {
        setFoundUser(res);
      }
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to search user.');
    } finally {
      setSearching(false);
    }
  };

  const handleConfirmAdd = async () => {
    if (!foundUser) return;
    setActionBusyUid(foundUser.uid);
    setStatusError(null);
    try {
      await onAddMember(conversation.id, foundUser);
      setFoundUser(null);
      setSearchQuery('');
      setShowAddMember(false);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Could not add member.');
    } finally {
      setActionBusyUid(null);
    }
  };

  const handleSaveMemberNickname = async (e: React.FormEvent, valueOverride?: string) => {
    e.preventDefault();
    if (!contextMember || !onSetNickname || nicknameSaving) return;
    const targetVal = valueOverride !== undefined ? valueOverride : nicknameDraft;
    setNicknameSaving(true);
    setNicknameError(null);
    setNicknameSaved(false);
    try {
      const cleaned = sanitizeNicknameInput(targetVal);
      await onSetNickname(contextMember.uid, cleaned);
      setNicknameDraft(cleaned);
      setNicknameSaved(true);
      window.setTimeout(() => setNicknameSaved(false), 1800);
    } catch (err) {
      setNicknameError(err instanceof Error ? err.message : 'Could not save nickname.');
    } finally {
      setNicknameSaving(false);
    }
  };

  const resolvedContextMember = contextMember
    ? resolveDisplayNameWithNickname(contextMember.uid, contextMember.fullName, nicknamesMap)
    : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden max-h-[90dvh] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#202C33] shrink-0">
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
            Group info
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close group info"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-[#202C33]">
          {/* Group Header & Metadata */}
          <div className="p-6 flex flex-col items-center text-center">
            <div className="relative mb-3">
              <Avatar
                name={conversation.name}
                src={avatarDraft}
                color={conversation.avatarColor}
                isGroup
                size="xl"
              />
              {isAdmin && (
                <label className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center shadow-md cursor-pointer hover:bg-[#1ebe5d] transition-colors">
                  <Camera className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarChange}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {editing ? (
              <form onSubmit={handleSaveMeta} className="w-full space-y-2.5 mt-1 text-left">
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Group name"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
                <textarea
                  rows={2}
                  maxLength={300}
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                  placeholder="Group description (optional)"
                  className="w-full p-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false);
                      setNameDraft(conversation.name);
                      setDescDraft(conversation.description || '');
                    }}
                    className="px-3 py-1.5 rounded-full text-xs font-medium text-slate-600 dark:text-[#8696A0]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingMeta}
                    className="px-4 py-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savingMeta ? 'Saving...' : 'Save'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-center gap-2 justify-center">
                  <h4 className="text-xl font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
                    {conversation.name}
                  </h4>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      aria-label="Edit group info"
                      className="p-1.5 rounded-full text-slate-400 hover:text-[#25D366] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1 tabular-nums">
                  Group · {members.length} participants
                </p>
                {conversation.description ? (
                  <p className="text-xs text-slate-600 dark:text-[#D1D7DB] mt-2 leading-relaxed max-w-xs">
                    {conversation.description}
                  </p>
                ) : (
                  <p className="text-xs text-slate-400 dark:text-[#8696A0] italic mt-1.5">
                    {isAdmin ? 'Tap edit to add a group description' : 'No group description'}
                  </p>
                )}
              </>
            )}

            {statusError && (
              <p className="mt-3 text-xs text-rose-500 font-medium">{statusError}</p>
            )}
          </div>

          {/* Participants List */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-[#8696A0] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>{members.length} participants</span>
              </span>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAddMember((prev) => !prev);
                    setStatusError(null);
                    setFoundUser(null);
                  }}
                  className="px-3 py-1.5 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#25D366]/25"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add member</span>
                </button>
              )}
            </div>

            {showAddMember && isAdmin && (
              <form
                onSubmit={handleSearchUser}
                className="p-3 rounded-2xl bg-slate-50 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="@username or +8801..."
                      className="w-full h-9 pl-8 pr-3 rounded-xl bg-white dark:bg-[#111B21] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searching || !searchQuery.trim()}
                    className="h-9 px-3 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold disabled:opacity-50"
                  >
                    {searching ? '...' : 'Find'}
                  </button>
                </div>

                {foundUser && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        name={foundUser.fullName}
                        src={foundUser.avatarUrl}
                        color={foundUser.avatarColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate flex items-center gap-1">
                          <span className="truncate">{foundUser.fullName}</span>
                          {Boolean(foundUser.verified || peerVerifiedMap?.[foundUser.uid]) && (
                            <VerifiedBadge size="xs" />
                          )}
                          <MarketplaceIdentityBadges
                            uid={foundUser.uid}
                            displayName={foundUser.fullName}
                            avatar={foundUser.avatarUrl}
                            username={foundUser.username}
                            size="xs"
                            compact
                          />
                        </p>
                        <p className="text-[11px] text-[#00A884] dark:text-[#25D366] truncate">
                          {foundUser.username}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusyUid === foundUser.uid}
                      onClick={handleConfirmAdd}
                      className="px-3 py-1.5 rounded-full bg-[#25D366] text-[#0B141A] text-xs font-semibold disabled:opacity-50"
                    >
                      {actionBusyUid === foundUser.uid ? 'Adding...' : 'Add'}
                    </button>
                  </div>
                )}
              </form>
            )}

            {/* Filter & Sort Controls */}
            {members.length > 0 && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memberFilterQuery}
                    onChange={(e) => setMemberFilterQuery(e.target.value)}
                    placeholder="Filter participants by name or nickname..."
                    aria-label="Filter participants by name or nickname"
                    className="w-full h-9 pl-8 pr-8 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                  {memberFilterQuery && (
                    <button
                      type="button"
                      onClick={() => setMemberFilterQuery('')}
                      aria-label="Clear participant filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-[#8696A0] flex items-center gap-1">
                    <ArrowUpDown className="w-3 h-3" />
                    <span>Sort members:</span>
                  </span>
                  <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#202C33] p-0.5">
                    <button
                      type="button"
                      onClick={() => setMemberSortBy('original')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        memberSortBy === 'original'
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                      }`}
                    >
                      Original Name
                    </button>
                    <button
                      type="button"
                      onClick={() => setMemberSortBy('nickname')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                        memberSortBy === 'nickname'
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'text-slate-600 dark:text-[#8696A0] hover:text-slate-900 dark:hover:text-[#E9EDEF]'
                      }`}
                    >
                      Custom Nickname
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {filteredAndSortedMembers.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500 dark:text-[#8696A0]">
                  No participants match "{memberFilterQuery.trim()}".
                </p>
              ) : (
                filteredAndSortedMembers.map((member) => {
                  const isSelf = member.uid === currentUid;
                  const busy = actionBusyUid === member.uid;
                  const resolved = resolveDisplayNameWithNickname(
                    member.uid,
                    member.fullName,
                    nicknamesMap
                  );
                  return (
                    <div
                      key={member.uid}
                      onContextMenu={(e) => {
                        if (isSelf) return;
                        e.preventDefault();
                        clearMemberHoldTimer();
                        setContextMember(member);
                      }}
                      onPointerDown={(e) => {
                        if (isSelf) return;
                        if (e.button !== 0 && e.pointerType === 'mouse') return;
                        clearMemberHoldTimer();
                        memberPointerStartRef.current = { x: e.clientX, y: e.clientY };
                        memberHoldTimerRef.current = window.setTimeout(() => {
                          memberHoldTimerRef.current = null;
                          setContextMember(member);
                        }, 430);
                      }}
                      onPointerMove={(e) => {
                        if (!memberPointerStartRef.current || !memberHoldTimerRef.current) return;
                        if (
                          Math.abs(e.clientX - memberPointerStartRef.current.x) > 10 ||
                          Math.abs(e.clientY - memberPointerStartRef.current.y) > 10
                        ) {
                          clearMemberHoldTimer();
                        }
                      }}
                      onPointerUp={clearMemberHoldTimer}
                      onPointerCancel={clearMemberHoldTimer}
                      className="flex items-center justify-between gap-2.5 py-2 px-2.5 rounded-2xl hover:bg-slate-50 dark:hover:bg-[#202C33]/50 select-none"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar
                          name={resolved.displayName}
                          src={member.avatarUrl}
                          color={member.avatarColor}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF] truncate">
                              {isSelf ? `${member.fullName} (You)` : resolved.displayName}
                            </p>
                            {Boolean(member.verified || peerVerifiedMap?.[member.uid]) && (
                              <VerifiedBadge size="xs" />
                            )}
                            <MarketplaceIdentityBadges
                              uid={member.uid}
                              displayName={resolved.displayName}
                              avatar={member.avatarUrl}
                              username={member.username}
                              size="xs"
                              compact
                              forceShowHidden={isSelf}
                            />
                            {member.isAdmin && (
                              <span className="px-1.5 py-0.5 rounded-md bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-[10px] font-semibold">
                                Admin
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                            {!isSelf && resolved.hasCustomNickname
                              ? `Original: ${member.fullName} · ${member.username}`
                              : member.username}
                          </p>
                        </div>
                      </div>

                      {!isSelf && (
                        <div className="flex items-center gap-1 shrink-0">
                          {onSetNickname && (
                            <button
                              type="button"
                              onClick={() => setContextMember(member)}
                              title="Set Nickname"
                              aria-label={`Set nickname for ${member.fullName}`}
                              className={`p-2 rounded-full transition-colors ${
                                resolved.hasCustomNickname
                                  ? 'text-[#00A884] dark:text-[#25D366] bg-[#25D366]/10 hover:bg-[#25D366]/20'
                                  : 'text-slate-500 dark:text-[#8696A0] hover:bg-slate-200 dark:hover:bg-[#2A3942] hover:text-[#25D366]'
                              }`}
                            >
                              <Tag className="w-4 h-4" />
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setActionBusyUid(member.uid);
                                  setStatusError(null);
                                  try {
                                    await onToggleAdmin(
                                      conversation.id,
                                      member.uid,
                                      !member.isAdmin
                                    );
                                  } catch (err) {
                                    setStatusError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Could not update role.'
                                    );
                                  } finally {
                                    setActionBusyUid(null);
                                  }
                                }}
                                title={member.isAdmin ? 'Dismiss as admin' : 'Make group admin'}
                                aria-label={
                                  member.isAdmin ? 'Dismiss as admin' : 'Make group admin'
                                }
                                className="p-2 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-200 dark:hover:bg-[#2A3942] hover:text-[#25D366] disabled:opacity-40"
                              >
                                {member.isAdmin ? (
                                  <ShieldOff className="w-4 h-4" />
                                ) : (
                                  <Shield className="w-4 h-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setActionBusyUid(member.uid);
                                  setStatusError(null);
                                  try {
                                    await onRemoveMember(conversation.id, member.uid);
                                  } catch (err) {
                                    setStatusError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Could not remove member.'
                                    );
                                  } finally {
                                    setActionBusyUid(null);
                                  }
                                }}
                                title="Remove from group"
                                aria-label="Remove from group"
                                className="p-2 rounded-full text-rose-500 hover:bg-rose-500/10 disabled:opacity-40"
                              >
                                <UserMinus className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Leave Group */}
          <div className="p-5">
            {!confirmLeave ? (
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="w-full py-2.5 px-4 rounded-xl bg-rose-500/10 text-rose-500 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-rose-500/20 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Exit group</span>
              </button>
            ) : (
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2.5">
                <p className="text-xs text-rose-400 font-medium">
                  Leave "{conversation.name}"? You will no longer receive messages from this group.
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-[#8696A0]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setStatusError(null);
                      try {
                        await onLeaveGroup(conversation.id);
                        onClose();
                      } catch (err) {
                        setStatusError(
                          err instanceof Error ? err.message : 'Could not exit group.'
                        );
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-semibold"
                  >
                    Exit group
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hold-Click / Participant Info Action Sheet */}
      {contextMember && resolvedContextMember && (
        <div
          data-no-ripple="true"
          onPointerDown={onMemberSheetPointerDown}
          onPointerMove={onMemberSheetPointerMove}
          onPointerCancel={onMemberSheetPointerCancel}
          onClick={onMemberSheetClick}
          onContextMenu={onMemberSheetContextMenu}
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            data-no-ripple="true"
            data-no-sink="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[85dvh] flex flex-col bg-white dark:bg-[#182229] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden shadow-2xl pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#2A3942] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  name={resolvedContextMember.displayName}
                  src={contextMember.avatarUrl}
                  color={contextMember.avatarColor}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                      {resolvedContextMember.displayName}
                    </p>
                    {Boolean(contextMember.verified || peerVerifiedMap?.[contextMember.uid]) && (
                      <VerifiedBadge size="xs" />
                    )}
                  </div>
                  <p className="text-xs text-[#00A884] dark:text-[#25D366] truncate">
                    {resolvedContextMember.hasCustomNickname
                      ? `${contextMember.fullName} · ${contextMember.username}`
                      : contextMember.username}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setContextMember(null)}
                aria-label="Close member actions"
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-[#E9EDEF]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-1.5 overflow-y-auto custom-scrollbar">
              {onSetNickname && (
                <form
                  onSubmit={(e) => void handleSaveMemberNickname(e)}
                  className="px-5 py-3 border-b border-slate-100 dark:border-[#2A3942] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="group-member-nickname-input"
                      className="text-xs font-semibold text-slate-600 dark:text-[#8696A0] flex items-center gap-1.5"
                    >
                      <Tag className="w-3.5 h-3.5 text-[#00A884] dark:text-[#25D366]" />
                      <span>Set Nickname</span>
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
                      id="group-member-nickname-input"
                      type="text"
                      maxLength={MAX_NICKNAME_LENGTH}
                      value={nicknameDraft}
                      onChange={(e) => {
                        setNicknameDraft(e.target.value);
                        setNicknameError(null);
                      }}
                      placeholder={`Nickname for ${contextMember.fullName}...`}
                      className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                    <button
                      type="submit"
                      disabled={nicknameSaving}
                      className="h-9 px-3 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-semibold shrink-0 disabled:opacity-50 flex items-center gap-1"
                    >
                      {nicknameSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Save'}
                    </button>
                    {resolvedContextMember.hasCustomNickname && (
                      <button
                        type="button"
                        disabled={nicknameSaving}
                        onClick={(e) => void handleSaveMemberNickname(e, '')}
                        className="h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs font-medium text-rose-500 hover:bg-rose-500/10 shrink-0 disabled:opacity-50"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  {nicknameError && (
                    <p className="text-[11px] text-rose-500 font-medium">{nicknameError}</p>
                  )}
                </form>
              )}

              {onMessageMember && (
                <button
                  type="button"
                  onClick={() => {
                    const m = contextMember;
                    setContextMember(null);
                    onClose();
                    onMessageMember(m);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  <MessageSquareText className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  <span>Message {resolvedContextMember.displayName}</span>
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    const m = contextMember;
                    setContextMember(null);
                    setActionBusyUid(m.uid);
                    try {
                      await onToggleAdmin(conversation.id, m.uid, !m.isAdmin);
                    } catch (err) {
                      setStatusError(err instanceof Error ? err.message : 'Could not update role.');
                    } finally {
                      setActionBusyUid(null);
                    }
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-100 dark:hover:bg-[#202C33]"
                >
                  {contextMember.isAdmin ? (
                    <ShieldOff className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Shield className="w-4 h-4 text-[#00A884] dark:text-[#25D366]" />
                  )}
                  <span>{contextMember.isAdmin ? 'Dismiss as admin' : 'Make group admin'}</span>
                </button>
              )}
              {onToggleBlockUser && (
                <button
                  type="button"
                  onClick={() => {
                    const m = contextMember;
                    setContextMember(null);
                    void onToggleBlockUser({
                      uid: m.uid,
                      fullName: m.fullName,
                      username: m.username,
                    });
                  }}
                  className={`w-full flex items-center gap-3.5 px-5 py-3 text-sm ${
                    blockedUids?.has(contextMember.uid)
                      ? 'text-[#00A884] dark:text-[#25D366] hover:bg-[#25D366]/10'
                      : 'text-rose-500 hover:bg-rose-500/10'
                  }`}
                >
                  <Ban className="w-4 h-4" />
                  <span>
                    {blockedUids?.has(contextMember.uid)
                      ? `Unblock ${resolvedContextMember.displayName}`
                      : `Block ${resolvedContextMember.displayName}`}
                  </span>
                </button>
              )}
              {isContactUid?.(contextMember.uid) && onDeleteContact && (
                <button
                  type="button"
                  onClick={() => {
                    const uid = contextMember.uid;
                    const name = contextMember.fullName;
                    setContextMember(null);
                    void onDeleteContact(uid, name);
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 hover:bg-rose-500/10"
                >
                  <UserMinus className="w-4 h-4" />
                  <span>Delete contact</span>
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    const m = contextMember;
                    setContextMember(null);
                    setActionBusyUid(m.uid);
                    try {
                      await onRemoveMember(conversation.id, m.uid);
                    } catch (err) {
                      setStatusError(
                        err instanceof Error ? err.message : 'Could not remove member.'
                      );
                    } finally {
                      setActionBusyUid(null);
                    }
                  }}
                  className="w-full flex items-center gap-3.5 px-5 py-3 text-sm text-rose-500 hover:bg-rose-500/10"
                >
                  <UserMinus className="w-4 h-4" />
                  <span>Remove from group</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
