import type { ReactNode } from 'react';
import * as css from './EmptyState.css';

interface EmptyStateProps {
  icon?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, children, action, className }: EmptyStateProps) {
  return (
    <div className={className ? `${css.root} ${className}` : css.root}>
      {icon && <div className={css.icon}>{icon}</div>}
      {title && <div className={css.title}>{title}</div>}
      {children && <div>{children}</div>}
      {action}
    </div>
  );
}
