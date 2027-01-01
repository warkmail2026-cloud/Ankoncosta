import scene1OrderImg from '../../assets/images/nexus_story_1_order_1798707483182.jpg';
import scene2PackImg from '../../assets/images/nexus_story_2_pack_1798707484591.jpg';
import scene3PickupImg from '../../assets/images/nexus_story_3_pickup_1798707485895.jpg';
import scene4TransitImg from '../../assets/images/nexus_story_4_transit_1798707486371.jpg';
import scene5DeliverImg from '../../assets/images/nexus_story_5_deliver_1798707485956.jpg';

export interface DeliveryStoryScene {
  id: string;
  stepNumber: number;
  shortLabel: string;
  title: string;
  caption: string;
  imageUrl: string;
  durationMs: number;
}

export const NEXUS_DELIVERY_SCENES: DeliveryStoryScene[] = [
  {
    id: 'order',
    stepNumber: 1,
    shortLabel: 'Order',
    title: 'Customer Places an Order',
    caption: 'Browse verified stores, pick your item, and confirm checkout in seconds.',
    imageUrl: scene1OrderImg,
    durationMs: 3200,
  },
  {
    id: 'pack',
    stepNumber: 2,
    shortLabel: 'Pack',
    title: 'Seller Packs the Parcel',
    caption: 'Your seller inspects, seals, and labels the parcel with a unique order code.',
    imageUrl: scene2PackImg,
    durationMs: 3200,
  },
  {
    id: 'pickup',
    stepNumber: 3,
    shortLabel: 'Pickup',
    title: 'Courier Receives the Parcel',
    caption: 'An authorized courier scans the QR waybill and picks up from the seller.',
    imageUrl: scene3PickupImg,
    durationMs: 3200,
  },
  {
    id: 'transit',
    stepNumber: 4,
    shortLabel: 'Transit',
    title: 'Parcel on the Move',
    caption: 'Track every dispatch milestone from pickup hub to your local delivery zone.',
    imageUrl: scene4TransitImg,
    durationMs: 3200,
  },
  {
    id: 'deliver',
    stepNumber: 5,
    shortLabel: 'Delivered',
    title: 'Delivered to Your Doorstep',
    caption: 'Receive your verified parcel with safe handover and easy return protection.',
    imageUrl: scene5DeliverImg,
    durationMs: 3600,
  },
];

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Lightweight Web Audio harmonic chime — plays only when the user explicitly toggles sound ON.
 * Zero external audio files needed, negligible memory footprint on Android 4GB RAM devices.
 */
export function playStoryChime(variant: 'open' | 'step' | 'complete'): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs =
      variant === 'open'
        ? [392.0, 523.25, 659.25]
        : variant === 'complete'
          ? [523.25, 659.25, 783.99, 1046.5]
          : [440.0, 554.37];

    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.085);
      gain.gain.setValueAtTime(0.0001, now + i * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.045, now + i * 0.085 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.085 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.085);
      osc.stop(now + i * 0.085 + 0.45);
    });
  } catch {
    // Never interrupt animation flow if audio is blocked
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
