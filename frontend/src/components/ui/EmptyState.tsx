import type { ReactNode } from 'react';

interface Props {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export default function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: Props) {
  return (
    <div
      className={
        'flex flex-col items-center rounded-xl border border-dashed border-surface/70 bg-bg-soft/40 px-6 py-12 text-center ' +
        className
      }
    >
      {icon ? (
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-surface/60 bg-surface/20 text-accent-highlight">
          {icon}
        </div>
      ) : null}
      <h2 className="text-base font-semibold tracking-tight text-text">{title}</h2>
      <p className="mt-1.5 max-w-md text-sm leading-6 text-text-muted">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
