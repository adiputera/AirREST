/**
 * Desktop sidebar drag-to-resize and responsive viewport state hook.
 *
 * @author Yusuf F. Adiputera
 */

import React, { useEffect, useRef, useState } from 'react';

const SIDEBAR_WIDTH_STORAGE_KEY = 'airrest:sidebar_width';

/**
 * Options configuring `useSidebarResize`.
 */
export interface UseSidebarResizeOptions {
  defaultWidth: number;
  clampWidth: (width: number, winWidth?: number) => number;
}

/**
 * Manages desktop breakpoint detection, persisted sidebar width, and mouse/touch/keyboard resizing.
 *
 * @param options Default width and clamping helper supplied by the sidebar shell.
 * @return Responsive width state and resize event handlers.
 */
export function useSidebarResize({ defaultWidth, clampWidth }: UseSidebarResizeOptions) {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val)) return clampWidth(val);
      }
    } catch {
      // ignore storage errors
    }
    return defaultWidth;
  });

  const [isResizing, setIsResizing] = useState(false);
  const isResizingSidebarRef = useRef(false);
  const startSidebarXRef = useRef(0);
  const startSidebarWidthRef = useRef(defaultWidth);
  const latestSidebarWidthRef = useRef(sidebarWidth);
  latestSidebarWidthRef.current = sidebarWidth;

  useEffect(() => {
    const handleResize = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      if (desktop) {
        setSidebarWidth((curr) => clampWidth(curr, window.innerWidth));
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [clampWidth]);

  useEffect(() => {
    return () => {
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
    };
  }, []);

  const persistWidth = (width: number) => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
    } catch {
      // ignore storage errors
    }
  };

  const handleStartSidebarResize = (clientX: number) => {
    isResizingSidebarRef.current = true;
    startSidebarXRef.current = clientX;
    startSidebarWidthRef.current = latestSidebarWidthRef.current;
    setIsResizing(true);

    const onMouseMove = (e: MouseEvent) => {
      if (!isResizingSidebarRef.current) return;
      const deltaX = e.clientX - startSidebarXRef.current;
      const newWidth = clampWidth(startSidebarWidthRef.current + deltaX, window.innerWidth);
      latestSidebarWidthRef.current = newWidth;
      setSidebarWidth(newWidth);
    };

    const onMouseUp = () => {
      if (!isResizingSidebarRef.current) return;
      isResizingSidebarRef.current = false;
      setIsResizing(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
      persistWidth(latestSidebarWidthRef.current);
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleTouchStartSidebarResize = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    isResizingSidebarRef.current = true;
    startSidebarXRef.current = touch.clientX;
    startSidebarWidthRef.current = latestSidebarWidthRef.current;
    setIsResizing(true);

    const onTouchMove = (ev: TouchEvent) => {
      if (!isResizingSidebarRef.current) return;
      const moveTouch = ev.touches[0];
      if (!moveTouch) return;
      const deltaX = moveTouch.clientX - startSidebarXRef.current;
      const newWidth = clampWidth(startSidebarWidthRef.current + deltaX, window.innerWidth);
      latestSidebarWidthRef.current = newWidth;
      setSidebarWidth(newWidth);
    };

    const onTouchEnd = () => {
      if (!isResizingSidebarRef.current) return;
      isResizingSidebarRef.current = false;
      setIsResizing(false);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      document.body.style.removeProperty('user-select');
      document.body.style.removeProperty('cursor');
      persistWidth(latestSidebarWidthRef.current);
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
  };

  const resetSidebarWidth = () => {
    setSidebarWidth(defaultWidth);
    persistWidth(defaultWidth);
  };

  const stepSidebarWidth = (delta: number) => {
    setSidebarWidth((curr) => {
      const next = clampWidth(curr + delta);
      persistWidth(next);
      return next;
    });
  };

  return {
    isDesktop,
    sidebarWidth,
    isResizing,
    handleStartSidebarResize,
    handleTouchStartSidebarResize,
    resetSidebarWidth,
    stepSidebarWidth,
  };
}
