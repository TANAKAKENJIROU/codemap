import React, { useCallback, useRef, useState } from 'react';

interface ResizeHandleProps {
  direction: 'horizontal' | 'vertical';
  onDrag: (delta: number) => void;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({ direction, onDrag }) => {
  const dragging = useRef(false);
  const last = useRef(0);

  const onPointerDown = (e: React.PointerEvent) => {
    dragging.current = true;
    last.current = direction === 'horizontal' ? e.clientX : e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    const pos = direction === 'horizontal' ? e.clientX : e.clientY;
    const delta = pos - last.current;
    last.current = pos;
    if (delta !== 0) onDrag(delta);
  };
  const onPointerUp = () => {
    dragging.current = false;
  };

  const horizontal = direction === 'horizontal';
  return (
    <div
      role="separator"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      className={
        horizontal
          ? 'w-1.5 shrink-0 cursor-col-resize bg-gray-800 hover:bg-blue-600 active:bg-blue-500 transition-colors'
          : 'h-1.5 shrink-0 cursor-row-resize bg-gray-800 hover:bg-blue-600 active:bg-blue-500 transition-colors'
      }
      title="Drag to resize"
    />
  );
};

/** Panel width with a soft minimum only ? no hard max (caller clamps vs sibling). */
export function usePanelWidth(key: string, initial: number, min = 48, initialCollapsed = false) {
  const [width, setWidth] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      return v ? Math.max(min, Number(v)) : initial;
    } catch {
      return initial;
    }
  });
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const setAndStore = useCallback(
    (w: number) => {
      const next = Math.max(min, w);
      setWidth(next);
      try {
        localStorage.setItem(key, String(next));
      } catch {
        /* ignore */
      }
    },
    [key, min],
  );

  return { width, setWidth: setAndStore, collapsed, setCollapsed, min };
}
