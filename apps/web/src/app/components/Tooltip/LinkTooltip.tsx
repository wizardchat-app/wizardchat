import { useEffect, useRef, useState } from 'react';
import { useCoarsePointer } from '@/app/hooks/useCoarsePointer';
import { useTooltip } from './Tooltip';
import * as css from './Tooltip.css';

const HIDDEN_SPOILER = '[data-mx-spoiler]:not([data-mx-spoiler-revealed])';

function prettifiedLink(target: EventTarget | null): HTMLAnchorElement | null {
  if (!(target instanceof Element)) return null;
  const link = target.closest<HTMLAnchorElement>('a[data-prettified]');
  return link?.closest(HIDDEN_SPOILER) ? null : link;
}

export function LinkTooltip() {
  const [url, setUrl] = useState('');
  const coarse = useCoarsePointer();
  const { triggerRef, handlers, tooltip } = useTooltip({
    content: (
      <span className={css.linkUrl} dir="ltr">
        {url}
      </span>
    ),
    className: css.tooltipLink,
  });
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (coarse) return;
    let hovered: HTMLAnchorElement | null = null;

    const leave = () => {
      if (!hovered) return;
      hovered = null;
      handlersRef.current.onPointerLeave();
    };
    const onMouseOver = (e: MouseEvent) => {
      const link = prettifiedLink(e.target);
      if (link === hovered) return;
      leave();
      if (!link) return;
      hovered = link;
      triggerRef.current = link;
      setUrl(link.href);
      handlersRef.current.onPointerEnter();
      handlersRef.current.onMouseEnter();
    };
    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget) leave();
    };
    const onFocusIn = (e: FocusEvent) => {
      const link = prettifiedLink(e.target);
      if (!link || hovered) return;
      triggerRef.current = link;
      setUrl(link.href);
      handlersRef.current.onFocus();
    };
    const onFocusOut = (e: FocusEvent) => {
      if (prettifiedLink(e.target)) handlersRef.current.onBlur();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (prettifiedLink(e.target)) handlersRef.current.onPointerDown();
    };
    const onContextMenu = (e: MouseEvent) => {
      if (prettifiedLink(e.target)) handlersRef.current.onContextMenu();
    };

    document.addEventListener('mouseover', onMouseOver);
    document.addEventListener('mouseout', onMouseOut);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      document.removeEventListener('mouseover', onMouseOver);
      document.removeEventListener('mouseout', onMouseOut);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, [coarse, triggerRef]);

  return tooltip;
}
