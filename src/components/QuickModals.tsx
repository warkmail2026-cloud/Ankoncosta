import React, { useEffect, useState } from 'react';
import {
  X,
  Users,
  MessageSquarePlus,
  Star,
  Search,
  UserCheck,
  Camera,
  UserPlus,
  Check,
  Flag,
  CheckCircle2,
} from 'lucide-react';
import { ContactRecord, ContentReport, Conversation, FeatureFlagsConfig, PublicUserRecord } from '../types';
import { compressAvatarImage, searchUserByUsernameOrPhone } from '../services/firebaseUserService';
import { canUseFeature } from '../services/featureService';
import { NicknameMap, resolveDisplayNameWithNickname } from '../services/nicknameService';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface NewChatModalProps {
  isOpen: boolean;
  mode: 'chat' | 'group';
  currentUid: string;
  conversations: Conversation[];
  contacts?: ContactRecord[];
  nicknamesMap?: NicknameMap;
  featureFlags?: FeatureFlagsConfig;
  isAdminUser?: boolean;
  isVerifiedUser?: boolean;
  isContactUid?: (uid: string) => boolean;
  onToggleContact?: (user: PublicUserRecord) => Promise<void> | void;
  onClose: () => void;
  onCreateGroup: (params: {
    name: string;
    description: string;
    avatarUrl?: string;
    members: PublicUserRecord[];
  }) => Promise<void>;
  onSelectExisting: (id: string) => void;
  onViewUserProfile: (user: PublicUserRecord) => void;
  onStartChatWithUser: (user: PublicUserRecord) => Promise<void> | void;
  peerVerifiedMap?: Record<string, boolean>;
}

export const NewChatModal: React.FC<NewChatModalProps> = ({
  isOpen,
  mode,
  currentUid,
  conversations,
  contacts = [],
  nicknamesMap = {},
  featureFlags,
  isAdminUser = false,
  isVerifiedUser = false,
  isContactUid,
  onToggleContact,
  onClose,
  onCreateGroup,
  onSelectExisting,
  onViewUserProfile,
  onStartChatWithUser,
  peerVerifiedMap,
}) => {
  const fCtx = { isAdmin: isAdminUser, isVerified: isVerifiedUser };
  const userSearchGate = canUseFeature(featureFlags, 'social', 'userSearch', fCtx);
  const contactsGate = canUseFeature(featureFlags, 'social', 'contacts', fCtx);
  const profileGate = canUseFeature(featureFlags, 'social', 'userProfiles', fCtx);
  const groupGate = canUseFeature(featureFlags, 'chat', 'groupMessaging', fCtx);
  const privateGate = canUseFeature(featureFlags, 'chat', 'privateMessaging', fCtx);

  const [isGroup, setIsGroup] = useState(mode === 'group');
  const [lookupQuery, setLookupQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [foundUser, setFoundUser] = useState<PublicUserRecord | null>(null);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);
  const [startingChat, setStartingChat] = useState(false);
  const [togglingContact, setTogglingContact] = useState(false);

  // Group creation state
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupAvatar, setGroupAvatar] = useState<string | undefined>(undefined);
  const [selectedMembers, setSelectedMembers] = useState<PublicUserRecord[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setIsGroup(mode === 'group');
      setLookupQuery('');
      setFoundUser(null);
      setLookupMessage(null);
      setGroupName('');
      setGroupDesc('');
      setGroupAvatar(undefined);
      setSelectedMembers([]);
      setGroupError(null);
    }
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const localFilter = lookupQuery.trim().toLowerCase();
  const filteredContacts = contacts.filter((c) => {
    if (!localFilter) return true;
    const resolved = resolveDisplayNameWithNickname(c.contactUid, c.fullName, nicknamesMap);
    return (
      c.fullName.toLowerCase().includes(localFilter) ||
      c.username.toLowerCase().includes(localFilter) ||
      resolved.displayName.toLowerCase().includes(localFilter)
    );
  });
  const existingContacts = conversations.filter((c) => {
    if (c.isGroup || !c.peerUid) return false;
    if (!localFilter) return true;
    const resolved = resolveDisplayNameWithNickname(c.peerUid, c.name, nicknamesMap);
    return (
      c.name.toLowerCase().includes(localFilter) ||
      (c.peerUsername || '').toLowerCase().includes(localFilter) ||
      resolved.displayName.toLowerCase().includes(localFilter)
    );
  });

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupQuery.trim()) return;
    setSearching(true);
    setLookupMessage(null);
    setFoundUser(null);
    try {
      const result = await searchUserByUsernameOrPhone(lookupQuery);
      if (result) {
        if (result.uid === currentUid) {
          setLookupMessage('That is your own account.');
        } else {
          setFoundUser(result);
        }
      } else {
        setLookupMessage('No registered user found with that exact @username or phone number.');
      }
    } catch {
      setLookupMessage('Could not search users right now. Please try again.');
    } finally {
      setSearching(false);
    }
  };

  const handlePickGroupAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGroupError(null);
    try {
      const dataUrl = await compressAvatarImage(file);
      setGroupAvatar(dataUrl);
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Failed to process group image.');
    }
  };

  const toggleMember = (user: PublicUserRecord) => {
    setSelectedMembers((prev) =>
      prev.some((m) => m.uid === user.uid)
        ? prev.filter((m) => m.uid !== user.uid)
        : [...prev, user]
    );
  };

  const handleCreateGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setCreatingGroup(true);
    setGroupError(null);
    try {
      await onCreateGroup({
        name: groupName.trim(),
        description: groupDesc.trim(),
        avatarUrl: groupAvatar,
        members: selectedMembers,
      });
      onClose();
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Could not create group.');
    } finally {
      setCreatingGroup(false);
    }
  };

  const foundIsSaved = foundUser && isContactUid ? isContactUid(foundUser.uid) : false;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden max-h-[88dvh] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex flex-col animate-sheet-up">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#202C33] shrink-0">
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
            {isGroup ? 'Create new group' : 'New chat & Find friends'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto custom-scrollbar">
          {/* Mode Switcher */}
          <div className="px-5 pt-4 pb-2 flex gap-2">
            <button
              type="button"
              onClick={() => setIsGroup(false)}
              className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 ${
                !isGroup
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0]'
              }`}
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>Direct Chat</span>
            </button>
            {groupGate.visible && (
              <button
                type="button"
                disabled={!groupGate.allowed}
                onClick={() => setIsGroup(true)}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 ${
                  isGroup
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0]'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>New Group</span>
              </button>
            )}
          </div>

          {/* Search Registered Users by Username or Phone Number */}
          {userSearchGate.visible && (
            <form onSubmit={handleLookup} className="p-5 pt-3 pb-3 border-b border-slate-100 dark:border-[#202C33] space-y-2.5">
              <label className="block text-xs font-medium text-slate-500 dark:text-[#8696A0]">
                {isGroup ? 'Add members by @username or phone' : 'Find registered user on NEXUS CHAT PRO'}
              </label>
              {!userSearchGate.allowed ? (
                <p className="text-xs text-amber-400">
                  {userSearchGate.reason || 'User search is temporarily disabled by administrator.'}
                </p>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 dark:text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={lookupQuery}
                      onChange={(e) => setLookupQuery(e.target.value)}
                      placeholder="@username or +8801..."
                      className="w-full h-10 pl-10 pr-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] placeholder:text-slate-400 dark:placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searching || !lookupQuery.trim()}
                    className="h-10 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-semibold hover:bg-[#1ebe5d] disabled:opacity-50 shrink-0"
                  >
                    {searching ? 'Finding...' : 'Find'}
                  </button>
                </div>
              )}

              {foundUser && (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#202C33] border border-[#25D366]/30 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      name={resolveDisplayNameWithNickname(foundUser.uid, foundUser.fullName, nicknamesMap).displayName}
                      src={foundUser.avatarUrl}
                      color={foundUser.avatarColor}
                      isOnline={foundUser.online}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF] truncate flex items-center gap-1">
                        <span className="truncate">
                          {resolveDisplayNameWithNickname(foundUser.uid, foundUser.fullName, nicknamesMap).displayName}
                        </span>
                        {Boolean(foundUser.verified || peerVerifiedMap?.[foundUser.uid]) && (
                          <VerifiedBadge size="xs" />
                        )}
                      </p>
                      <p className="text-xs text-[#00A884] dark:text-[#25D366] truncate">
                        {foundUser.username} · {foundUser.lastSeenText}
                      </p>
                    </div>
                  </div>
                  {isGroup ? (
                    <button
                      type="button"
                      onClick={() => {
                        toggleMember(foundUser);
                        setFoundUser(null);
                        setLookupQuery('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-semibold flex items-center gap-1 shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>
                        {selectedMembers.some((m) => m.uid === foundUser.uid) ? 'Added' : 'Add'}
                      </span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onToggleContact && contactsGate.allowed && (
                        <button
                          type="button"
                          disabled={togglingContact}
                          onClick={async () => {
                            setTogglingContact(true);
                            try {
                              await onToggleContact(foundUser);
                            } finally {
                              setTogglingContact(false);
                            }
                          }}
                          aria-label={foundIsSaved ? 'Saved contact' : 'Add contact'}
                          className={`p-1.5 rounded-lg text-xs font-medium ${
                            foundIsSaved
                              ? 'bg-[#25D366]/15 text-[#25D366]'
                              : 'bg-slate-200 dark:bg-[#2A3942] text-slate-800 dark:text-[#E9EDEF]'
                          }`}
                        >
                          {foundIsSaved ? (
                            <UserCheck className="w-4 h-4" />
                          ) : (
                            <UserPlus className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      {profileGate.allowed && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onViewUserProfile(foundUser);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-[#2A3942] text-xs font-medium text-slate-800 dark:text-[#E9EDEF]"
                        >
                          Profile
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={startingChat || !privateGate.allowed}
                        onClick={async () => {
                          setStartingChat(true);
                          try {
                            await onStartChatWithUser(foundUser);
                            onClose();
                          } finally {
                            setStartingChat(false);
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] text-xs font-semibold disabled:opacity-50"
                      >
                        {startingChat ? '...' : 'Chat'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {lookupMessage && (
                <p className="text-xs text-slate-500 dark:text-[#8696A0] flex items-center gap-1.5 pt-0.5">
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{lookupMessage}</span>
                </p>
              )}
            </form>
          )}

          {isGroup && (
            <form onSubmit={handleCreateGroupSubmit} className="p-5 space-y-4">
              <div className="flex items-center gap-3.5">
                <label className="relative w-14 h-14 rounded-full bg-slate-100 dark:bg-[#202C33] border border-dashed border-[#25D366]/60 flex items-center justify-center cursor-pointer overflow-hidden shrink-0">
                  {groupAvatar ? (
                    <img src={groupAvatar} alt="Group avatar" className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="w-5 h-5 text-[#25D366]" />
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePickGroupAvatar}
                    className="hidden"
                  />
                </label>
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1">
                    Group subject *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="e.g. Weekend Builders"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1">
                  Description (optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="What is this group about?"
                  className="w-full h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-xs text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                />
              </div>

              {selectedMembers.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-[#8696A0]">
                    Selected members ({selectedMembers.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedMembers.map((m) => (
                      <button
                        key={m.uid}
                        type="button"
                        onClick={() => toggleMember(m)}
                        className="px-2.5 py-1 rounded-full bg-[#25D366]/15 text-[#00A884] dark:text-[#25D366] text-xs font-medium flex items-center gap-1"
                      >
                        <span>{resolveDisplayNameWithNickname(m.uid, m.fullName, nicknamesMap).displayName}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {groupError && (
                <p className="text-xs text-rose-500 font-medium">{groupError}</p>
              )}

              <button
                type="submit"
                disabled={creatingGroup || !groupName.trim()}
                className="w-full h-11 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {creatingGroup ? 'Creating group...' : 'Create group'}
              </button>
            </form>
          )}

          {/* Saved Contacts */}
          {filteredContacts.length > 0 && (
            <div className="border-t border-slate-100 dark:border-[#202C33] max-h-48 overflow-y-auto">
              <p className="px-5 pt-3 pb-1 text-[11px] font-semibold text-[#00A884] dark:text-[#25D366]">
                Saved contacts ({filteredContacts.length})
              </p>
              {filteredContacts.map((c) => {
                const contactUser: PublicUserRecord = {
                  uid: c.contactUid,
                  fullName: c.fullName,
                  username: c.username,
                  usernameLower: c.username.replace(/^@/, '').toLowerCase(),
                  avatarUrl: c.avatarUrl,
                  avatarColor: c.avatarColor,
                  about: c.about || '',
                  online: false,
                  lastSeenText: c.username,
                  createdAtText: c.addedAtText || '',
                  profileComplete: true,
                };
                const isSelected = selectedMembers.some((m) => m.uid === c.contactUid);
                const resolved = resolveDisplayNameWithNickname(c.contactUid, c.fullName, nicknamesMap);

                return (
                  <button
                    key={c.contactUid}
                    type="button"
                    onClick={async () => {
                      if (isGroup) {
                        toggleMember(contactUser);
                      } else {
                        await onStartChatWithUser(contactUser);
                        onClose();
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={resolved.displayName} src={c.avatarUrl} color={c.avatarColor} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF] truncate flex items-center gap-1">
                          <span className="truncate">{resolved.displayName}</span>
                          {Boolean(peerVerifiedMap?.[c.contactUid]) && <VerifiedBadge size="xs" />}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                          {resolved.hasCustomNickname ? `${c.fullName} · ${c.username}` : c.username}
                        </p>
                      </div>
                    </div>
                    {isGroup && (
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[#25D366] border-[#25D366] text-[#0B141A]'
                            : 'border-slate-300 dark:border-[#374248]'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Existing Direct Conversations */}
          <div className="border-t border-slate-100 dark:border-[#202C33] max-h-56 overflow-y-auto">
            <p className="px-5 pt-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-[#8696A0]">
              {isGroup ? 'Tap to add recent chats' : 'Recent chats'}
            </p>
            {existingContacts.length === 0 ? (
              <p className="px-5 py-4 text-xs text-slate-500 dark:text-[#8696A0]">
                {localFilter
                  ? `No saved contacts or recent chats match "${lookupQuery.trim()}". Press Find to search all users.`
                  : 'Search by @username or phone number above to connect with friends on NEXUS CHAT PRO.'}
              </p>
            ) : (
              existingContacts.map((c) => {
                const peerVerified = Boolean(c.verified || (c.peerUid && peerVerifiedMap?.[c.peerUid]));
                const contactUser: PublicUserRecord = {
                  uid: c.peerUid || c.id,
                  fullName: c.name,
                  username: c.peerUsername || '@friend',
                  usernameLower: (c.peerUsername || '').replace(/^@/, '').toLowerCase(),
                  avatarUrl: c.avatar,
                  avatarColor: c.avatarColor,
                  about: c.about || '',
                  online: Boolean(c.isOnline),
                  lastSeenText: c.lastSeen || 'offline',
                  createdAtText: '',
                  profileComplete: true,
                  verified: peerVerified,
                };
                const isSelected = selectedMembers.some((m) => m.uid === contactUser.uid);
                const resolved = resolveDisplayNameWithNickname(c.peerUid, c.name, nicknamesMap);

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (isGroup) {
                        toggleMember(contactUser);
                      } else {
                        onSelectExisting(c.id);
                        onClose();
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-slate-50 dark:hover:bg-[#202C33]/60 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={resolved.displayName} src={c.avatar} color={c.avatarColor} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-[#E9EDEF] truncate flex items-center gap-1">
                          <span className="truncate">{resolved.displayName}</span>
                          {peerVerified && <VerifiedBadge size="xs" />}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-[#8696A0] truncate">
                          {resolved.hasCustomNickname
                            ? `${c.name} · ${c.peerUsername || 'Tap to message'}`
                            : c.peerUsername || c.lastSeen || 'Tap to message'}
                        </p>
                      </div>
                    </div>
                    {isGroup && (
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-[#25D366] border-[#25D366] text-[#0B141A]'
                            : 'border-slate-300 dark:border-[#374248]'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface StarredModalProps {
  isOpen: boolean;
  conversations: Conversation[];
  nicknamesMap?: NicknameMap;
  onClose: () => void;
  onJumpToChat: (conversationId: string) => void;
}

export const StarredModal: React.FC<StarredModalProps> = ({
  isOpen,
  conversations,
  nicknamesMap = {},
  onClose,
  onJumpToChat,
}) => {
  if (!isOpen) return null;

  const starredItems = conversations.flatMap((conv) =>
    conv.messages
      .filter((m) => m.starred)
      .map((m) => ({ conv, msg: m }))
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] overflow-hidden max-h-[80dvh] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#202C33]">
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
            Starred messages
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close starred messages"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {starredItems.length === 0 ? (
            <div className="py-10 text-center">
              <Star className="w-10 h-10 text-slate-300 dark:text-[#2A3942] mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
                No starred messages yet
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
                Double-click or use message options inside a chat to star important messages.
              </p>
            </div>
          ) : (
            starredItems.map(({ conv, msg }) => (
              <button
                key={msg.id}
                type="button"
                onClick={() => {
                  onJumpToChat(conv.id);
                  onClose();
                }}
                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-[#202C33] text-left hover:bg-slate-100 dark:hover:bg-[#2A3942] transition-colors"
              >
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8696A0]">
                  <span className="font-semibold text-[#00A884] dark:text-[#25D366]">
                    {!conv.isGroup && conv.peerUid
                      ? resolveDisplayNameWithNickname(conv.peerUid, conv.name, nicknamesMap).displayName
                      : conv.name}
                  </span>
                  <span className="tabular-nums">{msg.timestamp}</span>
                </div>
                <p className="text-sm text-slate-900 dark:text-[#E9EDEF] mt-1 truncate">
                  {msg.text || msg.fileName || msg.type}
                </p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface ReportModalProps {
  target: {
    targetType: ContentReport['targetType'];
    targetId: string;
    targetName: string;
    targetParentId?: string;
    targetKind?: ContentReport['targetKind'];
    targetAuthorUid?: string;
    targetPreview?: string;
  } | null;
  onClose: () => void;
  onSubmit: (reason: string, severity: ContentReport['severity']) => Promise<void>;
}

const REPORT_PRESETS = [
  'Spam or unwanted messages',
  'Harassment or hate speech',
  'Scam or impersonation',
  'Nudity or explicit content',
  'False information or misleading claim',
];

export const ReportModal: React.FC<ReportModalProps> = ({ target, onClose, onSubmit }) => {
  const [selectedPreset, setSelectedPreset] = useState(REPORT_PRESETS[0]);
  const [details, setDetails] = useState('');
  const [severity, setSeverity] = useState<ContentReport['severity']>('Medium');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (target) {
      setSelectedPreset(REPORT_PRESETS[0]);
      setDetails('');
      setSeverity('Medium');
      setSubmitting(false);
      setSubmitted(false);
      setError(null);
    }
  }, [target]);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const reasonText = details.trim()
      ? `${selectedPreset}: ${details.trim()}`
      : selectedPreset;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(reasonText, severity);
      setSubmitted(true);
      window.setTimeout(() => onClose(), 1300);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md max-h-[88dvh] overflow-y-auto pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-[#2A3942] shadow-2xl animate-sheet-up">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#202C33]">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-rose-500" />
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
              Report {target.targetType}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-slate-500 dark:text-[#8696A0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {submitted ? (
          <div className="p-8 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-[#25D366] mx-auto" />
            <p className="text-base font-display font-bold text-slate-900 dark:text-[#E9EDEF]">
              Report submitted
            </p>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Our moderation team has received your report for {target.targetName}.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Reporting <span className="font-semibold text-slate-900 dark:text-[#E9EDEF]">{target.targetName}</span>. Reports are reviewed by admins in real time.
            </p>
            {target.targetPreview && (
              <div className="rounded-xl bg-slate-50 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3 py-2 text-xs text-slate-700 dark:text-[#D1D7DB] line-clamp-3">
                “{target.targetPreview}”
              </div>
            )}

            <div className="space-y-1.5">
              {REPORT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSelectedPreset(preset)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-medium border transition-colors ${
                    selectedPreset === preset
                      ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                      : 'bg-slate-50 dark:bg-[#202C33] border-transparent text-slate-700 dark:text-[#E9EDEF]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-[#8696A0] mb-1">
                Additional details (optional)
              </label>
              <textarea
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Describe what happened..."
                className="w-full p-3 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-[#8696A0]">
                Severity
              </span>
              <div className="flex items-center gap-1.5">
                {(['Low', 'Medium', 'High'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverity(sev)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      severity === sev
                        ? sev === 'High'
                          ? 'bg-rose-500 text-white'
                          : 'bg-[#25D366] text-[#0B141A]'
                        : 'bg-slate-100 dark:bg-[#202C33] text-slate-600 dark:text-[#8696A0]'
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            {error && <p className="text-xs text-rose-500">{error}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 dark:text-[#8696A0]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-full bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
