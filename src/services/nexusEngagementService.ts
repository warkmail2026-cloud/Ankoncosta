import { auth, db } from '../firebase';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';

export interface NexusVibeStatus {
  emoji: string;
  label: string;
  color: string;
  updatedAtMs: number;
}

export interface MysteryBoxReward {
  id: string;
  title: string;
  type: 'xp' | 'theme' | 'badge' | 'coin';
  amount: number;
  icon: string;
}

export interface AnonymousConfession {
  id: string;
  text: string;
  mood: string;
  createdAtMs: number;
  likesCount: number;
}

const VIBE_KEY_PREFIX = 'nx_vibe_status_v1_';
const SPIN_KEY_PREFIX = 'nx_last_spin_v1_';

export function saveUserVibeStatus(uid: string, vibe: NexusVibeStatus): void {
  try {
    localStorage.setItem(`${VIBE_KEY_PREFIX}${uid}`, JSON.stringify(vibe));
  } catch {
    // ignore
  }
}

export function loadUserVibeStatus(uid: string): NexusVibeStatus {
  try {
    const raw = localStorage.getItem(`${VIBE_KEY_PREFIX}${uid}`);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return { emoji: '🎧', label: 'Listening to Music', color: '#25D366', updatedAtMs: Date.now() };
}

export async function generateAiOfflineMoodNotification(userName: string, lastVibe: string): Promise<{ title: string; body: string }> {
  const safeName = userName.trim() || 'Friend';
  const safeVibe = lastVibe.trim() || 'Active';
  const fallbacks = [
    { title: `Hey ${safeName}! 👋`, body: `Your NEXUS AI noticed you've been away. Your virtual pet misses you and your vibe (${safeVibe}) is waiting!` },
    { title: `Spark up your chat, ${safeName}! ✨`, body: `Friends are active in Groups and Discover. Spin your Daily Mystery Box now!` },
    { title: `NEXUS AI Check-in 🤖`, body: `Feeling creative today? Try the new AI Roast & Fortune bot or jump into a party game!` },
  ];
  return fallbacks[Math.floor(Math.random() * fallbacks.length)];
}
