import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as css from './PanelResizer.css';
import { inlineSign } from '@/i18n/direction';

const SNAP_OVERDRAG_PX = 48;

interface Ghost {
  left: number;
  top: number;
  width: number;
  height: number;
  open: boolean;
}

function ghostOf(panel: HTMLElement, open: boolean): Ghost {
  const { left, right, top, height } = panel.getBoundingClientRect();
  const main = open
    ? panel.parentElement?.querySelector(':scope > main')?.getBoundingClientRect()
    : undefined;
  const start = Math.min(left, main?.left ?? left);
  const end = Math.max(right, main?.right ?? right);
  return { left: start, top, width: end - start, height, open };
}

interface PanelResizerProps {
  width: number;
  onWidthChange: (width: number) => void;
  defaultWidth?: number;
  min?: number;
  max?: number;
  edge?: 'start' | 'end';
  /** Called when the panel is dragged well past `max` and released there */
  onSnap?: () => void;
}

export function PanelResizer({
  width,
  onWidthChange,
  defaultWidth,
  min,
  max,
  edge = 'start',
  onSnap,
}: PanelResizerProps) {
  const stateRef = useRef({ width, min, max, onSnap });
  stateRef.current.width = width;
  stateRef.current.min = min;
  stateRef.current.max = max;
  stateRef.current.onSnap = onSnap;
  const [dragging, setDragging] = useState(false);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const direction = edge === 'start' ? -1 : 1;

  const clamp = useCallback((next: number) => {
    const { min, max } = stateRef.current;
    let value = next;
    if (min !== undefined) value = Math.max(min, value);
    if (max !== undefined) value = Math.min(max, value);
    return Math.round(value);
  }, []);

  const onDoubleClick = useCallback(() => {
    if (defaultWidth !== undefined) onWidthChange(defaultWidth);
  }, [defaultWidth, onWidthChange]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.isPrimary) return;
      e.preventDefault();
      setDragging(true);
      const startX = e.clientX;
      const sign = inlineSign();
      const panel = e.currentTarget.parentElement;
      const rendered = panel?.getBoundingClientRect().width;
      const startWidth = clamp(rendered || stateRef.current.width);
      let snapped = false;
      if (panel && stateRef.current.onSnap) setGhost(ghostOf(panel, false));
      const onMove = (ev: PointerEvent) => {
        const raw = startWidth + (ev.clientX - startX) * direction * sign;
        const { max, onSnap } = stateRef.current;
        const snap = !!onSnap && max !== undefined && raw > max + SNAP_OVERDRAG_PX;
        if (panel && snap !== snapped) {
          snapped = snap;
          setGhost(ghostOf(panel, snap));
        }
        onWidthChange(clamp(raw));
      };
      const onUp = (ev: PointerEvent) => {
        setDragging(false);
        setGhost(null);
        if (snapped && ev.type === 'pointerup') {
          onWidthChange(startWidth);
          stateRef.current.onSnap?.();
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [onWidthChange, clamp, direction]
  );

  return (
    <>
      {ghost &&
        createPortal(
          <div
            className={ghost.open ? css.ghostOpen : css.ghost}
            style={{ left: ghost.left, top: ghost.top, width: ghost.width, height: ghost.height }}
          />,
          document.body
        )}
      <div
        className={`${css.handle} ${edge === 'start' ? css.handleStart : css.handleEnd}`}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        data-dragging={dragging ? 'true' : undefined}
        role="separator"
        aria-orientation="vertical"
      />
    </>
  );
}
