import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface PortalDropdownProps {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  className?: string;
  role?: string;
  align?: 'right' | 'left';
  gap?: number;
  stopClickPropagation?: boolean;
  children: React.ReactNode;
}

interface FloatingCoords {
  top?: number;
  bottom?: number;
  right?: number;
  left?: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export const PortalDropdown: React.FC<PortalDropdownProps> = ({
  open,
  onClose,
  anchorRef,
  className = '',
  role = 'menu',
  align = 'right',
  gap = 6,
  stopClickPropagation = true,
  children,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const prevOpenRef = useRef<boolean>(open);
  const openedAtRef = useRef<number>(open ? performance.now() : 0);
  const lastTabAtRef = useRef<number>(0);
  const outsideGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
    cleanupTimer: number | null;
  } | null>(null);

  if (open && !prevOpenRef.current) {
    openedAtRef.current = performance.now();
    if (outsideGestureRef.current?.cleanupTimer) {
      window.clearTimeout(outsideGestureRef.current.cleanupTimer);
    }
    outsideGestureRef.current = null;
  }
  prevOpenRef.current = open;

  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const [coords, setCoords] = useState<FloatingCoords | null>(null);

  useEffect(() => {
    if (open) {
      if (!openedAtRef.current) {
        openedAtRef.current = performance.now();
      }
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) {
      setCoords(null);
      return;
    }
    const root = document.documentElement;
    const motionOff =
      root.getAttribute('data-nx-motion') === 'off' ||
      root.getAttribute('data-nx-p-ease') === 'off' ||
      root.getAttribute('data-cwf-anim-off') === 'true' ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (motionOff) {
      setClosing(false);
      setRendered(false);
      setCoords(null);
      return;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
      setCoords(null);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  const updatePosition = React.useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    const vv = window.visualViewport;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;
    const margin = 8;

    const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - gap - margin);
    const measuredHeight = menuRef.current?.offsetHeight || 240;

    const shouldFlipUp = spaceBelow < Math.min(measuredHeight, 180) && spaceAbove > spaceBelow;
    const placement: 'bottom' | 'top' = shouldFlipUp ? 'top' : 'bottom';
    const availableHeight = placement === 'top' ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(Math.round(vh * 0.72), Math.floor(availableHeight)));

    let nextCoords: FloatingCoords;
    if (align === 'left') {
      const clampedLeft = Math.max(margin, Math.min(rect.left, vw - 224 - margin));
      nextCoords = {
        left: clampedLeft,
        ...(placement === 'bottom'
          ? { top: Math.max(margin, rect.bottom + gap) }
          : { bottom: Math.max(margin, vh - rect.top + gap) }),
        maxHeight,
        placement,
      };
    } else {
      const rightOffset = Math.max(margin, vw - rect.right);
      const clampedRight = Math.min(rightOffset, Math.max(margin, vw - 160));
      nextCoords = {
        right: clampedRight,
        ...(placement === 'bottom'
          ? { top: Math.max(margin, rect.bottom + gap) }
          : { bottom: Math.max(margin, vh - rect.top + gap) }),
        maxHeight,
        placement,
      };
    }

    setCoords((prev) => {
      if (
        prev &&
        prev.top === nextCoords.top &&
        prev.bottom === nextCoords.bottom &&
        prev.left === nextCoords.left &&
        prev.right === nextCoords.right &&
        prev.maxHeight === nextCoords.maxHeight &&
        prev.placement === nextCoords.placement
      ) {
        return prev;
      }
      return nextCoords;
    });
  }, [anchorRef, align, gap]);

  useLayoutEffect(() => {
    if (!rendered) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);

    const handleResize = () => updatePosition();
    const handleScroll = (e: Event) => {
      // Do not recompute anchor coordinates when scrolling inside the dropdown menu itself
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.visualViewport?.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('scroll', handleResize);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('scroll', handleResize);
    };
  }, [rendered, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const clearGesture = () => {
      if (outsideGestureRef.current?.cleanupTimer) {
        window.clearTimeout(outsideGestureRef.current.cleanupTimer);
      }
      outsideGestureRef.current = null;
    };

    const isInsideAnchorOrMenu = (e: Event): boolean => {
      const menuEl = menuRef.current;
      const anchorEl = anchorRef.current;
      if (typeof e.composedPath === 'function') {
        const path = e.composedPath();
        for (const node of path) {
          if (menuEl && node === menuEl) return true;
          if (anchorEl && node === anchorEl) return true;
          if (node instanceof Element && node.getAttribute('data-portal-dropdown') === 'true') {
            return true;
          }
        }
      }
      const target = e.target;
      if (!(target instanceof Node)) return false;
      if (menuEl && menuEl.contains(target)) return true;
      if (anchorEl && anchorEl.contains(target)) return true;
      if (target instanceof Element && target.closest('[data-portal-dropdown="true"]')) return true;
      return false;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') {
        clearGesture();
        return;
      }
      // Ignore synthetic/trailing pointerdown right as the menu opens
      if (performance.now() - openedAtRef.current < 220) {
        clearGesture();
        return;
      }
      if (isInsideAnchorOrMenu(e)) {
        clearGesture();
        return;
      }
      clearGesture();
      outsideGestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        cleanupTimer: null,
      };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const cur = outsideGestureRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY) > 10) {
        // User is scrolling or dragging — never treat this gesture as an outside tap
        cur.moved = true;
      }
    };

    const handlePointerCancel = (e: PointerEvent) => {
      const cur = outsideGestureRef.current;
      if (cur && e.pointerId === cur.pointerId) {
        clearGesture();
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const cur = outsideGestureRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (
        cur.moved ||
        Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY) > 10 ||
        performance.now() - openedAtRef.current < 220 ||
        isInsideAnchorOrMenu(e)
      ) {
        clearGesture();
        return;
      }
      // Keep gesture valid briefly until the matching click fires, then clear so stale state cannot linger
      cur.cleanupTimer = window.setTimeout(() => {
        clearGesture();
      }, 150);
    };

    const handleClickCapture = (e: MouseEvent) => {
      if (performance.now() - openedAtRef.current < 220) {
        clearGesture();
        return;
      }
      if (isInsideAnchorOrMenu(e)) {
        clearGesture();
        return;
      }
      const cur = outsideGestureRef.current;
      if (cur?.moved) {
        clearGesture();
        return;
      }
      // Allow deliberate outside clicks (mouse/touch gesture or direct synthetic/keyboard click outside)
      const isDirectOutsideClick = cur !== null || e.detail === 0 || (e.clientX !== 0 || e.clientY !== 0);
      clearGesture();
      if (isDirectOutsideClick) {
        onCloseRef.current();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (performance.now() - openedAtRef.current < 240) return;
      // Only close on focus change triggered by keyboard Tab navigation outside the menu
      if (performance.now() - lastTabAtRef.current > 180) return;
      const target = e.target;
      if (!target || target === document.body || target === document.documentElement) return;
      if (isInsideAnchorOrMenu(e)) return;
      onCloseRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        lastTabAtRef.current = performance.now();
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('pointermove', handlePointerMove, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('pointercancel', handlePointerCancel, true);
    document.addEventListener('click', handleClickCapture, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      clearGesture();
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('pointermove', handlePointerMove, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('pointercancel', handlePointerCancel, true);
      document.removeEventListener('click', handleClickCapture, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, anchorRef]);

  if (!rendered || typeof document === 'undefined') return null;

  const originClass =
    coords?.placement === 'top'
      ? align === 'left'
        ? 'origin-bottom-left'
        : 'origin-bottom-right'
      : align === 'left'
        ? 'origin-top-left'
        : 'origin-top-right';

  return createPortal(
    <div
      ref={menuRef}
      role={role}
      data-portal-dropdown="true"
      data-no-ripple="true"
      data-no-sink="true"
      onClick={stopClickPropagation ? (e) => e.stopPropagation() : undefined}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        zIndex: 9999,
        top: coords?.top,
        bottom: coords?.bottom,
        right: coords?.right,
        left: coords?.left,
        maxHeight: coords?.maxHeight,
        maxWidth: 'calc(100vw - 16px)',
        visibility: coords ? 'visible' : 'hidden',
      }}
      className={`${closing ? 'animate-menu-scale-out' : 'animate-menu-scale'} ${originClass} overflow-y-auto ${className}`}
    >
      {children}
    </div>,
    document.body
  );
};
