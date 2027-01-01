import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../firebase';
import {
  GamingChannelMessage,
  GamingComment,
  GamingCommunity,
  GamingCommunityMember,
  GamingFollowRecord,
  GamingFriendshipRecord,
  GamingNotification,
  GamingPost,
  GamingProfile,
  GamingReport,
  GamingServer,
  GamingServerChannel,
  GamingServerMember,
  GamingTeam,
  GamingTeamMember,
  GamingUserBlockMute,
} from '../types';

function makeCode(len = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function compressImageToDataUrl(file: File, maxDim = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = img.width > maxDim ? maxDim / img.width : 1;
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72).slice(0, 65000));
      };
      img.onerror = () => resolve(String(reader.result || '').slice(0, 65000));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Unable to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadCommunityAsset(
  folder: 'gaming_profiles' | 'gaming_teams' | 'gaming_communities' | 'gaming_server_files',
  entityId: string,
  uid: string,
  file: File,
  allowRawFile = false
): Promise<string> {
  const cleanId = (entityId || uid || 'shared').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path =
    folder === 'gaming_profiles'
      ? `gaming_profiles/${uid}/${Date.now()}_${safeName}`
      : `${folder}/${cleanId}/${uid}/${Date.now()}_${safeName}`;
  try {
    const sRef = storageRef(storage, path);
    const snap = await uploadBytes(sRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    return await getDownloadURL(snap.ref);
  } catch (err) {
    if (allowRawFile && !file.type.startsWith('image/')) {
      throw new Error('File upload requires Firebase Storage connectivity.');
    }
    return compressImageToDataUrl(file, 480);
  }
}

// === LOCAL CACHE FOR PRIVATE JOINED IDS (supports getDoc retrieval alongside public list) ===
function getCachedIds(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function addCachedId(key: string, id: string): void {
  try {
    const list = Array.from(new Set([...getCachedIds(key), id]));
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore storage quota
  }
}

// === 1. GAMING PROFILES & SOCIAL ===
export async function ensureGamingProfile(params: {
  uid: string;
  displayName: string;
  avatarUrl?: string;
}): Promise<GamingProfile> {
  const refDoc = doc(db, 'gaming_profiles', params.uid);
  try {
    const snap = await getDoc(refDoc);
    if (snap.exists()) {
      return snap.data() as GamingProfile;
    }
    const now = Date.now();
    const baseTag = (params.displayName || 'Player')
      .replace(/[^a-zA-Z0-9_]/g, '')
      .slice(0, 18) || 'NexusPlayer';
    const profile: GamingProfile = {
      uid: params.uid,
      gamingUsername: `${baseTag}_${params.uid.slice(0, 4)}`,
      displayName: (params.displayName || 'Player').slice(0, 56),
      avatarUrl: (params.avatarUrl || '').slice(0, 65000),
      coverUrl: '',
      bio: 'Competitive gamer on NEXUS CHAT',
      favoriteGames: [],
      xp: 0,
      level: 1,
      achievements: [],
      tournamentsWon: 0,
      tournamentsPlayed: 0,
      followersCount: 0,
      followingCount: 0,
      friendsCount: 0,
      onlineStatus: 'online',
      suspended: false,
      createdAtMs: now,
      updatedAtMs: now,
    };
    await setDoc(refDoc, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `gaming_profiles/${params.uid}`);
  }
}

export async function updateGamingProfile(
  uid: string,
  updates: Partial<
    Pick<
      GamingProfile,
      'gamingUsername' | 'displayName' | 'avatarUrl' | 'coverUrl' | 'bio' | 'favoriteGames' | 'onlineStatus' | 'currentGameName'
    >
  >
): Promise<void> {
  const refDoc = doc(db, 'gaming_profiles', uid);
  try {
    const snap = await getDoc(refDoc);
    if (!snap.exists()) return;
    const prev = snap.data() as GamingProfile;
    await updateDoc(refDoc, {
      gamingUsername: (updates.gamingUsername ?? prev.gamingUsername).trim().slice(0, 40),
      displayName: (updates.displayName ?? prev.displayName).trim().slice(0, 60),
      avatarUrl: (updates.avatarUrl ?? prev.avatarUrl ?? '').slice(0, 65000),
      coverUrl: (updates.coverUrl ?? prev.coverUrl ?? '').slice(0, 65000),
      bio: (updates.bio ?? prev.bio ?? '').slice(0, 400),
      favoriteGames: (updates.favoriteGames ?? prev.favoriteGames ?? []).slice(0, 15),
      onlineStatus: updates.onlineStatus ?? prev.onlineStatus ?? 'online',
      currentGameName: updates.currentGameName ?? prev.currentGameName ?? '',
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_profiles/${uid}`);
  }
}

export function subscribeGamingProfiles(
  callback: (profiles: GamingProfile[]) => void,
  includeSuspended = false
): () => void {
  const q = includeSuspended
    ? query(collection(db, 'gaming_profiles'))
    : query(collection(db, 'gaming_profiles'), where('suspended', '!=', true));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as GamingProfile)
        .sort((a, b) => (b.xp || 0) - (a.xp || 0));
      callback(list);
    },
    (err) => {
      console.warn('[subscribeGamingProfiles]', err);
      callback([]);
    }
  );
}

export async function getGamingProfile(uid: string): Promise<GamingProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'gaming_profiles', uid));
    return snap.exists() ? (snap.data() as GamingProfile) : null;
  } catch {
    return null;
  }
}

// === FOLLOWS & FRIENDS ===
export function subscribeFollowing(
  uid: string,
  callback: (followingTargetUids: Set<string>) => void
): () => void {
  if (!uid) {
    callback(new Set());
    return () => {};
  }
  const q = query(collection(db, 'gaming_follows'), where('followerUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const s = new Set<string>();
      snap.docs.forEach((d) => {
        const data = d.data() as GamingFollowRecord;
        if (data.targetUid) s.add(data.targetUid);
      });
      callback(s);
    },
    () => callback(new Set())
  );
}

export async function toggleFollowPlayer(
  followerUid: string,
  followerName: string,
  targetUid: string
): Promise<boolean> {
  if (!followerUid || !targetUid || followerUid === targetUid) return false;
  const followId = `${followerUid}__${targetUid}`;
  const refDoc = doc(db, 'gaming_follows', followId);
  try {
    const snap = await getDoc(refDoc);
    const now = Date.now();
    const mySnap = await getDoc(doc(db, 'gaming_profiles', followerUid));
    const targetSnap = await getDoc(doc(db, 'gaming_profiles', targetUid));

    if (snap.exists()) {
      await deleteDoc(refDoc);
      if (mySnap.exists()) {
        const cur = Number((mySnap.data() as GamingProfile).followingCount || 0);
        await updateDoc(doc(db, 'gaming_profiles', followerUid), {
          followingCount: Math.max(0, cur - 1),
          updatedAtMs: now,
        }).catch(() => {});
      }
      if (targetSnap.exists()) {
        const cur = Number((targetSnap.data() as GamingProfile).followersCount || 0);
        await updateDoc(doc(db, 'gaming_profiles', targetUid), {
          followersCount: Math.max(0, cur - 1),
          updatedAtMs: now,
        }).catch(() => {});
      }
      return false;
    } else {
      const payload: GamingFollowRecord = {
        id: followId,
        followerUid,
        targetUid,
        createdAtMs: now,
      };
      await setDoc(refDoc, payload);
      if (mySnap.exists()) {
        const cur = Number((mySnap.data() as GamingProfile).followingCount || 0);
        await updateDoc(doc(db, 'gaming_profiles', followerUid), {
          followingCount: cur + 1,
          updatedAtMs: now,
        }).catch(() => {});
      }
      if (targetSnap.exists()) {
        const cur = Number((targetSnap.data() as GamingProfile).followersCount || 0);
        await updateDoc(doc(db, 'gaming_profiles', targetUid), {
          followersCount: cur + 1,
          updatedAtMs: now,
        }).catch(() => {});
      }
      await createGamingNotification({
        recipientUid: targetUid,
        type: 'like',
        title: 'New Follower',
        body: `${followerName} started following your gaming profile.`,
        actorUid: followerUid,
        actorName: followerName,
      });
      return true;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `gaming_follows/${followId}`);
  }
}

export function subscribeGamingFriendships(
  uid: string,
  callback: (rows: GamingFriendshipRecord[]) => void
): () => void {
  if (!uid) {
    callback([]);
    return () => {};
  }
  const q = query(collection(db, 'gaming_friendships'), where('memberUids', 'array-contains', uid));
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingFriendshipRecord)
          .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
      );
    },
    () => callback([])
  );
}

export async function sendGamingFriendRequest(params: {
  requesterUid: string;
  requesterName: string;
  requesterAvatar?: string;
  recipientUid: string;
  recipientName: string;
  recipientAvatar?: string;
}): Promise<void> {
  if (params.requesterUid === params.recipientUid) return;
  const pair = [params.requesterUid, params.recipientUid].sort();
  const id = `${pair[0]}__${pair[1]}`;
  const refDoc = doc(db, 'gaming_friendships', id);
  const now = Date.now();
  try {
    const payload: GamingFriendshipRecord = {
      id,
      requesterUid: params.requesterUid,
      requesterName: params.requesterName,
      requesterAvatar: params.requesterAvatar || '',
      recipientUid: params.recipientUid,
      recipientName: params.recipientName,
      recipientAvatar: params.recipientAvatar || '',
      memberUids: pair,
      status: 'pending',
      createdAtMs: now,
      updatedAtMs: now,
    };
    await setDoc(refDoc, payload);
    await createGamingNotification({
      recipientUid: params.recipientUid,
      type: 'friend_request',
      title: 'Gaming Friend Request',
      body: `${params.requesterName} wants to add you as a gaming friend.`,
      actorUid: params.requesterUid,
      actorName: params.requesterName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_friendships/${id}`);
  }
}

export async function respondGamingFriendRequest(
  friendshipId: string,
  status: 'accepted' | 'declined'
): Promise<void> {
  const refDoc = doc(db, 'gaming_friendships', friendshipId);
  try {
    const snap = await getDoc(refDoc);
    if (!snap.exists()) return;
    const data = snap.data() as GamingFriendshipRecord;
    const now = Date.now();
    await updateDoc(refDoc, { status, updatedAtMs: now });
    if (status === 'accepted' && data.status !== 'accepted') {
      for (const uid of data.memberUids) {
        const pSnap = await getDoc(doc(db, 'gaming_profiles', uid));
        if (pSnap.exists()) {
          const cur = Number((pSnap.data() as GamingProfile).friendsCount || 0);
          await updateDoc(doc(db, 'gaming_profiles', uid), {
            friendsCount: cur + 1,
            updatedAtMs: now,
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_friendships/${friendshipId}`);
  }
}

// === 2. GAMING TEAMS ===
export function subscribeGamingTeams(
  callback: (teams: GamingTeam[]) => void,
  includeSuspended = false
): () => void {
  const q = includeSuspended
    ? query(collection(db, 'gaming_teams'))
    : query(collection(db, 'gaming_teams'), where('suspended', '!=', true));
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingTeam)
          .sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (b.totalXp || 0) - (a.totalXp || 0))
      );
    },
    () => callback([])
  );
}

export function subscribeTeamMembers(
  teamId: string,
  callback: (members: GamingTeamMember[]) => void
): () => void {
  if (!teamId) {
    callback([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'gaming_teams', teamId, 'members'),
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingTeamMember)
          .sort((a, b) => a.joinedAtMs - b.joinedAtMs)
      );
    },
    () => callback([])
  );
}

export async function createGamingTeam(params: {
  name: string;
  tag: string;
  description: string;
  leaderUid: string;
  leaderName: string;
  leaderAvatar?: string;
  logoUrl?: string;
  bannerUrl?: string;
}): Promise<GamingTeam> {
  const id = `gt_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const now = Date.now();
  const team: GamingTeam = {
    id,
    name: params.name.trim().slice(0, 60),
    tag: params.tag.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'NXS',
    description: params.description.trim().slice(0, 500),
    logoUrl: (params.logoUrl || '').slice(0, 65000),
    bannerUrl: (params.bannerUrl || '').slice(0, 65000),
    leaderUid: params.leaderUid,
    memberCount: 1,
    wins: 0,
    totalXp: 0,
    tournamentsPlayed: 0,
    featured: false,
    suspended: false,
    createdAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(doc(db, 'gaming_teams', id), team);
    const leaderMember: GamingTeamMember = {
      uid: params.leaderUid,
      teamId: id,
      username: params.leaderName.slice(0, 60),
      avatarUrl: (params.leaderAvatar || '').slice(0, 2000),
      role: 'leader',
      status: 'active',
      joinedAtMs: now,
    };
    await setDoc(doc(db, 'gaming_teams', id, 'members', params.leaderUid), leaderMember);
    return team;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_teams/${id}`);
  }
}

export async function inviteToGamingTeam(params: {
  teamId: string;
  teamName: string;
  targetUid: string;
  targetName: string;
  targetAvatar?: string;
  invitedByUid: string;
  invitedByName: string;
}): Promise<void> {
  const now = Date.now();
  const memberRef = doc(db, 'gaming_teams', params.teamId, 'members', params.targetUid);
  try {
    const member: GamingTeamMember = {
      uid: params.targetUid,
      teamId: params.teamId,
      username: params.targetName.slice(0, 60),
      avatarUrl: (params.targetAvatar || '').slice(0, 2000),
      role: 'member',
      status: 'invited',
      invitedByUid: params.invitedByUid,
      joinedAtMs: now,
    };
    await setDoc(memberRef, member);
    await createGamingNotification({
      recipientUid: params.targetUid,
      type: 'team_invite',
      title: `Team Invite: ${params.teamName}`,
      body: `${params.invitedByName} invited you to join ${params.teamName}.`,
      actorUid: params.invitedByUid,
      actorName: params.invitedByName,
      linkId: params.teamId,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_teams/${params.teamId}/members/${params.targetUid}`);
  }
}

export async function respondTeamInvite(
  teamId: string,
  uid: string,
  accept: boolean
): Promise<void> {
  const memberRef = doc(db, 'gaming_teams', teamId, 'members', uid);
  try {
    if (!accept) {
      await deleteDoc(memberRef);
      return;
    }
    const now = Date.now();
    await updateDoc(memberRef, { status: 'active', joinedAtMs: now });
    const teamSnap = await getDoc(doc(db, 'gaming_teams', teamId));
    if (teamSnap.exists()) {
      const cnt = Number((teamSnap.data() as GamingTeam).memberCount || 1);
      await updateDoc(doc(db, 'gaming_teams', teamId), {
        memberCount: cnt + 1,
        updatedAtMs: now,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_teams/${teamId}/members/${uid}`);
  }
}

export async function updateTeamMemberRole(
  teamId: string,
  uid: string,
  role: 'moderator' | 'member'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'gaming_teams', teamId, 'members', uid), { role });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_teams/${teamId}/members/${uid}`);
  }
}

export async function removeTeamMember(teamId: string, uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'gaming_teams', teamId, 'members', uid));
    const teamSnap = await getDoc(doc(db, 'gaming_teams', teamId));
    if (teamSnap.exists()) {
      const cnt = Number((teamSnap.data() as GamingTeam).memberCount || 1);
      await updateDoc(doc(db, 'gaming_teams', teamId), {
        memberCount: Math.max(1, cnt - 1),
        updatedAtMs: Date.now(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `gaming_teams/${teamId}/members/${uid}`);
  }
}

// === 3. GAMING COMMUNITIES & GROUPS ===
export function subscribeGamingCommunities(
  uid: string,
  isAdmin: boolean,
  callback: (communities: GamingCommunity[]) => void
): () => void {
  const map = new Map<string, GamingCommunity>();
  const emit = () => {
    const list = Array.from(map.values()).sort(
      (a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (b.memberCount || 0) - (a.memberCount || 0)
    );
    callback(list);
  };

  if (isAdmin) {
    return onSnapshot(
      collection(db, 'gaming_communities'),
      (snap) => {
        map.clear();
        snap.docs.forEach((d) => map.set(d.id, d.data() as GamingCommunity));
        emit();
      },
      () => callback([])
    );
  }

  const u1 = onSnapshot(
    query(collection(db, 'gaming_communities'), where('privacy', '==', 'public')),
    (snap) => {
      snap.docs.forEach((d) => map.set(d.id, d.data() as GamingCommunity));
      emit();
    },
    () => {}
  );

  const u2 = uid
    ? onSnapshot(
        query(collection(db, 'gaming_communities'), where('ownerUid', '==', uid)),
        (snap) => {
          snap.docs.forEach((d) => map.set(d.id, d.data() as GamingCommunity));
          emit();
        },
        () => {}
      )
    : () => {};

  const cached = getCachedIds(`nexus_joined_comms_${uid}`);
  cached.forEach((cid) => {
    void getDoc(doc(db, 'gaming_communities', cid))
      .then((s) => {
        if (s.exists()) {
          map.set(s.id, s.data() as GamingCommunity);
          emit();
        }
      })
      .catch(() => {});
  });

  return () => {
    u1();
    u2();
  };
}

export function subscribeCommunityMembers(
  communityId: string,
  callback: (members: GamingCommunityMember[]) => void
): () => void {
  if (!communityId) {
    callback([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'gaming_communities', communityId, 'members'),
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingCommunityMember)
          .sort((a, b) => a.joinedAtMs - b.joinedAtMs)
      );
    },
    () => callback([])
  );
}

export async function createGamingCommunity(params: {
  name: string;
  description: string;
  privacy: 'public' | 'private' | 'invite_only';
  ownerUid: string;
  ownerName: string;
  ownerAvatar?: string;
  logoUrl?: string;
  bannerUrl?: string;
}): Promise<GamingCommunity> {
  const id = `gc_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const now = Date.now();
  const community: GamingCommunity = {
    id,
    name: params.name.trim().slice(0, 80),
    description: params.description.trim().slice(0, 800),
    privacy: params.privacy,
    inviteCode: `${id.slice(-6).toUpperCase()}-${makeCode(4)}`,
    logoUrl: (params.logoUrl || '').slice(0, 65000),
    bannerUrl: (params.bannerUrl || '').slice(0, 65000),
    ownerUid: params.ownerUid,
    memberCount: 1,
    featured: false,
    suspended: false,
    announcements: [],
    events: [],
    createdAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(doc(db, 'gaming_communities', id), community);
    const ownerMember: GamingCommunityMember = {
      uid: params.ownerUid,
      communityId: id,
      username: params.ownerName.slice(0, 60),
      avatarUrl: (params.ownerAvatar || '').slice(0, 2000),
      role: 'owner',
      status: 'active',
      joinedAtMs: now,
    };
    await setDoc(doc(db, 'gaming_communities', id, 'members', params.ownerUid), ownerMember);
    addCachedId(`nexus_joined_comms_${params.ownerUid}`, id);
    return community;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_communities/${id}`);
  }
}

export async function joinGamingCommunity(params: {
  community: GamingCommunity;
  uid: string;
  username: string;
  avatarUrl?: string;
  inviteCodeInput?: string;
}): Promise<'joined' | 'pending'> {
  const { community, uid } = params;
  const now = Date.now();
  let status: 'active' | 'pending' = 'active';

  if (community.privacy === 'private') {
    status = 'pending';
  } else if (community.privacy === 'invite_only') {
    const provided = (params.inviteCodeInput || '').trim().toUpperCase();
    if (!provided || provided !== community.inviteCode.toUpperCase()) {
      throw new Error('Valid invite code is required for invite-only communities.');
    }
  }

  try {
    const member: GamingCommunityMember = {
      uid,
      communityId: community.id,
      username: params.username.slice(0, 60),
      avatarUrl: (params.avatarUrl || '').slice(0, 2000),
      role: 'member',
      status,
      joinedAtMs: now,
    };
    await setDoc(doc(db, 'gaming_communities', community.id, 'members', uid), member);
    addCachedId(`nexus_joined_comms_${uid}`, community.id);
    if (status === 'active') {
      await updateDoc(doc(db, 'gaming_communities', community.id), {
        memberCount: (community.memberCount || 0) + 1,
        updatedAtMs: now,
      });
    }
    return status === 'pending' ? 'pending' : 'joined';
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `gaming_communities/${community.id}/members/${uid}`);
  }
}

export async function joinCommunityByShareCode(params: {
  shareInput: string;
  uid: string;
  username: string;
  avatarUrl?: string;
}): Promise<GamingCommunity> {
  const cleaned = params.shareInput.trim();
  const [commIdOrCode, explicitCode] = cleaned.includes(':') ? cleaned.split(':') : ['', cleaned];
  let comm: GamingCommunity | null = null;
  if (commIdOrCode) {
    const snap = await getDoc(doc(db, 'gaming_communities', commIdOrCode));
    if (snap.exists()) comm = snap.data() as GamingCommunity;
  }
  if (!comm) {
    const q = query(collection(db, 'gaming_communities'), where('privacy', '==', 'public'));
    const snaps = await getDocs(q);
    const match = snaps.docs
      .map((d) => d.data() as GamingCommunity)
      .find((c) => c.inviteCode.toUpperCase() === (explicitCode || cleaned).toUpperCase());
    if (match) comm = match;
  }
  if (!comm) {
    throw new Error('Community invite code not found.');
  }
  await joinGamingCommunity({
    community: comm,
    uid: params.uid,
    username: params.username,
    avatarUrl: params.avatarUrl,
    inviteCodeInput: explicitCode || comm.inviteCode,
  });
  return comm;
}

export async function manageCommunityMember(
  communityId: string,
  targetUid: string,
  action: { role?: 'admin' | 'moderator' | 'member'; status?: 'active' | 'muted' | 'banned'; remove?: boolean }
): Promise<void> {
  const mRef = doc(db, 'gaming_communities', communityId, 'members', targetUid);
  try {
    if (action.remove) {
      await deleteDoc(mRef);
      const cSnap = await getDoc(doc(db, 'gaming_communities', communityId));
      if (cSnap.exists()) {
        await updateDoc(doc(db, 'gaming_communities', communityId), {
          memberCount: Math.max(0, Number((cSnap.data() as GamingCommunity).memberCount || 1) - 1),
          updatedAtMs: Date.now(),
        });
      }
      return;
    }
    const prev = await getDoc(mRef);
    const wasPending = prev.exists() && (prev.data() as GamingCommunityMember).status === 'pending';
    const updates: Record<string, unknown> = {};
    if (action.role) updates.role = action.role;
    if (action.status) updates.status = action.status;
    await updateDoc(mRef, updates);
    if (wasPending && action.status === 'active') {
      const cSnap = await getDoc(doc(db, 'gaming_communities', communityId));
      if (cSnap.exists()) {
        await updateDoc(doc(db, 'gaming_communities', communityId), {
          memberCount: Number((cSnap.data() as GamingCommunity).memberCount || 0) + 1,
          updatedAtMs: Date.now(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_communities/${communityId}/members/${targetUid}`);
  }
}

export async function addCommunityAnnouncement(
  communityId: string,
  payload: { title: string; body: string; authorUid: string; authorName: string }
): Promise<void> {
  const cRef = doc(db, 'gaming_communities', communityId);
  try {
    const snap = await getDoc(cRef);
    if (!snap.exists()) return;
    const comm = snap.data() as GamingCommunity;
    const next = [
      {
        id: `ann_${Date.now()}`,
        title: payload.title.trim().slice(0, 80),
        body: payload.body.trim().slice(0, 500),
        authorUid: payload.authorUid,
        authorName: payload.authorName,
        createdAtMs: Date.now(),
      },
      ...(comm.announcements || []),
    ].slice(0, 25);
    await updateDoc(cRef, { announcements: next, updatedAtMs: Date.now() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_communities/${communityId}`);
  }
}

export async function addCommunityEvent(
  communityId: string,
  payload: { title: string; gameId?: string; startsAtMs: number; description: string; createdByUid: string }
): Promise<void> {
  const cRef = doc(db, 'gaming_communities', communityId);
  try {
    const snap = await getDoc(cRef);
    if (!snap.exists()) return;
    const comm = snap.data() as GamingCommunity;
    const next = [
      {
        id: `evt_${Date.now()}`,
        title: payload.title.trim().slice(0, 80),
        gameId: payload.gameId || '',
        startsAtMs: payload.startsAtMs,
        description: payload.description.trim().slice(0, 400),
        createdByUid: payload.createdByUid,
      },
      ...(comm.events || []),
    ].slice(0, 25);
    await updateDoc(cRef, { events: next, updatedAtMs: Date.now() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_communities/${communityId}`);
  }
}

// === 4. DISCORD-STYLE SERVERS & CHANNELS ===
export function subscribeGamingServers(
  uid: string,
  isAdmin: boolean,
  callback: (servers: GamingServer[]) => void
): () => void {
  const map = new Map<string, GamingServer>();
  const emit = () => {
    callback(
      Array.from(map.values()).sort(
        (a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (b.memberCount || 0) - (a.memberCount || 0)
      )
    );
  };

  if (isAdmin) {
    return onSnapshot(
      collection(db, 'gaming_servers'),
      (snap) => {
        map.clear();
        snap.docs.forEach((d) => map.set(d.id, d.data() as GamingServer));
        emit();
      },
      () => callback([])
    );
  }

  const u1 = onSnapshot(
    query(collection(db, 'gaming_servers'), where('isPublic', '==', true)),
    (snap) => {
      snap.docs.forEach((d) => map.set(d.id, d.data() as GamingServer));
      emit();
    },
    () => {}
  );
  const u2 = uid
    ? onSnapshot(
        query(collection(db, 'gaming_servers'), where('ownerUid', '==', uid)),
        (snap) => {
          snap.docs.forEach((d) => map.set(d.id, d.data() as GamingServer));
          emit();
        },
        () => {}
      )
    : () => {};

  getCachedIds(`nexus_joined_servers_${uid}`).forEach((sid) => {
    void getDoc(doc(db, 'gaming_servers', sid))
      .then((s) => {
        if (s.exists()) {
          map.set(s.id, s.data() as GamingServer);
          emit();
        }
      })
      .catch(() => {});
  });

  return () => {
    u1();
    u2();
  };
}

export async function createGamingServer(params: {
  name: string;
  description: string;
  isPublic: boolean;
  ownerUid: string;
  ownerName: string;
  ownerAvatar?: string;
  iconUrl?: string;
  bannerUrl?: string;
}): Promise<GamingServer> {
  const id = `gs_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const now = Date.now();
  const server: GamingServer = {
    id,
    name: params.name.trim().slice(0, 80),
    description: params.description.trim().slice(0, 500),
    iconUrl: (params.iconUrl || '').slice(0, 65000),
    bannerUrl: (params.bannerUrl || '').slice(0, 65000),
    ownerUid: params.ownerUid,
    inviteCode: `${id}:${makeCode(6)}`,
    isPublic: params.isPublic,
    memberCount: 1,
    featured: false,
    suspended: false,
    createdAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(doc(db, 'gaming_servers', id), server);
    const ownerMem: GamingServerMember = {
      uid: params.ownerUid,
      serverId: id,
      username: params.ownerName.slice(0, 60),
      avatarUrl: (params.ownerAvatar || '').slice(0, 2000),
      role: 'owner',
      status: 'active',
      online: true,
      lastSeenMs: now,
      joinedAtMs: now,
    };
    await setDoc(doc(db, 'gaming_servers', id, 'members', params.ownerUid), ownerMem);

    const defaults: Array<Omit<GamingServerChannel, 'serverId' | 'createdAtMs'>> = [
      { id: 'announcements', name: 'announcements', type: 'announcement', category: 'announcements', topic: 'Official news & patch notes', sortOrder: 1, readOnlyForMembers: true },
      { id: 'general', name: 'general-chat', type: 'text', category: 'general', topic: 'Hangout, LFG & friendly banter', sortOrder: 2 },
      { id: 'team-chat', name: 'team-chat', type: 'text', category: 'team', topic: 'Squad recruitment & scrim planning', sortOrder: 3 },
      { id: 'tournament-chat', name: 'tournament-chat', type: 'text', category: 'tournament', topic: 'Match codes, brackets & results', sortOrder: 4 },
      { id: 'voice-lounge', name: 'Squad Voice Lobby', type: 'voice', category: 'voice', topic: 'Drop-in squad audio & pre-match room', sortOrder: 5, voiceParticipants: {} },
    ];
    for (const ch of defaults) {
      await setDoc(doc(db, 'gaming_servers', id, 'channels', ch.id), {
        ...ch,
        serverId: id,
        createdAtMs: now,
      });
    }
    addCachedId(`nexus_joined_servers_${params.ownerUid}`, id);
    return server;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_servers/${id}`);
  }
}

export async function joinGamingServer(params: {
  serverId?: string;
  inviteCode?: string;
  uid: string;
  username: string;
  avatarUrl?: string;
}): Promise<GamingServer> {
  let srvId = params.serverId || '';
  if (!srvId && params.inviteCode) {
    const raw = params.inviteCode.trim();
    if (raw.includes(':')) {
      srvId = raw.split(':')[0];
    } else {
      const snaps = await getDocs(query(collection(db, 'gaming_servers'), where('isPublic', '==', true), limit(60)));
      const found = snaps.docs
        .map((d) => d.data() as GamingServer)
        .find((s) => s.inviteCode.toUpperCase().endsWith(raw.toUpperCase()));
      if (found) srvId = found.id;
    }
  }
  if (!srvId) throw new Error('Server invite not found.');

  const sSnap = await getDoc(doc(db, 'gaming_servers', srvId));
  if (!sSnap.exists()) throw new Error('Server does not exist.');
  const srv = sSnap.data() as GamingServer;

  const mRef = doc(db, 'gaming_servers', srv.id, 'members', params.uid);
  const existing = await getDoc(mRef);
  const now = Date.now();
  if (existing.exists()) {
    addCachedId(`nexus_joined_servers_${params.uid}`, srv.id);
    return srv;
  }
  try {
    const member: GamingServerMember = {
      uid: params.uid,
      serverId: srv.id,
      username: params.username.slice(0, 60),
      avatarUrl: (params.avatarUrl || '').slice(0, 2000),
      role: 'member',
      status: 'active',
      online: true,
      lastSeenMs: now,
      joinedAtMs: now,
    };
    await setDoc(mRef, member);
    await updateDoc(doc(db, 'gaming_servers', srv.id), {
      memberCount: (srv.memberCount || 0) + 1,
      updatedAtMs: now,
    });
    addCachedId(`nexus_joined_servers_${params.uid}`, srv.id);
    return srv;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `gaming_servers/${srv.id}/members/${params.uid}`);
  }
}

export function subscribeServerChannels(
  serverId: string,
  callback: (channels: GamingServerChannel[]) => void
): () => void {
  if (!serverId) {
    callback([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'gaming_servers', serverId, 'channels'),
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingServerChannel)
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      );
    },
    () => callback([])
  );
}

export async function createServerChannel(params: {
  serverId: string;
  name: string;
  type: 'text' | 'announcement' | 'voice';
  category: 'general' | 'team' | 'tournament' | 'announcements' | 'voice';
  topic?: string;
}): Promise<void> {
  const id = `ch_${Date.now()}_${makeCode(3).toLowerCase()}`;
  const ch: GamingServerChannel = {
    id,
    serverId: params.serverId,
    name: params.name.trim().toLowerCase().replace(/[^a-z0-9-_ ]/g, '').replace(/\s+/g, '-').slice(0, 50) || 'channel',
    type: params.type,
    category: params.category,
    topic: (params.topic || '').slice(0, 240),
    sortOrder: Math.floor(Date.now() / 1000),
    voiceParticipants: params.type === 'voice' ? {} : undefined,
    createdAtMs: Date.now(),
  };
  try {
    await setDoc(doc(db, 'gaming_servers', params.serverId, 'channels', id), ch);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_servers/${params.serverId}/channels/${id}`);
  }
}

export function subscribeServerMembers(
  serverId: string,
  callback: (members: GamingServerMember[]) => void
): () => void {
  if (!serverId) {
    callback([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'gaming_servers', serverId, 'members'),
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingServerMember)
          .sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0) || a.joinedAtMs - b.joinedAtMs)
      );
    },
    () => callback([])
  );
}

export async function updateServerPresence(serverId: string, uid: string, online: boolean): Promise<void> {
  if (!serverId || !uid) return;
  try {
    await updateDoc(doc(db, 'gaming_servers', serverId, 'members', uid), {
      online,
      lastSeenMs: Date.now(),
    });
  } catch {
    // user might not be member yet
  }
}

export async function moderateServerMember(
  serverId: string,
  targetUid: string,
  action: { role?: 'admin' | 'moderator' | 'member'; status?: 'active' | 'muted' | 'banned'; kick?: boolean }
): Promise<void> {
  const mRef = doc(db, 'gaming_servers', serverId, 'members', targetUid);
  try {
    if (action.kick) {
      await deleteDoc(mRef);
      const sSnap = await getDoc(doc(db, 'gaming_servers', serverId));
      if (sSnap.exists()) {
        await updateDoc(doc(db, 'gaming_servers', serverId), {
          memberCount: Math.max(1, Number((sSnap.data() as GamingServer).memberCount || 1) - 1),
          updatedAtMs: Date.now(),
        });
      }
      return;
    }
    const updates: Record<string, unknown> = {};
    if (action.role) updates.role = action.role;
    if (action.status) updates.status = action.status;
    await updateDoc(mRef, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_servers/${serverId}/members/${targetUid}`);
  }
}

export function subscribeChannelMessages(
  serverId: string,
  channelId: string,
  callback: (msgs: GamingChannelMessage[]) => void
): () => void {
  if (!serverId || !channelId) {
    callback([]);
    return () => {};
  }
  const q = query(
    collection(db, 'gaming_servers', serverId, 'channels', channelId, 'messages'),
    orderBy('createdAtMs', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      callback(snap.docs.map((d) => d.data() as GamingChannelMessage));
    },
    () => callback([])
  );
}

export async function sendServerChannelMessage(params: {
  serverId: string;
  channelId: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  senderRole?: string;
  text: string;
  attachmentUrl?: string;
  attachmentType?: 'image' | 'file';
  attachmentName?: string;
  mentions?: string[];
}): Promise<void> {
  const id = `msg_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const msg: GamingChannelMessage = {
    id,
    serverId: params.serverId,
    channelId: params.channelId,
    senderUid: params.senderUid,
    senderName: params.senderName.slice(0, 60),
    senderAvatar: (params.senderAvatar || '').slice(0, 2000),
    senderRole: params.senderRole || 'member',
    text: params.text.trim().slice(0, 4000),
    attachmentUrl: params.attachmentUrl ? params.attachmentUrl.slice(0, 2000) : undefined,
    attachmentType: params.attachmentType,
    attachmentName: params.attachmentName,
    mentions: params.mentions || [],
    reactions: {},
    createdAtMs: Date.now(),
  };
  try {
    await setDoc(doc(db, 'gaming_servers', params.serverId, 'channels', params.channelId, 'messages', id), msg);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_servers/${params.serverId}/channels/${params.channelId}/messages/${id}`);
  }
}

export async function toggleChannelMessageReaction(params: {
  serverId: string;
  channelId: string;
  messageId: string;
  emoji: string;
  uid: string;
}): Promise<void> {
  const refDoc = doc(
    db,
    'gaming_servers',
    params.serverId,
    'channels',
    params.channelId,
    'messages',
    params.messageId
  );
  try {
    const snap = await getDoc(refDoc);
    if (!snap.exists()) return;
    const msg = snap.data() as GamingChannelMessage;
    const reactions = { ...(msg.reactions || {}) };
    const existing = new Set(reactions[params.emoji] || []);
    if (existing.has(params.uid)) existing.delete(params.uid);
    else existing.add(params.uid);
    reactions[params.emoji] = Array.from(existing);
    await updateDoc(refDoc, { reactions });
  } catch {
    // non-fatal reaction toggle
  }
}

export async function setVoiceChannelPresence(params: {
  serverId: string;
  channelId: string;
  uid: string;
  username: string;
  avatarUrl?: string;
  joined: boolean;
  muted: boolean;
}): Promise<void> {
  const chRef = doc(db, 'gaming_servers', params.serverId, 'channels', params.channelId);
  try {
    const snap = await getDoc(chRef);
    if (!snap.exists()) return;
    const ch = snap.data() as GamingServerChannel;
    const next = { ...(ch.voiceParticipants || {}) };
    if (!params.joined) {
      delete next[params.uid];
    } else {
      next[params.uid] = {
        uid: params.uid,
        username: params.username.slice(0, 60),
        avatarUrl: (params.avatarUrl || '').slice(0, 2000),
        muted: params.muted,
        joinedAtMs: next[params.uid]?.joinedAtMs || Date.now(),
      };
    }
    await updateDoc(chRef, { voiceParticipants: next });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_servers/${params.serverId}/channels/${params.channelId}`);
  }
}

// === 5. SOCIAL FEED (POSTS & COMMENTS) ===
export function subscribeGamingPosts(callback: (posts: GamingPost[]) => void): () => void {
  const q = query(collection(db, 'gaming_posts'), orderBy('createdAtMs', 'desc'));
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => d.data() as GamingPost)),
    () => callback([])
  );
}

export async function createGamingPost(params: {
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  communityId?: string;
  communityName?: string;
  postType: GamingPost['postType'];
  content: string;
  imageUrl?: string;
  achievementMeta?: GamingPost['achievementMeta'];
  mentions?: string[];
}): Promise<GamingPost> {
  const id = `gp_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const post: GamingPost = {
    id,
    authorUid: params.authorUid,
    authorName: params.authorName.slice(0, 60),
    authorAvatar: (params.authorAvatar || '').slice(0, 2000),
    communityId: params.communityId || '',
    communityName: params.communityName || '',
    postType: params.postType,
    content: params.content.trim().slice(0, 3000),
    imageUrl: params.imageUrl ? params.imageUrl.slice(0, 65000) : '',
    achievementMeta: params.achievementMeta,
    mentions: params.mentions || [],
    likesCount: 0,
    likedByUids: {},
    reactions: {},
    commentsCount: 0,
    createdAtMs: Date.now(),
  };
  try {
    await setDoc(doc(db, 'gaming_posts', id), post);
    return post;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_posts/${id}`);
  }
}

export async function toggleLikeGamingPost(postId: string, uid: string, actorName: string): Promise<void> {
  const pRef = doc(db, 'gaming_posts', postId);
  try {
    const snap = await getDoc(pRef);
    if (!snap.exists()) return;
    const post = snap.data() as GamingPost;
    const liked = { ...(post.likedByUids || {}) };
    let count = Number(post.likesCount || 0);
    if (liked[uid]) {
      delete liked[uid];
      count = Math.max(0, count - 1);
    } else {
      liked[uid] = true;
      count += 1;
      if (post.authorUid !== uid) {
        void createGamingNotification({
          recipientUid: post.authorUid,
          type: 'like',
          title: 'Post Liked',
          body: `${actorName} liked your gaming update.`,
          actorUid: uid,
          actorName,
          linkId: postId,
        });
      }
    }
    await updateDoc(pRef, { likedByUids: liked, likesCount: count });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_posts/${postId}`);
  }
}

export function subscribePostComments(
  postId: string,
  callback: (comments: GamingComment[]) => void
): () => void {
  if (!postId) {
    callback([]);
    return () => {};
  }
  const q = query(collection(db, 'gaming_posts', postId, 'comments'), orderBy('createdAtMs', 'asc'));
  return onSnapshot(
    q,
    (snap) => callback(snap.docs.map((d) => d.data() as GamingComment)),
    () => callback([])
  );
}

export async function addGamingComment(params: {
  postId: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
}): Promise<void> {
  const id = `gc_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const c: GamingComment = {
    id,
    postId: params.postId,
    authorUid: params.authorUid,
    authorName: params.authorName.slice(0, 60),
    authorAvatar: (params.authorAvatar || '').slice(0, 2000),
    content: params.content.trim().slice(0, 1500),
    createdAtMs: Date.now(),
  };
  try {
    await setDoc(doc(db, 'gaming_posts', params.postId, 'comments', id), c);
    const pSnap = await getDoc(doc(db, 'gaming_posts', params.postId));
    if (pSnap.exists()) {
      const p = pSnap.data() as GamingPost;
      await updateDoc(doc(db, 'gaming_posts', params.postId), {
        commentsCount: Number(p.commentsCount || 0) + 1,
      });
      if (p.authorUid !== params.authorUid) {
        void createGamingNotification({
          recipientUid: p.authorUid,
          type: 'comment',
          title: 'New Comment',
          body: `${params.authorName} commented on your post.`,
          actorUid: params.authorUid,
          actorName: params.authorName,
          linkId: params.postId,
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_posts/${params.postId}/comments/${id}`);
  }
}

// === 6. REPORTS, BLOCKING/MUTING & NOTIFICATIONS ===
export async function submitGamingReport(params: {
  targetType: GamingReport['targetType'];
  targetId: string;
  targetTitle?: string;
  targetOwnerUid?: string;
  reason: string;
  details?: string;
  reportedByUid: string;
  reportedByName: string;
}): Promise<void> {
  const id = `rep_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const report: GamingReport = {
    id,
    targetType: params.targetType,
    targetId: params.targetId,
    targetTitle: params.targetTitle || '',
    targetOwnerUid: params.targetOwnerUid || '',
    reason: params.reason.trim().slice(0, 300),
    details: (params.details || '').slice(0, 600),
    reportedByUid: params.reportedByUid,
    reportedByName: params.reportedByName.slice(0, 60),
    status: 'open',
    createdAtMs: Date.now(),
  };
  try {
    await setDoc(doc(db, 'gaming_reports', id), report);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `gaming_reports/${id}`);
  }
}

export function subscribeGamingReports(
  uid: string,
  isAdmin: boolean,
  callback: (reports: GamingReport[]) => void
): () => void {
  const q = isAdmin
    ? query(collection(db, 'gaming_reports'), orderBy('createdAtMs', 'desc'))
    : query(collection(db, 'gaming_reports'), where('reportedByUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingReport)
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
      );
    },
    () => callback([])
  );
}

export function subscribeMyBlockMute(
  uid: string,
  callback: (record: GamingUserBlockMute) => void
): () => void {
  if (!uid) {
    callback({ uid: '', blockedUids: [], mutedUids: [], updatedAtMs: 0 });
    return () => {};
  }
  return onSnapshot(
    doc(db, 'gaming_mutes_blocks', uid),
    (snap) => {
      if (snap.exists()) {
        callback(snap.data() as GamingUserBlockMute);
      } else {
        callback({ uid, blockedUids: [], mutedUids: [], updatedAtMs: 0 });
      }
    },
    () => callback({ uid, blockedUids: [], mutedUids: [], updatedAtMs: 0 })
  );
}

export async function toggleBlockOrMuteGamingUser(
  uid: string,
  targetUid: string,
  kind: 'block' | 'mute'
): Promise<void> {
  if (!uid || !targetUid || uid === targetUid) return;
  const refDoc = doc(db, 'gaming_mutes_blocks', uid);
  try {
    const snap = await getDoc(refDoc);
    const cur: GamingUserBlockMute = snap.exists()
      ? (snap.data() as GamingUserBlockMute)
      : { uid, blockedUids: [], mutedUids: [], updatedAtMs: Date.now() };
    const arr = kind === 'block' ? new Set(cur.blockedUids || []) : new Set(cur.mutedUids || []);
    if (arr.has(targetUid)) arr.delete(targetUid);
    else arr.add(targetUid);
    const next: GamingUserBlockMute = {
      uid,
      blockedUids: kind === 'block' ? Array.from(arr) : cur.blockedUids || [],
      mutedUids: kind === 'mute' ? Array.from(arr) : cur.mutedUids || [],
      updatedAtMs: Date.now(),
    };
    await setDoc(refDoc, next);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `gaming_mutes_blocks/${uid}`);
  }
}

export async function createGamingNotification(params: {
  recipientUid: string;
  type: GamingNotification['type'];
  title: string;
  body: string;
  actorUid?: string;
  actorName?: string;
  linkTab?: string;
  linkId?: string;
}): Promise<void> {
  if (!params.recipientUid) return;
  const id = `gn_${Date.now()}_${makeCode(4).toLowerCase()}`;
  const notif: GamingNotification = {
    id,
    recipientUid: params.recipientUid,
    type: params.type,
    title: params.title.slice(0, 120),
    body: params.body.slice(0, 300),
    actorUid: params.actorUid,
    actorName: params.actorName,
    linkTab: params.linkTab,
    linkId: params.linkId,
    read: false,
    createdAtMs: Date.now(),
  };
  try {
    await setDoc(doc(db, 'gaming_notifications', id), notif);
  } catch {
    // non-fatal notification failure
  }
}

export function subscribeMyNotifications(
  uid: string,
  callback: (notifications: GamingNotification[]) => void
): () => void {
  if (!uid) {
    callback([]);
    return () => {};
  }
  const q = query(collection(db, 'gaming_notifications'), where('recipientUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs
          .map((d) => d.data() as GamingNotification)
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
          .slice(0, 40)
      );
    },
    () => callback([])
  );
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'gaming_notifications', notifId), { read: true });
  } catch {
    // ignore
  }
}

// === 7. ADMIN MODERATION ACTIONS ===
export async function adminToggleFeatureEntity(
  col: 'gaming_communities' | 'gaming_teams' | 'gaming_servers',
  id: string,
  featured: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, col, id), { featured, updatedAtMs: Date.now() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${col}/${id}`);
  }
}

export async function adminSuspendEntity(
  col: 'gaming_communities' | 'gaming_teams' | 'gaming_servers' | 'gaming_profiles',
  id: string,
  suspended: boolean,
  reason = ''
): Promise<void> {
  try {
    const payload: Record<string, unknown> = { suspended, updatedAtMs: Date.now() };
    if (col === 'gaming_communities') payload.suspensionReason = reason;
    await updateDoc(doc(db, col, id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${col}/${id}`);
  }
}

export async function adminDeleteCommunityEntity(
  col: 'gaming_communities' | 'gaming_teams' | 'gaming_servers' | 'gaming_posts',
  id: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, col, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${col}/${id}`);
  }
}

export async function adminResolveGamingReport(
  reportId: string,
  status: 'reviewed' | 'resolved' | 'dismissed',
  resolvedByUid: string,
  resolutionNote: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'gaming_reports', reportId), {
      status,
      resolvedByUid,
      resolutionNote: resolutionNote.slice(0, 300),
      resolvedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `gaming_reports/${reportId}`);
  }
}
