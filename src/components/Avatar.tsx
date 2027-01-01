import React, { useState } from 'react';
import { Users } from 'lucide-react';

interface AvatarProps {
  name: string;
  src?: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isGroup?: boolean;
  isOnline?: boolean;
  ring?: 'none' | 'unviewed' | 'viewed';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-8 h-8 text-xs',
  sm: 'w-10 h-10 text-sm',
  md: 'w-12 h-12 text-base',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-20 h-20 text-2xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  name,
  src,
  color = '#00A884',
  size = 'md',
  isGroup = false,
  isOnline = false,
  ring = 'none',
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const ringClass =
    ring === 'unviewed'
      ? 'p-[2.5px] ring-2 ring-[#25D366]'
      : ring === 'viewed'
        ? 'p-[2.5px] ring-2 ring-[#8696A0]/50'
        : '';

  return (
    <div className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${ringClass} ${className}`}>
      <div
        className={`${SIZE_CLASSES[size]} relative overflow-hidden rounded-full flex items-center justify-center font-semibold text-white select-none`}
        style={{ backgroundColor: src && !imgError ? 'transparent' : color }}
      >
        {src && !imgError ? (
          <img
            src={src}
            alt={name}
            referrerPolicy="no-referrer"
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgError(true)}
            className={`w-full h-full object-cover transition-opacity duration-200 ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        ) : isGroup ? (
          <Users className="w-1/2 h-1/2 text-white/95" />
        ) : (
          <span>{initials || '?'}</span>
        )}
      </div>

      {isOnline && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#25D366] border-2 border-[#111B21] dark:border-[#111B21]"
        >
          <span className="animate-online-pulse absolute inset-[-2px] rounded-full bg-[#25D366]/65 pointer-events-none" />
        </span>
      )}
    </div>
  );
};
