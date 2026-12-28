/**
 * Pure factory creating mouse and touch vertical resize handlers for ResponseViewer.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';

const RESPONSE_HEIGHT_STORAGE_KEY = 'airrest:response_editor_height';

/**
 * Parameters configuring vertical response-pane resize handlers.
 */
export interface ResponseResizeHandlerOptions {
  responseHeight: number;
  isResizingResponseRef: React.MutableRefObject<boolean>;
  startResponseYRef: React.MutableRefObject<number>;
  startResponseHeightRef: React.MutableRefObject<number>;
  setResponseHeight: React.Dispatch<React.SetStateAction<number>>;
}

/**
 * Creates mouse and touch drag-to-resize handlers with height clamping and localStorage persistence.
 *
 * @param options Live height state, drag refs, and state setter.
 * @return Mouse and touch drag initiator handlers.
 */
export function createResponseResizeHandlers({
  responseHeight,
  isResizingResponseRef,
  startResponseYRef,
  startResponseHeightRef,
  setResponseHeight,
}: ResponseResizeHandlerOptions) {
  const handleStartResponseResize = (clientY: number) => {
    isResizingResponseRef.current = true;
    startResponseYRef.current = clientY;
    startResponseHeightRef.current = responseHeight;

    const onMouseMove = (e: MouseEvent) => {
      if (!isResizingResponseRef.current) return;
      const deltaY = e.clientY - startResponseYRef.current;
      const newHeight = Math.max(160, Math.min(1000, startResponseHeightRef.current + deltaY));
      setResponseHeight(newHeight);
    };

    const onMouseUp = () => {
      if (!isResizingResponseRef.current) return;
      isResizingResponseRef.current = false;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
      try {
        setResponseHeight((curr) => {
          localStorage.setItem(RESPONSE_HEIGHT_STORAGE_KEY, String(curr));
          return curr;
        });
      } catch {
        // ignore storage errors
      }
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'row-resize';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleTouchStartResponseResize = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    const startY = touch.clientY;
    const startH = responseHeight;

    const onTouchMove = (ev: TouchEvent) => {
      const t = ev.touches[0];
      if (!t) return;
      const deltaY = t.clientY - startY;
      const newHeight = Math.max(160, Math.min(1000, startH + deltaY));
      setResponseHeight(newHeight);
    };

    const onTouchEnd = () => {
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      try {
        setResponseHeight((curr) => {
          localStorage.setItem(RESPONSE_HEIGHT_STORAGE_KEY, String(curr));
          return curr;
        });
      } catch {
        // ignore storage errors
      }
    };

    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
  };

  return {
    handleStartResponseResize,
    handleTouchStartResponseResize,
  };
}
