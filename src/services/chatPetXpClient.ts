import { auth } from '../firebase';
import { resolveApiUrl } from './apiClient';
import type { EvaluateChatMessageXpResult, PetLevelState } from './petProgressionService';
import type { PetXpProfileRecord, PetXpTransactionRecord, VirtualPetSpecies } from '../types';

export interface ChatPetXpAwardedDetail {
  chatId: string;
  messageId: string;
  evaluated: EvaluateChatMessageXpResult;
  profile: PetXpProfileRecord;
  levelState: PetLevelState;
  transaction: PetXpTransactionRecord | null;
}

export async function recordChatPetXpNonBlocking(params: {
  messageId: string;
  chatId: string;
  isGroup: boolean;
  senderUid: string;
  recipientUid?: string;
  messageType: string;
  text: string;
  replyToSenderId?: string;
  senderName?: string;
  petName?: string;
  species?: VirtualPetSpecies;
}): Promise<void> {
  try {
    if (!params.messageId || !params.chatId || !params.senderUid) return;
    if (params.messageId.startsWith('sched_')) return;
    if (!params.isGroup && (!params.recipientUid || params.recipientUid === params.senderUid)) return;
    const user = auth.currentUser;
    if (!user || user.uid !== params.senderUid) return;

    const token = await user.getIdToken();
    const res = await fetch(resolveApiUrl('/api/pet-xp/record-message'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messageId: params.messageId,
        chatId: params.chatId,
        isGroup: params.isGroup,
        recipientUid: params.recipientUid,
        messageType: params.messageType,
        text: params.text,
        replyToSenderId: params.replyToSenderId,
        senderName: params.senderName,
        petName: params.petName,
        species: params.species,
      }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      ok?: boolean;
      evaluated?: EvaluateChatMessageXpResult;
      profile?: PetXpProfileRecord;
      levelState?: PetLevelState;
      transaction?: PetXpTransactionRecord | null;
    };
    if (data?.ok && data.evaluated && data.profile && data.levelState && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<ChatPetXpAwardedDetail>('nexus:pet-xp-awarded', {
          detail: {
            chatId: params.chatId,
            messageId: params.messageId,
            evaluated: data.evaluated,
            profile: data.profile,
            levelState: data.levelState,
            transaction: data.transaction || null,
          },
        })
      );
    }
  } catch {
    // Non-blocking: chat send succeeds regardless of XP backend latency
  }
}

export async function revokeDeletedMessagePetXpNonBlocking(params: {
  chatId: string;
  messageId: string;
}): Promise<void> {
  try {
    const user = auth.currentUser;
    if (!user || !params.messageId) return;
    const token = await user.getIdToken();
    const res = await fetch(resolveApiUrl('/api/pet-xp/revoke-message'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      ok?: boolean;
      revoked?: boolean;
      profile?: PetXpProfileRecord | null;
      levelState?: PetLevelState;
    };
    if (data?.ok && data.revoked && data.profile && data.levelState && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('nexus:pet-xp-revoked', {
          detail: {
            chatId: params.chatId,
            messageId: params.messageId,
            profile: data.profile,
            levelState: data.levelState,
          },
        })
      );
    }
  } catch {
    // Non-blocking
  }
}

export function subscribeChatPetXpAwarded(
  handler: (detail: ChatPetXpAwardedDetail) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<ChatPetXpAwardedDetail>;
    if (custom.detail) handler(custom.detail);
  };
  window.addEventListener('nexus:pet-xp-awarded', listener as EventListener);
  return () => window.removeEventListener('nexus:pet-xp-awarded', listener as EventListener);
}
