import React, { useEffect, useMemo, useState } from 'react';
import {
  AnimationPageScope,
  AppAnimationConfig,
  ChatIndividualAnimationItem,
  DEFAULT_CHAT_LIST_ANIMATION_CONFIG,
  DEFAULT_GLOBAL_ANIMATION_SLOTS,
  DEFAULT_PAGE_BACKGROUND,
  GlobalAnimationSlotKey,
  PageBackgroundConfig,
} from '../types';
import { publishMotionRuntime } from '../motion/MotionContext';
import { ANIMATION_SYSTEM_CONTROL } from '../config/animationControl';

interface DynamicAnimationLayerProps {
  config: AppAnimationConfig;
  activePage: AnimationPageScope;
}

const PARTICLE_SEEDS = [
  { x: '8%', y: '18%', size: 5, dx: '12px', delay: '0s' },
  { x: '22%', y: '72%', size: 4, dx: '-10px', delay: '0.8s' },
  { x: '36%', y: '34%', size: 6, dx: '16px', delay: '1.5s' },
  { x: '52%', y: '78%', size: 4, dx: '-14px', delay: '0.4s' },
  { x: '68%', y: '24%', size: 5, dx: '10px', delay: '1.2s' },
  { x: '82%', y: '62%', size: 6, dx: '-12px', delay: '0.6s' },
  { x: '91%', y: '14%', size: 4, dx: '-8px', delay: '1.9s' },
  { x: '14%', y: '48%', size: 3, dx: '14px', delay: '2.2s' },
  { x: '60%', y: '46%', size: 5, dx: '12px', delay: '1.1s' },
  { x: '76%', y: '86%', size: 4, dx: '-10px', delay: '0.3s' },
];

const FLOAT_OBJECTS = [
  { x: '12%', y: '20%', size: 64, dx: '22px', dy: '-18px', shape: 'rounded-2xl', delay: '0s' },
  { x: '78%', y: '18%', size: 78, dx: '-18px', dy: '22px', shape: 'rounded-full', delay: '1.1s' },
  { x: '68%', y: '74%', size: 56, dx: '14px', dy: '-24px', shape: 'rounded-3xl', delay: '0.5s' },
  { x: '20%', y: '76%', size: 70, dx: '-16px', dy: '-14px', shape: 'rounded-full', delay: '1.7s' },
];

function isSafeImageSrc(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  );
}

export const DynamicAnimationLayer: React.FC<DynamicAnimationLayerProps> = ({
  config,
  activePage,
}) => {
  useEffect(() => {
    publishMotionRuntime(config);
    const root = document.documentElement;
    const osReducedMotion =
      Boolean(config.respectReducedMotion || config.motionSystem?.respectReducedMotion) &&
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const masterEnabled = config.motionSystem ? config.motionSystem.masterEnabled : true;
    const animationsOff =
      !ANIMATION_SYSTEM_CONTROL.animationsEnabled ||
      !config.enabled ||
      !masterEnabled ||
      osReducedMotion;

    root.setAttribute('data-cwf-anim-off', animationsOff ? 'true' : 'false');
    root.classList.toggle('cwf-lightweight', Boolean(config.lightweightMode));

    const effectiveLogoAnim =
      !animationsOff && config.logo.enabled ? config.logo.style : 'none';
    root.setAttribute('data-cwf-logo-anim', effectiveLogoAnim);
    root.setAttribute('data-cwf-logo-pos', config.logo.position || 'left');
    root.style.setProperty('--cwf-logo-scale', String(config.logo.sizeScale || 1));
    root.style.setProperty('--cwf-logo-speed', String(config.logo.speed || 1));

    const nameAnim = config.appNameAnim;
    const effectiveNameAnim =
      !animationsOff && nameAnim?.enabled ? nameAnim.style : 'none';
    root.setAttribute('data-cwf-appname-anim', effectiveNameAnim);
    root.setAttribute('data-cwf-appname-dir', nameAnim?.direction || 'left');
    root.style.setProperty('--cwf-appname-speed', String(nameAnim?.speed || 1));

    const effectiveBtnAnim =
      !animationsOff && config.buttons.enabled ? config.buttons.style : 'none';
    root.setAttribute('data-cwf-btn-anim', effectiveBtnAnim);
    root.style.setProperty('--cwf-btn-dur', `${config.buttons.durationMs || 200}ms`);

    const effectivePageAnim =
      !animationsOff &&
      ANIMATION_SYSTEM_CONTROL.pageTransitionsEnabled &&
      config.pageTransition.enabled
        ? config.pageTransition.style
        : 'none';
    root.setAttribute('data-cwf-page-anim', effectivePageAnim);
    root.style.setProperty('--cwf-page-dur', `${config.pageTransition.durationMs || 260}ms`);

    const mult = Math.min(
      2,
      Math.max(0.5, Number(config.interactionControl?.globalSpeedMultiplier) || 1)
    );
    root.style.setProperty('--cwf-global-speed', String(mult));

    (Object.keys(DEFAULT_GLOBAL_ANIMATION_SLOTS) as GlobalAnimationSlotKey[]).forEach((slotKey) => {
      const slotCfg = config.globalAnimations?.[slotKey] || DEFAULT_GLOBAL_ANIMATION_SLOTS[slotKey];
      const activeStyle = !animationsOff && slotCfg.enabled ? slotCfg.style : 'none';
      const scaledDuration = Math.round(
        (slotCfg.durationMs || 220) / (Math.max(0.4, slotCfg.speed || 1) * mult)
      );
      root.setAttribute(`data-cwf-slot-${slotKey.toLowerCase()}`, activeStyle);
      root.style.setProperty(`--cwf-slot-${slotKey.toLowerCase()}-dur`, `${scaledDuration}ms`);
    });

    const loadCtrl = config.loadingControl;
    const loadingEnabled = !animationsOff && (loadCtrl ? loadCtrl.enabled !== false : true);
    root.setAttribute('data-cwf-loading-enabled', loadingEnabled ? 'true' : 'false');
    root.setAttribute('data-cwf-loader-style', loadCtrl?.loaderStyle || 'spinner');
    root.setAttribute(
      'data-cwf-skeleton-shimmer',
      !animationsOff && (loadCtrl ? loadCtrl.skeletonShimmer !== false : true) ? 'true' : 'false'
    );
    root.style.setProperty('--cwf-loading-accent', loadCtrl?.accentColor || '#25D366');
    const skelSpeed = Math.max(0.5, Number(loadCtrl?.skeletonSpeed) || 1) * mult;
    root.style.setProperty('--cwf-skeleton-dur', `${Math.round(1350 / skelSpeed)}ms`);

    const interCtrl = config.interactionControl;
    root.setAttribute(
      'data-cwf-ripples',
      !animationsOff && (interCtrl ? interCtrl.ripplesEnabled !== false : true) ? 'true' : 'false'
    );
    root.style.setProperty('--cwf-ripple-color', interCtrl?.rippleColor || '#25D366');
    const rippleDur = Math.round(
      (Number(interCtrl?.rippleDurationMs) || 420) / mult
    );
    root.style.setProperty('--cwf-ripple-dur', `${Math.max(150, rippleDur)}ms`);
    root.setAttribute(
      'data-cwf-icon-anim',
      !animationsOff && (interCtrl ? interCtrl.iconHoverEnabled !== false : true) ? 'true' : 'false'
    );
    root.setAttribute(
      'data-cwf-badge-anim',
      !animationsOff && (interCtrl ? interCtrl.badgePulseEnabled !== false : true) ? 'true' : 'false'
    );
    root.setAttribute(
      'data-cwf-like-anim',
      !animationsOff && (interCtrl ? interCtrl.likeHeartBurst !== false : true) ? 'true' : 'false'
    );
    root.setAttribute(
      'data-cwf-card-anim',
      !animationsOff && (interCtrl ? interCtrl.cardStaggerEnabled !== false : true) ? 'true' : 'false'
    );
    root.setAttribute(
      'data-cwf-msg-fx',
      !animationsOff && (interCtrl ? interCtrl.messageSendEffect !== false : true) ? 'true' : 'false'
    );

    // Individual WhatsApp-style chat list animations
    const chatAnim = config.chatListAnimations || DEFAULT_CHAT_LIST_ANIMATION_CONFIG;
    const chatAnimGlobalOn = !animationsOff && chatAnim.enabled;
    root.setAttribute('data-cwf-chat-anim-enabled', chatAnimGlobalOn ? 'true' : 'false');

    const applyChatAnimAttr = (attrKey: string, item?: ChatIndividualAnimationItem) => {
      const active = Boolean(chatAnimGlobalOn && item && item.enabled && item.style !== 'none');
      const effStyle = active && item ? item.style : 'none';
      const baseDur = item?.durationMs || 240;
      const speed = Math.max(0.25, item?.speed || 1) * mult;
      const scaledDur = Math.round(baseDur / speed);
      root.setAttribute(`data-cwf-chat-${attrKey}`, effStyle);
      root.style.setProperty(`--cwf-chat-${attrKey}-dur`, `${scaledDur}ms`);
      root.style.setProperty(`--cwf-chat-${attrKey}-speed`, String(speed));
      root.style.setProperty(`--cwf-chat-${attrKey}-intensity`, String(item?.intensity ?? 50));
    };

    applyChatAnimAttr('item-entrance', chatAnim.itemEntrance);
    applyChatAnimAttr('open', chatAnim.chatOpenTransition);
    applyChatAnimAttr('close', chatAnim.chatCloseTransition);
    applyChatAnimAttr('new-msg', chatAnim.newMessageArrival);
    applyChatAnimAttr('badge', chatAnim.unreadBadge);
    applyChatAnimAttr('online', chatAnim.onlineStatus);
    applyChatAnimAttr('avatar', chatAnim.profilePicTransition);
    applyChatAnimAttr('press', chatAnim.itemPress);
    applyChatAnimAttr('swipe', chatAnim.swipeAction);
    applyChatAnimAttr('preview', chatAnim.messagePreviewUpdate);
    applyChatAnimAttr('typing', chatAnim.typingIndicator);
    applyChatAnimAttr('scroll', chatAnim.scrollSheen);
  }, [config]);

  const activeBg: PageBackgroundConfig = useMemo(() => {
    const pageOverride =
      activePage !== 'global' ? config.pageBackgrounds?.[activePage] : undefined;
    const base = config.globalBackground || DEFAULT_PAGE_BACKGROUND;
    if (
      pageOverride &&
      (pageOverride.effect !== 'none' || pageOverride.imageUrl || pageOverride.gradientCss)
    ) {
      return pageOverride;
    }
    return base;
  }, [config.globalBackground, config.pageBackgrounds, activePage]);

  const hasImage = Boolean(activeBg.imageUrl && isSafeImageSrc(activeBg.imageUrl));
  const hasGradient = Boolean(activeBg.gradientCss && activeBg.gradientCss.trim());
  const masterMotionOn =
    ANIMATION_SYSTEM_CONTROL.animationsEnabled &&
    ANIMATION_SYSTEM_CONTROL.ambientEffectsEnabled &&
    config.enabled &&
    (config.motionSystem ? config.motionSystem.masterEnabled : true);
  const hasEffect = masterMotionOn && activeBg.effect !== 'none';
  const hasAnyBackground = hasImage || hasGradient || hasEffect;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-cwf-has-bg', hasAnyBackground ? 'true' : 'false');
    return () => {
      root.setAttribute('data-cwf-has-bg', 'false');
    };
  }, [hasAnyBackground]);

  const imageSrc = hasImage ? activeBg.imageUrl : '';
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageLoaded(false);
    setImageFailed(false);
  }, [imageSrc]);

  if (!hasAnyBackground) {
    return null;
  }

  const speedVal = Math.max(0.25, Math.min(3, activeBg.speed || 1));
  const opacityVal = Math.max(0.05, Math.min(1, activeBg.opacity ?? 0.35));
  const safeImageOpacity = Math.min(0.48, opacityVal);
  const intensityRatio = Math.max(0.1, Math.min(1, (activeBg.intensity ?? 50) / 100));
  const particleCount = config.lightweightMode
    ? Math.max(2, Math.round(4 * intensityRatio))
    : Math.max(3, Math.round(PARTICLE_SEEDS.length * intensityRatio));

  return (
    <div
      aria-hidden="true"
      style={{ '--cwf-bg-speed': String(speedVal) } as React.CSSProperties}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Uploaded Custom Background Image (async decode, non-blocking fade-in, safe opacity cap) */}
      {hasImage && !imageFailed && (
        <>
          <img
            src={imageSrc}
            alt=""
            decoding="async"
            loading="eager"
            fetchPriority="low"
            referrerPolicy="no-referrer"
            onLoad={() => setImageLoaded(true)}
            onError={() => setImageFailed(true)}
            className="absolute inset-0 w-full h-full object-cover transition-opacity duration-300"
            style={{
              opacity: imageLoaded ? safeImageOpacity : 0,
              filter: activeBg.blurPx > 0 ? `blur(${Math.min(24, activeBg.blurPx)}px)` : undefined,
              transform: activeBg.blurPx > 0 ? 'scale(1.06)' : undefined,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0B141A]/35 via-[#0B141A]/20 to-[#0B141A]/55" />
        </>
      )}

      {/* Custom Gradient Layer */}
      {hasGradient && (
        <div
          className={`absolute inset-0 ${
            activeBg.effect === 'gradient-wave' && masterMotionOn ? 'cwf-bg-gradient-wave' : ''
          }`}
          style={{
            background: activeBg.gradientCss,
            opacity: opacityVal * 0.75,
          }}
        />
      )}

      {/* Built-in Gradient Wave */}
      {hasEffect && activeBg.effect === 'gradient-wave' && !hasGradient && (
        <div
          className="cwf-bg-gradient-wave absolute -inset-12"
          style={{
            opacity: opacityVal * 0.75,
            background:
              'radial-gradient(circle at 20% 25%, rgba(37,211,102,0.28), transparent 50%), radial-gradient(circle at 80% 70%, rgba(0,168,132,0.24), transparent 55%)',
          }}
        />
      )}

      {/* Floating Orbs */}
      {hasEffect && activeBg.effect === 'floating-orbs' && (
        <>
          <div
            className="ambient-orb-primary absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#25D366]/25 blur-[70px]"
            style={{ opacity: opacityVal }}
          />
          <div
            className="ambient-orb-secondary absolute bottom-10 -right-24 w-72 h-72 rounded-full bg-[#53BDEB]/20 blur-[70px]"
            style={{ opacity: opacityVal }}
          />
          {!config.lightweightMode &&
            FLOAT_OBJECTS.map((obj, idx) => (
              <div
                key={idx}
                className={`cwf-bg-float-obj absolute border border-[#25D366]/20 bg-[#25D366]/10 ${obj.shape}`}
                style={
                  {
                    left: obj.x,
                    top: obj.y,
                    width: obj.size,
                    height: obj.size,
                    opacity: opacityVal * 0.75,
                    animationDelay: obj.delay,
                    '--o-dx': obj.dx,
                    '--o-dy': obj.dy,
                  } as React.CSSProperties
                }
              />
            ))}
        </>
      )}

      {/* Moving Particles or Stars */}
      {hasEffect && (activeBg.effect === 'particles' || activeBg.effect === 'stars') && (
        <>
          {PARTICLE_SEEDS.slice(0, particleCount).map((p, idx) => (
            <span
              key={idx}
              className={`cwf-bg-particle absolute rounded-full ${
                activeBg.effect === 'stars' ? 'bg-white' : 'bg-[#25D366]'
              }`}
              style={
                {
                  left: p.x,
                  top: p.y,
                  width: activeBg.effect === 'stars' ? Math.max(2, p.size - 1) : p.size + 2,
                  height: activeBg.effect === 'stars' ? Math.max(2, p.size - 1) : p.size + 2,
                  opacity: opacityVal,
                  animationDelay: p.delay,
                  '--p-dx': p.dx,
                } as React.CSSProperties
              }
            />
          ))}
        </>
      )}
    </div>
  );
};
