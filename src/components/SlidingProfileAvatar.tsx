import React, { useEffect, useState } from 'react';
import { Avatar3DProfile } from '../types';
import { subscribeUserAvatar3D } from '../services/expansionService';
import { Avatar } from './Avatar';
import { Avatar3DPreview } from './expansion/Avatar3DStudio';

interface SlidingProfileAvatarProps {
  uid?: string;
  name: string;
  src?: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  /** Disable subscription/alternation (e.g. blocked or hidden admin profile). */
  enabled?: boolean;
  /** Time each slide (photo / 3D avatar) stays visible in ms. */
  intervalMs?: number;
  className?: string;
}

const SIZE_PX: Record<NonNullable<SlidingProfileAvatarProps['size']>, number> = {
  xs: 32,
  sm: 40,
  md: 48,
  lg: 56,
  xl: 80,
};

/**
 * Displays a user's profile photo normally, and when the user has equipped a
 * 3D Avatar (expansion_avatars/{uid}), periodically slides between the real
 * profile photo and the 3D Avatar. Viewers can also tap to switch instantly.
 */
export const SlidingProfileAvatar: React.FC<SlidingProfileAvatarProps> = ({
  uid,
  name,
  src,
  color = '#00A884',
  size = 'xl',
  isOnline = false,
  enabled = true,
  intervalMs = 3800,
  className = '',
}) => {
  const [avatar3d, setAvatar3d] = useState<Avatar3DProfile | null>(null);
  const [show3d, setShow3d] = useState(false);

  useEffect(() => {
    setShow3d(false);
    if (!enabled || !uid) {
      setAvatar3d(null);
      return;
    }
    return subscribeUserAvatar3D(uid, (data) => {
      setAvatar3d(data);
    });
  }, [uid, enabled]);

  useEffect(() => {
    if (!enabled || !avatar3d) {
      setShow3d(false);
      return;
    }
    const timer = window.setInterval(() => {
      setShow3d((prev) => !prev);
    }, Math.max(2200, intervalMs));
    return () => window.clearInterval(timer);
  }, [enabled, avatar3d, intervalMs]);

  if (!enabled || !avatar3d) {
    return (
      <Avatar
        name={name}
        src={src}
        color={color}
        size={size}
        isOnline={isOnline}
        className={className}
      />
    );
  }

  const px = SIZE_PX[size];

  return (
    <button
      type="button"
      onClick={() => setShow3d((prev) => !prev)}
      title={show3d ? 'Tap to view profile photo' : 'Tap to view 3D avatar'}
      aria-label={show3d ? `${name} 3D avatar. Tap to view profile photo.` : `${name} profile photo. Tap to view 3D avatar.`}
      className={`relative inline-flex shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] ${className}`}
      style={{ width: px, height: px }}
    >
      <div className="relative w-full h-full rounded-full overflow-hidden">
        {/* Slide 1: Real profile photo */}
        <div
          className={`absolute inset-0 flex items-center justify-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            show3d ? '-translate-x-full' : 'translate-x-0'
          }`}
        >
          <Avatar name={name} src={src} color={color} size={size} isOnline={false} />
        </div>

        {/* Slide 2: Equipped 3D Avatar */}
        <div
          className={`absolute inset-0 flex items-center justify-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            show3d ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div style={{ width: px, height: px }} className="rounded-full overflow-hidden flex items-center justify-center">
            <Avatar3DPreview
              avatar={avatar3d}
              size={size === 'xl' ? 'md' : 'sm'}
              className="!rounded-full !border-0 !w-full !h-full"
            />
          </div>
        </div>
      </div>

      {/* Online dot stays fixed outside sliding mask */}
      {isOnline && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#25D366] border-2 border-[#111B21] z-20 pointer-events-none"
        >
          <span className="animate-online-pulse absolute inset-[-2px] rounded-full bg-[#25D366]/65 pointer-events-none" />
        </span>
      )}

      {/* Subtle two-slide indicator dots */}
      <span
        aria-hidden="true"
        className="absolute -bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#0B141A]/85 border border-white/15 z-20 pointer-events-none"
      >
        <span
          className={`h-1 rounded-full transition-all duration-300 ${
            !show3d ? 'w-2.5 bg-[#25D366]' : 'w-1 bg-white/40'
          }`}
        />
        <span
          className={`h-1 rounded-full transition-all duration-300 ${
            show3d ? 'w-2.5 bg-[#25D366]' : 'w-1 bg-white/40'
          }`}
        />
      </span>
    </button>
  );
};
