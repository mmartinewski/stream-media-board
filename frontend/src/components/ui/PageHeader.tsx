import type { ReactNode } from 'react';
import { PAGE_CONTENT_CLASS } from './pageLayout';

interface Props {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}

/**
 * Full-bleed sticky header for regular AppShell pages (main has `py-4` and
 * `px-3 sm:px-4`). The negative margins let it cover the shell padding while
 * keeping its contents aligned with PAGE_CONTENT_CLASS.
 */
export default function PageHeader({ title, description, actions }: Props) {
  return (
    <header className="sticky top-0 z-30 -mx-3 -mt-4 mb-6 border-b border-surface/40 bg-bg/95 px-3 pb-4 pt-4 backdrop-blur sm:-mx-4 sm:px-4">
      <div
        className={
          PAGE_CONTENT_CLASS + ' flex flex-wrap items-start justify-between gap-x-6 gap-y-4'
        }
      >
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight text-text sm:text-2xl">
            {title}
          </h1>
          {description ? (
            <p className="mt-1 max-w-2xl text-sm leading-6 text-text-muted">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>
        ) : null}
      </div>
    </header>
  );
}
