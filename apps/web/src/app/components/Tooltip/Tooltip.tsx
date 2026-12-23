import { useState, useRef, useEffect, useCallback, cloneElement, memo } from 'react';
import { createPortal } from 'react-dom';
import {
  computePosition,
  autoUpdate,
  flip,
  shift,
  offset,
  arrow,
  type Placement,
} from '@floating-ui/dom';
import { useCoarsePointer } from '@/app/hooks/useCoarsePointer';
import * as css from './Tooltip.css';
import { logicalPlacement } from '@/i18n/direction';

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  placement?: Placement;
  delay?: number;
  closeOnPointerDown?: boolean;
  multiline?: boolean;
  interactive?: boolean;
  className?: string;
}

const staticSideMap = {
  top: 'bottom',
  right: 'left',
  bottom: 'top',
  left: 'right',
} as const;

const WARM_MS = 300;
let lastHiddenAt = 0;

const arrowClassMap: Record<string, string | undefined> = {
  top: css.arrowDown,
  bottom: css.arrowUp,
  right: css.arrowLeft,
  left: css.arrowRight,
};

type TooltipOptions = Omit<TooltipProps, 'children'>;

export function useTooltip({
  content,
  placement = 'bottom',
  delay = 300,
  closeOnPointerDown = true,
  multiline = false,
  interactive = false,
  className,
}: TooltipOptions) {
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);
  visibleRef.current = visible;
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pointerInsideRef = useRef(false);
  const lastPointerAtRef = useRef(0);
  const suppressedRef = useRef(false);
  const leftAtRef = useRef(0);
  const triggerRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = () => {
      lastPointerAtRef.current = Date.now();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!visible || !triggerRef.current || !tooltipRef.current) return;

    const cleanup = autoUpdate(triggerRef.current, tooltipRef.current, () => {
      if (!triggerRef.current || !tooltipRef.current) return;
      if (!triggerRef.current.isConnected) {
        setVisible(false);
        return;
      }
      computePosition(triggerRef.current, tooltipRef.current, {
        placement: logicalPlacement(placement),
        middleware: [
          offset(8),
          flip(),
          shift({ padding: 8 }),
          arrow({ element: arrowRef.current! }),
        ],
      }).then(({ x, y, middlewareData, placement: computedPlacement }) => {
        Object.assign(tooltipRef.current!.style, {
          left: `${x}px`,
          top: `${y}px`,
        });

        const arrowData = middlewareData.arrow;
        if (arrowData && arrowRef.current) {
          const base = computedPlacement.split('-')[0] as keyof typeof staticSideMap;
          const side = staticSideMap[base];
          Object.assign(arrowRef.current.style, {
            left: arrowData.x != null ? `${arrowData.x}px` : '',
            top: arrowData.y != null ? `${arrowData.y}px` : '',
            right: '',
            bottom: '',
            [side]: '-4px',
          });

          for (const cls of [css.arrowUp, css.arrowDown, css.arrowLeft, css.arrowRight]) {
            arrowRef.current.classList.remove(cls);
          }
          const arrowCls = arrowClassMap[base];
          if (arrowCls) arrowRef.current.classList.add(arrowCls);
        }
      });
    });

    return cleanup;
  }, [visible, placement]);

  const show = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (Date.now() - lastHiddenAt < WARM_MS) {
      setVisible(true);
      return;
    }
    timerRef.current = setTimeout(() => setVisible(true), delay);
  }, [delay]);

  const hideNow = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (visibleRef.current) lastHiddenAt = Date.now();
    setVisible(false);
  }, []);

  const hide = useCallback(() => {
    if (!interactive || !visibleRef.current) return hideNow();
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(hideNow, 150);
  }, [interactive, hideNow]);

  const keepOpen = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      suppressedRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      setVisible(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [visible]);

  const handlers = {
    onMouseEnter() {
      if (!suppressedRef.current) show();
    },
    onMouseLeave() {
      hide();
    },
    onPointerEnter() {
      pointerInsideRef.current = true;
      if (Date.now() - leftAtRef.current > 250) suppressedRef.current = false;
    },
    onPointerLeave() {
      pointerInsideRef.current = false;
      leftAtRef.current = Date.now();
      hide();
    },
    onPointerDown() {
      lastPointerAtRef.current = Date.now();
      if (closeOnPointerDown) {
        suppressedRef.current = true;
        hideNow();
      } else if (timerRef.current) {
        clearTimeout(timerRef.current);
        setVisible(true);
      }
    },
    onContextMenu() {
      lastPointerAtRef.current = Date.now();
      suppressedRef.current = true;
      hideNow();
    },
    onFocus() {
      if (
        !suppressedRef.current &&
        !pointerInsideRef.current &&
        Date.now() - lastPointerAtRef.current > 500
      ) {
        show();
      }
    },
    onBlur() {
      hide();
    },
  };

  const tooltip =
    visible &&
    createPortal(
      <div
        ref={tooltipRef}
        role="tooltip"
        className={[
          css.tooltipPortal,
          multiline && css.tooltipMultiline,
          interactive && css.tooltipInteractive,
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        onMouseEnter={interactive ? keepOpen : undefined}
        onMouseLeave={interactive ? hide : undefined}
      >
        {content}
        <div ref={arrowRef} className={css.arrow} />
      </div>,
      document.body
    );

  return { triggerRef, handlers, tooltip };
}

type ChildProps = {
  ref?: React.Ref<HTMLElement>;
  onMouseEnter?: (e: React.MouseEvent) => void;
  onMouseLeave?: (e: React.MouseEvent) => void;
  onPointerEnter?: (e: React.PointerEvent) => void;
  onPointerLeave?: (e: React.PointerEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onFocus?: (e: React.FocusEvent) => void;
  onBlur?: (e: React.FocusEvent) => void;
};

export const Tooltip = memo(function Tooltip({ children, ...options }: TooltipProps) {
  const { triggerRef, handlers, tooltip } = useTooltip(options);
  const coarse = useCoarsePointer();

  const setTriggerRef = useCallback(
    (node: HTMLElement | null) => {
      triggerRef.current = node;
    },
    [triggerRef]
  );

  const child = children as React.ReactElement<ChildProps>;

  const trigger = cloneElement(child, {
    ref: setTriggerRef,
    onMouseEnter(e: React.MouseEvent) {
      child.props.onMouseEnter?.(e);
      handlers.onMouseEnter();
    },
    onMouseLeave(e: React.MouseEvent) {
      child.props.onMouseLeave?.(e);
      handlers.onMouseLeave();
    },
    onPointerEnter(e: React.PointerEvent) {
      child.props.onPointerEnter?.(e);
      handlers.onPointerEnter();
    },
    onPointerLeave(e: React.PointerEvent) {
      child.props.onPointerLeave?.(e);
      handlers.onPointerLeave();
    },
    onPointerDown(e: React.PointerEvent) {
      child.props.onPointerDown?.(e);
      handlers.onPointerDown();
    },
    onContextMenu(e: React.MouseEvent) {
      child.props.onContextMenu?.(e);
      handlers.onContextMenu();
    },
    onFocus(e: React.FocusEvent) {
      child.props.onFocus?.(e);
      handlers.onFocus();
    },
    onBlur(e: React.FocusEvent) {
      child.props.onBlur?.(e);
      handlers.onBlur();
    },
  });

  if (coarse) {
    // Touch/coarse-pointer devices: render the trigger without hover/focus
    // tooltip injection. The child already carries an accessible label.
    return <>{children}</>;
  }

  return (
    <>
      {trigger}
      {tooltip}
    </>
  );
});
