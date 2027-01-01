import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  UserFeedbackRecord,
  UserFeedbackStatus,
  UserFeedbackType,
} from '../types';

export async function submitUserFeedback(params: {
  uid: string;
  userName: string;
  userHandle: string;
  userEmail?: string;
  type: UserFeedbackType;
  subject: string;
  message: string;
}): Promise<string> {
  const id = `fb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  const payload: Record<string, unknown> = {
    id,
    uid: params.uid,
    userName: (params.userName || 'User').trim().slice(0, 80) || 'User',
    userHandle: (params.userHandle || '').trim().slice(0, 60),
    type: params.type,
    subject: params.subject.trim().slice(0, 120),
    message: params.message.trim().slice(0, 2000),
    status: 'pending',
    createdAtMs: now,
    updatedAtMs: now,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.userEmail && params.userEmail.trim()) {
    payload.userEmail = params.userEmail.trim().slice(0, 120);
  }
  await setDoc(doc(db, 'user_feedback', id), payload);
  return id;
}

export function subscribeMyFeedback(
  uid: string | undefined,
  onData: (items: UserFeedbackRecord[]) => void
): () => void {
  if (!uid) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'user_feedback'), where('uid', '==', uid)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as UserFeedbackRecord)
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(list);
    },
    () => onData([])
  );
}

export function subscribeAllFeedbackForAdmin(
  onData: (items: UserFeedbackRecord[]) => void
): () => void {
  return onSnapshot(
    collection(db, 'user_feedback'),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as UserFeedbackRecord)
        .sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
      onData(list);
    },
    () => onData([])
  );
}

export async function replyAndUpdateFeedbackStatus(params: {
  feedbackId: string;
  status: UserFeedbackStatus;
  adminReply?: string;
  repliedByEmail?: string;
}): Promise<void> {
  const now = Date.now();
  const patch: Record<string, unknown> = {
    status: params.status,
    updatedAtMs: now,
    updatedAt: serverTimestamp(),
  };
  const trimmedReply = (params.adminReply || '').trim().slice(0, 1500);
  if (trimmedReply) {
    patch.adminReply = trimmedReply;
    patch.repliedAtMs = now;
    if (params.repliedByEmail) {
      patch.repliedByEmail = params.repliedByEmail.trim().slice(0, 120);
    }
  }
  await updateDoc(doc(db, 'user_feedback', params.feedbackId), patch);
}

export async function deleteFeedbackRecord(feedbackId: string): Promise<void> {
  await deleteDoc(doc(db, 'user_feedback', feedbackId));
}
