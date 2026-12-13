import { useCallback, useRef, type PointerEvent } from 'react';

const CLOSE_PX = 90;
const FLING_PX_PER_MS = 0.5;

/** Lets a finger pull a bottom sheet down by its top edge, and closes it when let go far enough. */
export function useSheetDrag(close: () => void) {
  const drag = useRef<{
    id: number;
    startY: number;
    lastY: number;
    at: number;
    speed: number;
  } | null>(null);

  const sheetOf = (event: PointerEvent<HTMLElement>) =>
    event.currentTarget.closest<HTMLElement>('.modal');

  const onPointerDown = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    if ((event.target as Element).closest('button, a, input')) return;
    // On desktop widths the same dialog is centred and has no grabber to pull.
    const grabber = sheetOf(event)?.querySelector('.modal-grabber');
    if (!grabber || getComputedStyle(grabber).display === 'none') return;
    drag.current = {
      id: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      at: event.timeStamp,
      speed: 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);

  const onPointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    const sheet = sheetOf(event);
    if (!current || current.id !== event.pointerId || !sheet) return;
    const elapsed = event.timeStamp - current.at;
    if (elapsed > 0) current.speed = (event.clientY - current.lastY) / elapsed;
    current.lastY = event.clientY;
    current.at = event.timeStamp;
    sheet.dataset.dragging = '';
    sheet.style.translate = `0 ${String(Math.max(0, event.clientY - current.startY))}px`;
  }, []);

  const end = useCallback(
    (event: PointerEvent<HTMLElement>, cancelled: boolean) => {
      const current = drag.current;
      const sheet = sheetOf(event);
      drag.current = null;
      if (!current || !sheet) return;
      delete sheet.dataset.dragging;
      const distance = current.lastY - current.startY;
      if (!cancelled && distance > 0 && (distance > CLOSE_PX || current.speed > FLING_PX_PER_MS)) {
        // The closing animation carries on from where the finger left it.
        close();
      } else {
        sheet.style.translate = '';
      }
    },
    [close],
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, false),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, true),
  };
}
