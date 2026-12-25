import { useEffect, useRef, useState } from 'react';
import * as css from './Timeline.css';

export function SkeletonRow({
  width1 = '60%',
  width2 = '40%',
}: {
  width1?: string;
  width2?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [onScreen, setOnScreen] = useState(false);

  // The timeline keeps these rows mounted above the messages, where shimmering costs CPU unseen
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) setOnScreen(last.isIntersecting);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={rowRef}
      className={onScreen ? css.skeletonRow : `${css.skeletonRow} ${css.skeletonRowPaused}`}
    >
      <div className={css.skeletonAvatar} />
      <div className={css.skeletonLines}>
        <div className={css.skeletonLine} style={{ width: width1 }} />
        <div className={css.skeletonLine} style={{ width: width2 }} />
      </div>
    </div>
  );
}
