import { useEffect, type RefObject } from 'react';
import { useEscape } from '@/app/hooks/useEscape';

export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void): void {
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      if (target.closest?.('[data-call-panel-toggle]')) return;
      if (ref.current && !ref.current.contains(target)) onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [ref, onClose]);

  useEscape(true, onClose);
}
