import { useCallback, useLayoutEffect, useRef } from 'react';
import { useReducedMotion } from '@/app/hooks/useReducedMotion';

const TIMING = { duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

function rowsById(container: HTMLElement | null): Map<string, HTMLElement> {
  const rows = new Map<string, HTMLElement>();
  for (const row of container?.querySelectorAll<HTMLElement>('[data-motion-id]') ?? []) {
    const id = row.dataset.motionId!;
    if (!rows.has(id)) rows.set(id, row);
  }
  return rows;
}

export function useViewSwitchMotion(view: string) {
  const containerRef = useRef<HTMLDivElement>(null);
  const before = useRef<Map<string, DOMRect> | null>(null);
  const reducedMotion = useReducedMotion();

  const rememberRows = useCallback(() => {
    before.current = new Map(
      [...rowsById(containerRef.current)].map(([id, row]) => [id, row.getBoundingClientRect()])
    );
  }, []);

  useLayoutEffect(() => {
    const old = before.current;
    before.current = null;
    if (!old || reducedMotion) return;
    // The list fills in its rooms in layout effects of its own, still before this frame is drawn
    const frame = requestAnimationFrame(() => {
      const moves = [...rowsById(containerRef.current)].map(([id, row]) => {
        const from = old.get(id);
        const to = row.getBoundingClientRect();
        return {
          row,
          from,
          x: from ? from.left - to.left : 0,
          y: from ? from.top - to.top : 0,
          endX: from ? from.right - to.right : 0,
        };
      });
      for (const { row, from, x, y, endX } of moves) {
        if (!from) {
          row.animate({ opacity: [0, 1] }, TIMING);
          continue;
        }
        if (x || y) row.animate({ transform: [`translate(${x}px, ${y}px)`, 'none'] }, TIMING);
        if (x === endX) continue;
        for (const end of row.querySelectorAll('[data-motion-end]')) {
          end.animate({ transform: [`translateX(${endX - x}px)`, 'none'] }, TIMING);
        }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [view, reducedMotion]);

  return { containerRef, rememberRows };
}
