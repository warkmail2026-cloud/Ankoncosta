import QRCode from 'qrcode';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { apiFetch } from './apiClient';
import {
  AdminQrCodeRecord,
  AdminQrCodeType,
  Community,
  ResolvedQrResult,
} from '../types';
import { fetchPublicUserProfileFull } from './discoverService';

export interface ParsedQrToken {
  token: string;
  prefix: 'u' | 'op' | 'c' | 'cq' | 'nx';
  primaryId: string;
  version?: number;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;

export function buildUserQrToken(uid: string, version?: number): string {
  if (typeof version === 'number' && Number.isInteger(version) && version >= 1) {
    return `u:${uid}:v${version}`;
  }
  return `u:${uid}`;
}

export function buildAdminQrToken(type: AdminQrCodeType, qrId: string): string {
  if (type === 'official_profile') return `op:${qrId}`;
  if (type === 'community') return `cq:${qrId}`;
  return `nx:${qrId}`;
}

export function buildCommunityQrToken(communityId: string): string {
  return `c:${communityId}`;
}

export function buildQrLinkForToken(token: string, origin?: string): string {
  const baseOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://nexuschatx.app');
  return `${baseOrigin}/?nxqr=${encodeURIComponent(token)}`;
}

export function parseQrRawInput(rawInput: string): ParsedQrToken | null {
  const raw = String(rawInput || '').trim();
  if (!raw || raw.length > 512) return null;

  const extractProfileUidFromUrl = (parsed: URL): string | null => {
    const queryKeys = ['profile', 'uid', 'user', 'userId', 'profileId'];
    for (const key of queryKeys) {
      const val = parsed.searchParams.get(key)?.trim();
      if (val && SAFE_ID_RE.test(val)) return val;
    }
    const segs = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s).trim())
      .filter(Boolean);
    if (segs.length >= 2) {
      const head = segs[segs.length - 2].toLowerCase();
      const tail = segs[segs.length - 1];
      if ((head === 'profile' || head === 'u' || head === 'user') && SAFE_ID_RE.test(tail)) {
        return tail;
      }
    }
    return null;
  };

  let token = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const qp = parsed.searchParams.get('nxqr');
      if (qp && qp.trim()) {
        token = qp.trim();
      } else {
        const directUid = extractProfileUidFromUrl(parsed);
        if (!directUid) return null;
        token = `u:${directUid}`;
      }
    } catch {
      return null;
    }
  } else if (/^(?:nxqr|nexus):\/\//i.test(raw)) {
    const stripped = raw.replace(/^(?:nxqr|nexus):\/\//i, '').trim().replace(/^\/+/, '');
    const slashParts = stripped.split('/').filter(Boolean);
    if (
      slashParts.length === 2 &&
      ['profile', 'u', 'user'].includes(slashParts[0].toLowerCase()) &&
      SAFE_ID_RE.test(slashParts[1])
    ) {
      token = `u:${slashParts[1]}`;
    } else {
      token = stripped;
    }
  } else if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const jsonObj = JSON.parse(raw) as Record<string, unknown>;
      const candidate = [jsonObj.uid, jsonObj.profileId, jsonObj.userId]
        .find((v): v is string => typeof v === 'string' && SAFE_ID_RE.test(v.trim()));
      if (!candidate) return null;
      token = `u:${candidate.trim()}`;
    } catch {
      return null;
    }
  }

  if (!/^[a-zA-Z0-9_:\-]{4,200}$/.test(token)) return null;
  const parts = token.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const [rawPrefix, primaryId, thirdPart] = parts;
  const normalizedPrefix =
    rawPrefix === 'profile' || rawPrefix === 'user' || rawPrefix === 'uid'
      ? 'u'
      : rawPrefix;
  if (!SAFE_ID_RE.test(primaryId)) return null;

  let version: number | undefined;
  if (parts.length === 3) {
    if (normalizedPrefix !== 'u' || !/^v[0-9]{1,6}$/.test(thirdPart || '')) return null;
    version = Number(thirdPart.slice(1));
  }

  if (
    normalizedPrefix === 'u' ||
    normalizedPrefix === 'op' ||
    normalizedPrefix === 'c' ||
    normalizedPrefix === 'cq' ||
    normalizedPrefix === 'nx'
  ) {
    return {
      token:
        normalizedPrefix === rawPrefix
          ? token
          : `u:${primaryId}${version ? `:v${version}` : ''}`,
      prefix: normalizedPrefix,
      primaryId,
      version,
    };
  }
  return null;
}

export async function generateQrDataUrl(text: string, width = 320): Promise<string> {
  return QRCode.toDataURL(text, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0B141A',
      light: '#FFFFFF',
    },
  });
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function renderBrandedQrPngDataUrl(params: {
  qrValue: string;
  title: string;
  subtitle: string;
  avatarUrl?: string;
  avatarColor?: string;
  badgeLabel?: string;
}): Promise<string> {
  const qrImgSrc = await generateQrDataUrl(params.qrValue, 440);
  const canvas = document.createElement('canvas');
  const w = 720;
  const h = 920;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return qrImgSrc;

  // Dark background matching NEXUS CHAT X
  ctx.fillStyle = '#0B141A';
  ctx.fillRect(0, 0, w, h);

  // Card surface
  const cardX = 48;
  const cardY = 48;
  const cardW = w - 96;
  const cardH = h - 96;
  ctx.fillStyle = '#111B21';
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 36);
  ctx.fill();
  ctx.strokeStyle = '#2A3942';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Accent header strip
  ctx.fillStyle = '#00A884';
  ctx.beginPath();
  ctx.roundRect(cardX + 36, cardY + 34, 150, 32, 16);
  ctx.fill();
  ctx.fillStyle = '#0B141A';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(params.badgeLabel || 'NEXUS QR CONNECT', cardX + 111, cardY + 55);

  // Avatar circle
  const avatarCenterX = w / 2;
  const avatarCenterY = cardY + 132;
  const avatarRadius = 46;
  const avatarImg = await loadImage(params.avatarUrl || '');
  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCenterX, avatarCenterY, avatarRadius, 0, Math.PI * 2);
  ctx.clip();
  if (avatarImg) {
    ctx.drawImage(
      avatarImg,
      avatarCenterX - avatarRadius,
      avatarCenterY - avatarRadius,
      avatarRadius * 2,
      avatarRadius * 2
    );
  } else {
    ctx.fillStyle = params.avatarColor || '#00A884';
    ctx.fillRect(
      avatarCenterX - avatarRadius,
      avatarCenterY - avatarRadius,
      avatarRadius * 2,
      avatarRadius * 2
    );
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const initial = (params.title || 'N').trim().charAt(0).toUpperCase();
    ctx.fillText(initial, avatarCenterX, avatarCenterY + 2);
  }
  ctx.restore();

  ctx.strokeStyle = '#25D366';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(avatarCenterX, avatarCenterY, avatarRadius + 3, 0, Math.PI * 2);
  ctx.stroke();

  // Name & handle
  ctx.fillStyle = '#E9EDEF';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(params.title.slice(0, 32), w / 2, cardY + 220);

  ctx.fillStyle = '#8696A0';
  ctx.font = '19px sans-serif';
  ctx.fillText(params.subtitle.slice(0, 44), w / 2, cardY + 252);

  // High-contrast QR container
  const qrBoxSize = 448;
  const qrBoxX = (w - qrBoxSize) / 2;
  const qrBoxY = cardY + 286;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 28);
  ctx.fill();

  const qrImg = await loadImage(qrImgSrc);
  if (qrImg) {
    ctx.drawImage(qrImg, qrBoxX + 18, qrBoxY + 18, qrBoxSize - 36, qrBoxSize - 36);
  }

  // Footer instructions
  ctx.fillStyle = '#25D366';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('NEXUS CHAT X', w / 2, cardY + 772);
  ctx.fillStyle = '#8696A0';
  ctx.font = '15px sans-serif';
  ctx.fillText('Scan with Nexus QR Scanner to connect securely', w / 2, cardY + 798);

  return canvas.toDataURL('image/png');
}

export async function dataUrlToPngFile(dataUrl: string, fileName: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], fileName, { type: 'image/png' });
}

export async function resolveScannedQr(params: {
  raw: string;
  currentUid: string;
  blockedUids: Set<string>;
  blockedByPeerUids: Set<string>;
  communities?: Community[];
}): Promise<ResolvedQrResult> {
  const parsed = parseQrRawInput(params.raw);
  if (!parsed) {
    throw new Error('This QR code does not contain a valid user profile ID.');
  }

  if (parsed.prefix === 'u' && parsed.primaryId === params.currentUid) {
    throw new Error('You cannot scan your own QR code.');
  }

  const apiRes = await apiFetch('/api/qr/resolve', {
    method: 'POST',
    withAuth: true,
    timeoutMs: 15_000,
    body: JSON.stringify({ raw: parsed.token }),
  });

  const payload = (await apiRes.json().catch(() => ({}))) as Partial<ResolvedQrResult> & {
    error?: unknown;
  };
  if (!apiRes.ok || !payload.valid) {
    const rawErr =
      typeof payload.error === 'string' && !payload.error.trim().startsWith('{')
        ? payload.error.trim()
        : '';
    throw new Error(rawErr || 'This QR code does not contain a valid user profile ID.');
  }

  if (payload.kind === 'profile' || payload.kind === 'official_profile') {
    const targetUid = payload.targetId || '';
    if (!targetUid) throw new Error('Profile identifier missing.');
    if (targetUid === params.currentUid) {
      throw new Error('You cannot scan your own QR code.');
    }
    if (params.blockedUids.has(targetUid) || params.blockedByPeerUids.has(targetUid)) {
      throw new Error('Profile interaction is restricted due to blocked-user privacy settings.');
    }

    const prof = await fetchPublicUserProfileFull(targetUid);
    if (!prof) {
      throw new Error('Public profile is unavailable or has been removed.');
    }
    if (prof.suspended) {
      throw new Error('This account is currently suspended.');
    }

    return {
      valid: true,
      kind: payload.kind,
      targetId: targetUid,
      qrId: payload.qrId,
      title: prof.fullName || payload.title || 'Nexus User',
      subtitle: payload.subtitle || prof.username,
      badgeLabel: payload.badgeLabel,
      verified: Boolean(prof.verified || payload.verified),
      accountPrivacy: prof.accountPrivacy,
      profile: prof,
    };
  }

  if (payload.kind === 'community') {
    const communityId = payload.targetId || '';
    let community = (params.communities || []).find((c) => c.id === communityId);
    if (!community && communityId) {
      const snap = await getDoc(doc(db, 'communities', communityId)).catch(() => null);
      if (snap && snap.exists()) {
        const d = snap.data();
        community = {
          id: snap.id,
          name: String(d.name || payload.title || 'Community'),
          description: String(d.description || ''),
          avatarColor: String(d.avatarColor || d.iconColor || '#00A884'),
          isJoined: Array.isArray(d.memberIds) && d.memberIds.includes(params.currentUid),
          membersCount: Number(d.membersCount) || 0,
          createdAt: String(d.createdAtText || 'Recently'),
          inviteLink: String(d.inviteLink || `https://chatwithfriend.app/join/${snap.id}`),
          createdBy: typeof d.createdBy === 'string' ? d.createdBy : undefined,
          memberIds: Array.isArray(d.memberIds) ? d.memberIds.map(String) : [],
          adminIds: Array.isArray(d.adminIds) ? d.adminIds.map(String) : [],
          isPublic: d.isPublic !== false,
          category: typeof d.category === 'string' ? d.category : 'General',
          coverUrl: typeof d.coverUrl === 'string' ? d.coverUrl : undefined,
          suspended: Boolean(d.suspended),
          groups: Array.isArray(d.groups) ? (d.groups as Community['groups']) : [],
        };
      }
    }

    return {
      valid: true,
      kind: 'community',
      targetId: communityId,
      qrId: payload.qrId,
      title: community?.name || payload.title || 'Community',
      subtitle: community?.description || payload.subtitle || '',
      badgeLabel: payload.badgeLabel || 'Community QR',
      verified: true,
      community,
    };
  }

  return {
    valid: true,
    kind: 'official_nexus',
    targetId: payload.targetId || 'nexus_official',
    qrId: payload.qrId,
    title: payload.title || 'Official NEXUS CHAT X',
    subtitle: payload.subtitle || 'Verified Official Platform QR',
    badgeLabel: payload.badgeLabel || 'Official NEXUS',
    verified: true,
  };
}

// ===== ADMIN QR MANAGEMENT =====
export function subscribeAdminQrCodes(
  onData: (records: AdminQrCodeRecord[]) => void
): () => void {
  const path = 'qr_codes';
  const q = query(collection(db, path), orderBy('createdAtMs', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      const list: AdminQrCodeRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          type:
            data.type === 'official_profile' || data.type === 'community'
              ? data.type
              : 'official_nexus',
          targetId: String(data.targetId || ''),
          title: String(data.title || ''),
          subtitle: typeof data.subtitle === 'string' ? data.subtitle : '',
          badgeLabel: typeof data.badgeLabel === 'string' ? data.badgeLabel : '',
          active: data.active !== false,
          createdByUid: String(data.createdByUid || ''),
          createdAtMs: Number(data.createdAtMs) || 0,
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        console.warn('Admin QR listener notice:', e instanceof Error ? e.message : e);
      }
    }
  );
}

export async function createAdminQrCode(params: {
  type: AdminQrCodeType;
  targetId: string;
  title: string;
  subtitle?: string;
  badgeLabel?: string;
  adminUid: string;
}): Promise<AdminQrCodeRecord> {
  const qrId = `qr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    id: qrId,
    type: params.type,
    targetId: params.targetId.trim().slice(0, 128),
    title: params.title.trim().slice(0, 80),
    active: true,
    createdByUid: params.adminUid,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.subtitle?.trim()) {
    payload.subtitle = params.subtitle.trim().slice(0, 160);
  }
  if (params.badgeLabel?.trim()) {
    payload.badgeLabel = params.badgeLabel.trim().slice(0, 40);
  }

  const path = `qr_codes/${qrId}`;
  try {
    await setDoc(doc(db, 'qr_codes', qrId), payload);
    return {
      id: qrId,
      type: params.type,
      targetId: String(payload.targetId),
      title: String(payload.title),
      subtitle: typeof payload.subtitle === 'string' ? payload.subtitle : undefined,
      badgeLabel: typeof payload.badgeLabel === 'string' ? payload.badgeLabel : undefined,
      active: true,
      createdByUid: params.adminUid,
      createdAtMs: nowMs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleAdminQrCodeActive(qrId: string, active: boolean): Promise<void> {
  const path = `qr_codes/${qrId}`;
  try {
    await updateDoc(doc(db, 'qr_codes', qrId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdminQrCode(qrId: string): Promise<void> {
  const path = `qr_codes/${qrId}`;
  try {
    await deleteDoc(doc(db, 'qr_codes', qrId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
