import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Maximize2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

export interface MarketplaceImageSliderProps {
  images: string[];
  alt: string;
  variant?: 'card' | 'detail';
  activeIndex?: number;
  onIndexChange?: (idx: number) => void;
  onCardClick?: () => void;
  enableFullscreen?: boolean;
  topLeftOverlay?: React.ReactNode;
  fullOverlay?: React.ReactNode;
  aspectClassName?: string;
}

export const MarketplaceImageSlider: React.FC<MarketplaceImageSliderProps> = ({
  images,
  alt,
  variant = 'card',
  activeIndex: controlledIndex,
  onIndexChange,
  onCardClick,
  enableFullscreen = variant === 'detail',
  topLeftOverlay,
  fullOverlay,
  aspectClassName = 'aspect-square',
}) => {
  const cleanImages = useMemo(
    () => (Array.isArray(images) ? images.map((s) => String(s || '').trim()).filter(Boolean) : []),
    [images]
  );

  const [internalIndex, setInternalIndex] = useState(0);
  const currentIndex = Math.min(
    Math.max(0, controlledIndex !== undefined ? controlledIndex : internalIndex),
    Math.max(0, cleanImages.length - 1)
  );

  const setIndex = useCallback(
    (next: number) => {
      const total = cleanImages.length;
      if (total <= 1) {
        if (onIndexChange) onIndexChange(0);
        else setInternalIndex(0);
        return;
      }
      const wrapped = ((next % total) + total) % total;
      if (onIndexChange) onIndexChange(wrapped);
      else setInternalIndex(wrapped);
    },
    [cleanImages.length, onIndexChange]
  );

  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number; swiping: boolean } | null>(null);
  const didSwipeRef = useRef(false);

  // Fullscreen & pinch-to-zoom state
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const pinchRef = useRef<{
    initialDistance: number;
    initialScale: number;
    panStartX: number;
    panStartY: number;
    touchStartX: number;
    touchStartY: number;
    swipeStartX: number;
    lastTapAt: number;
  }>({
    initialDistance: 0,
    initialScale: 1,
    panStartX: 0,
    panStartY: 0,
    touchStartX: 0,
    touchStartY: 0,
    swipeStartX: 0,
    lastTapAt: 0,
  });

  // Reset slide & failures when image array identity changes meaningfully
  useEffect(() => {
    setFailedUrls({});
    if (controlledIndex === undefined) setInternalIndex(0);
  }, [cleanImages.length, alt, controlledIndex]);

  // Preload adjacent slides cleanly in detail view for instant swiping
  useEffect(() => {
    if (typeof Image === 'undefined' || cleanImages.length <= 1) return;
    const prevIdx = (currentIndex - 1 + cleanImages.length) % cleanImages.length;
    const nextIdx = (currentIndex + 1) % cleanImages.length;
    [cleanImages[prevIdx], cleanImages[nextIdx]].forEach((src) => {
      if (!src || failedUrls[src]) return;
      const preload = new Image();
      preload.referrerPolicy = 'no-referrer';
      preload.src = src;
    });
  }, [cleanImages, currentIndex, failedUrls]);

  // Reset zoom whenever lightbox opens/closes or slide changes
  const resetZoom = useCallback(() => {
    setZoomScale(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetZoom();
  }, [currentIndex, lightboxOpen, resetZoom]);

  // Keyboard navigation in detail / lightbox
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      else if (e.key === 'ArrowLeft') setIndex(currentIndex - 1);
      else if (e.key === 'ArrowRight') setIndex(currentIndex + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentIndex, lightboxOpen, setIndex]);

  const handleTrackTouchStart = (e: React.TouchEvent) => {
    if (cleanImages.length <= 1 || e.touches.length !== 1) return;
    didSwipeRef.current = false;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      swiping: false,
    };
  };

  const handleTrackTouchMove = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    if (!start || e.touches.length !== 1 || cleanImages.length <= 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!start.swiping) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        start.swiping = true;
      } else if (Math.abs(dy) > 14) {
        touchStartRef.current = null;
        return;
      }
    }
    if (start.swiping) {
      didSwipeRef.current = true;
      setDragOffsetPx(Math.max(-140, Math.min(140, dx)));
    }
  };

  const handleTrackTouchEnd = () => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (start?.swiping && Math.abs(dragOffsetPx) >= 34) {
      if (dragOffsetPx < 0) setIndex(currentIndex + 1);
      else setIndex(currentIndex - 1);
    }
    setDragOffsetPx(0);
    window.setTimeout(() => {
      didSwipeRef.current = false;
    }, 60);
  };

  const handleMainClick = () => {
    if (didSwipeRef.current) return;
    if (variant === 'card') {
      onCardClick?.();
    } else if (enableFullscreen && cleanImages.length > 0 && !failedUrls[cleanImages[currentIndex]]) {
      setLightboxOpen(true);
    }
  };

  // Pinch-to-zoom handlers inside lightbox
  const getTouchDistance = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

  const handleLightboxTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      pinchRef.current.initialDistance = getTouchDistance(e.touches[0], e.touches[1]);
      pinchRef.current.initialScale = zoomScale;
      return;
    }
    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - pinchRef.current.lastTapAt < 280) {
        if (zoomScale > 1.05) resetZoom();
        else setZoomScale(2.2);
        pinchRef.current.lastTapAt = 0;
        return;
      }
      pinchRef.current.lastTapAt = now;
      pinchRef.current.touchStartX = e.touches[0].clientX;
      pinchRef.current.touchStartY = e.touches[0].clientY;
      pinchRef.current.panStartX = pan.x;
      pinchRef.current.panStartY = pan.y;
      pinchRef.current.swipeStartX = e.touches[0].clientX;
    }
  };

  const handleLightboxTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchRef.current.initialDistance > 0) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const nextScale = Math.max(1, Math.min(4, pinchRef.current.initialScale * (dist / pinchRef.current.initialDistance)));
      setZoomScale(nextScale);
      if (nextScale <= 1.02) setPan({ x: 0, y: 0 });
      return;
    }
    if (e.touches.length === 1 && zoomScale > 1.05) {
      const dx = e.touches[0].clientX - pinchRef.current.touchStartX;
      const dy = e.touches[0].clientY - pinchRef.current.touchStartY;
      setPan({
        x: Math.max(-280, Math.min(280, pinchRef.current.panStartX + dx)),
        y: Math.max(-280, Math.min(280, pinchRef.current.panStartY + dy)),
      });
    }
  };

  const handleLightboxTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length === 0 && zoomScale <= 1.05 && cleanImages.length > 1) {
      const changed = e.changedTouches[0];
      if (changed) {
        const dx = changed.clientX - pinchRef.current.swipeStartX;
        if (Math.abs(dx) > 48) {
          if (dx < 0) setIndex(currentIndex + 1);
          else setIndex(currentIndex - 1);
        }
      }
    }
    if (e.touches.length < 2) {
      pinchRef.current.initialDistance = 0;
    }
  };

  const totalImages = cleanImages.length;
  const activeSrc = cleanImages[currentIndex] || '';
  const isDetail = variant === 'detail';

  return (
    <div className={isDetail ? 'space-y-3' : 'relative w-full'}>
      <div
        className={`group/slider relative ${aspectClassName} w-full overflow-hidden ${
          isDetail
            ? 'rounded-2xl border border-slate-200/80 bg-white dark:border-[#24323B] dark:bg-[#111B21]'
            : 'bg-[#FAFAFA] dark:bg-[#0B141A]'
        }`}
        onTouchStart={handleTrackTouchStart}
        onTouchMove={handleTrackTouchMove}
        onTouchEnd={handleTrackTouchEnd}
      >
        {totalImages === 0 ? (
          <div
            onClick={handleMainClick}
            className="flex h-full w-full cursor-pointer flex-col items-center justify-center bg-gradient-to-br from-orange-50 to-slate-100 p-4 text-center dark:from-[#F85606]/10 dark:to-[#0B141A]"
          >
            <span className="text-3xl font-extrabold tracking-tight text-[#F85606]/65">
              {alt.slice(0, 2).toUpperCase() || 'NX'}
            </span>
          </div>
        ) : (
          <div
            onClick={handleMainClick}
            className={`flex h-full w-full touch-pan-y ${
              isDetail && enableFullscreen && !failedUrls[activeSrc] ? 'cursor-zoom-in' : 'cursor-pointer'
            } ${dragOffsetPx === 0 ? 'transition-transform duration-300 ease-out' : ''}`}
            style={{
              transform: `translate3d(calc(${-currentIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
            }}
          >
            {cleanImages.map((src, idx) => (
              <div key={`${src.slice(0, 32)}_${idx}`} className="h-full w-full shrink-0">
                {!failedUrls[src] ? (
                  <img
                    src={src}
                    alt={`${alt} (${idx + 1}/${totalImages})`}
                    loading={idx <= 1 ? 'eager' : 'lazy'}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedUrls((prev) => ({ ...prev, [src]: true }))}
                    className={`h-full w-full object-cover ${
                      variant === 'card' ? 'transition-transform duration-300 group-hover:scale-105' : ''
                    }`}
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-slate-100 p-4 text-center text-slate-400 dark:bg-[#0B141A] dark:text-slate-500">
                    <ImageOff className={isDetail ? 'h-8 w-8' : 'h-6 w-6'} />
                    <span className="text-[10px] font-semibold">Image unavailable</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {topLeftOverlay}
        {fullOverlay}

        {/* Previous / Next Navigation Arrows */}
        {totalImages > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous product image"
              onClick={(e) => {
                e.stopPropagation();
                setIndex(currentIndex - 1);
              }}
              className={`absolute left-1.5 top-1/2 z-10 flex -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/70 ${
                isDetail
                  ? 'h-9 w-9 opacity-90 shadow-md'
                  : 'h-6 w-6 opacity-85 sm:opacity-0 sm:group-hover/slider:opacity-100'
              }`}
            >
              <ChevronLeft className={isDetail ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
            </button>
            <button
              type="button"
              aria-label="Next product image"
              onClick={(e) => {
                e.stopPropagation();
                setIndex(currentIndex + 1);
              }}
              className={`absolute right-1.5 top-1/2 z-10 flex -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:bg-black/70 ${
                isDetail
                  ? 'h-9 w-9 opacity-90 shadow-md'
                  : 'h-6 w-6 opacity-85 sm:opacity-0 sm:group-hover/slider:opacity-100'
              }`}
            >
              <ChevronRight className={isDetail ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
            </button>
          </>
        )}

        {/* Pagination Dots + Counter Badge */}
        {totalImages > 1 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex items-center justify-between px-2">
            <span className="rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm tabular-nums">
              {currentIndex + 1}/{totalImages}
            </span>
            <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-black/35 px-2 py-1 backdrop-blur-sm">
              {cleanImages.slice(0, 12).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`View image ${idx + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIndex(idx);
                  }}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === currentIndex ? 'w-3.5 bg-[#F85606]' : 'w-1.5 bg-white/70 hover:bg-white'
                  }`}
                />
              ))}
            </div>
            {isDetail && enableFullscreen && !failedUrls[activeSrc] ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxOpen(true);
                }}
                className="pointer-events-auto inline-flex items-center gap-1 rounded-lg bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm hover:bg-black/80"
              >
                <Maximize2 className="h-3 w-3" /> Full View
              </button>
            ) : (
              <span className="w-4" />
            )}
          </div>
        )}

        {totalImages === 1 && isDetail && enableFullscreen && !failedUrls[activeSrc] && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxOpen(true);
            }}
            className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1 rounded-xl bg-black/65 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-sm hover:bg-black/80"
          >
            <ZoomIn className="h-3.5 w-3.5" /> Zoom
          </button>
        )}
      </div>

      {/* Thumbnail Strip in Detail View */}
      {isDetail && totalImages > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {cleanImages.map((src, i) => (
            <button
              key={`${src.slice(0, 24)}_${i}`}
              type="button"
              onClick={() => setIndex(i)}
              className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                i === currentIndex
                  ? 'border-[#F85606] ring-2 ring-[#F85606]/25'
                  : 'border-slate-200/70 opacity-75 hover:opacity-100 dark:border-[#24323B]'
              }`}
            >
              {!failedUrls[src] ? (
                <img
                  src={src}
                  alt={`${alt} thumbnail ${i + 1}`}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedUrls((prev) => ({ ...prev, [src]: true }))}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-slate-100 dark:bg-[#0B141A]">
                  <ImageOff className="h-4 w-4 text-slate-400" />
                </div>
              )}
              {i === 0 && (
                <span className="absolute bottom-0 inset-x-0 bg-[#F85606]/90 text-center text-[8.5px] font-bold uppercase text-white">
                  Main
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Fullscreen Lightbox Viewer with Pinch-to-Zoom & Controls */}
      {enableFullscreen && lightboxOpen && activeSrc && (
        <div
          className="fixed inset-0 z-[140] flex flex-col bg-black/95 select-none"
          onClick={() => setLightboxOpen(false)}
        >
          {/* Top toolbar */}
          <div
            className="flex items-center justify-between gap-2 px-4 py-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
              <span>
                {currentIndex + 1} / {totalImages}
              </span>
              <span className="hidden text-white/60 sm:inline">•</span>
              <span className="hidden max-w-xs truncate text-white/85 sm:inline">{alt}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => {
                  const next = Math.max(1, Number((zoomScale - 0.5).toFixed(2)));
                  setZoomScale(next);
                  if (next <= 1.02) setPan({ x: 0, y: 0 });
                }}
                className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="min-w-[44px] text-center text-xs font-bold tabular-nums">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoomScale((z) => Math.min(4, Number((z + 0.5).toFixed(2))))}
                className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              {zoomScale > 1.05 && (
                <button
                  type="button"
                  aria-label="Reset zoom"
                  onClick={resetZoom}
                  className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                aria-label="Close full-screen viewer"
                onClick={() => setLightboxOpen(false)}
                className="ml-1 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Center Canvas */}
          <div
            className="relative flex flex-1 items-center justify-center overflow-hidden px-4"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={() => {
              if (zoomScale > 1.05) resetZoom();
              else setZoomScale(2.2);
            }}
            onTouchStart={handleLightboxTouchStart}
            onTouchMove={handleLightboxTouchMove}
            onTouchEnd={handleLightboxTouchEnd}
          >
            {totalImages > 1 && (
              <button
                type="button"
                aria-label="Previous image"
                onClick={() => setIndex(currentIndex - 1)}
                className="absolute left-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            <img
              src={activeSrc}
              alt={`${alt} full view ${currentIndex + 1}`}
              referrerPolicy="no-referrer"
              className="max-h-[76vh] max-w-[92vw] rounded-xl object-contain transition-transform duration-150"
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoomScale})`,
              }}
            />
            {totalImages > 1 && (
              <button
                type="button"
                aria-label="Next image"
                onClick={() => setIndex(currentIndex + 1)}
                className="absolute right-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>

          <p className="pb-1 text-center text-[11px] text-white/60">
            Swipe or use arrows to browse • Pinch or double-tap to zoom
          </p>

          {/* Bottom thumbnails inside lightbox */}
          {totalImages > 1 && (
            <div
              className="flex justify-center gap-2 overflow-x-auto px-4 pb-4 pt-2"
              onClick={(e) => e.stopPropagation()}
            >
              {cleanImages.map((src, i) => (
                <button
                  key={`${src.slice(0, 20)}_lb_${i}`}
                  type="button"
                  onClick={() => setIndex(i)}
                  className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2 transition ${
                    i === currentIndex ? 'border-[#F85606]' : 'border-white/20 opacity-60 hover:opacity-100'
                  }`}
                >
                  <img
                    src={src}
                    alt={`View ${i + 1}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
