import { useCallback, useEffect, useRef } from 'react';

/**
 * Prevents trailing touch/click synthesis (e.g., lifting a finger after a mobile
 * long-press or Android WebView click synthesis) from immediately dismissing a
 * newly opened modal, context menu, or action-sheet backdrop.
 *
 * A backdrop tap only dismisses when:
 * 1) Enough time (`graceMs`) has elapsed since the overlay opened, AND
 * 2) The pointer gesture actually started (`onPointerDown`) directly on the
 *    backdrop element (`e.target === e.currentTarget`) after that grace window.
 */
export function useSafeBackdropDismiss(
  isOpen: boolean,
  onClose: () => void,
  graceMs = 320
) {
  const wasOpenRef = useRef<boolean>(isOpen);
  const openedAtRef = useRef<number>(isOpen ? Date.now() : 0);
  const backdropDownRef = useRef<boolean>(false);
  const downGestureRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  if (isOpen && !wasOpenRef.current) {
    openedAtRef.current = Date.now();
    backdropDownRef.current = false;
    downGestureRef.current = null;
  } else if (!isOpen && wasOpenRef.current) {
    backdropDownRef.current = false;
    downGestureRef.current = null;
  }
  wasOpenRef.current = isOpen;

  useEffect(() => {
    if (isOpen) {
      if (!openedAtRef.current) {
        openedAtRef.current = Date.now();
      }
      backdropDownRef.current = false;
      downGestureRef.current = null;
    } else {
      backdropDownRef.current = false;
      downGestureRef.current = null;
    }
  }, [isOpen]);

  const onBackdropPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      e.stopPropagation();
      if (e.button !== 0 && e.pointerType === 'mouse') {
        backdropDownRef.current = false;
        downGestureRef.current = null;
        return;
      }
      if (e.target !== e.currentTarget) {
        backdropDownRef.current = false;
        downGestureRef.current = null;
        return;
      }
      if (Date.now() - openedAtRef.current < graceMs) {
        backdropDownRef.current = false;
        downGestureRef.current = null;
        return;
      }
      backdropDownRef.current = true;
      downGestureRef.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        moved: false,
      };
    },
    [graceMs]
  );

  const onBackdropPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const cur = downGestureRef.current;
    if (!cur || e.pointerId !== cur.pointerId) return;
    if (Math.hypot(e.clientX - cur.x, e.clientY - cur.y) > 12) {
      cur.moved = true;
      backdropDownRef.current = false;
    }
  }, []);

  const onBackdropPointerCancel = useCallback(() => {
    backdropDownRef.current = false;
    downGestureRef.current = null;
  }, []);

  const onBackdropClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      if (e.target !== e.currentTarget) {
        backdropDownRef.current = false;
        downGestureRef.current = null;
        return;
      }
      if (Date.now() - openedAtRef.current < graceMs) {
        backdropDownRef.current = false;
        downGestureRef.current = null;
        return;
      }
      if (!backdropDownRef.current) {
        downGestureRef.current = null;
        return;
      }
      const cur = downGestureRef.current;
      backdropDownRef.current = false;
      downGestureRef.current = null;
      if (cur) {
        if (cur.moved) return;
        const hasCoords = e.clientX !== 0 || e.clientY !== 0;
        if (hasCoords && Math.hypot(e.clientX - cur.x, e.clientY - cur.y) > 14) {
          return;
        }
      }
      onCloseRef.current();
    },
    [graceMs]
  );

  const onBackdropContextMenu = useCallback((e: React.MouseEvent<HTMLElement>) => {
    // Only prevent browser context menu & bubbling on the backdrop; never close on
    // delayed mobile/Android WebView native contextmenu fired while finger is still holding.
    e.preventDefault();
    e.stopPropagation();
  }, []);

  return {
    openedAtRef,
    onBackdropPointerDown,
    onBackdropPointerMove,
    onBackdropPointerCancel,
    onBackdropClick,
    onBackdropContextMenu,
  };
}
