import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useDismissOnOutsidePointerDown } from '../../hooks/useDismissOnOutsidePointerDown';

const MENU_ITEM_CLASS =
  'flex w-full items-center rounded-md px-2.5 py-2 text-left text-sm text-text-muted transition-colors hover:bg-surface-soft hover:text-text focus-visible:bg-surface-soft focus-visible:text-text focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-text-muted';

const MENU_ITEM_DANGER_CLASS =
  'flex w-full items-center rounded-md px-2.5 py-2 text-left text-sm text-red-300 transition-colors hover:bg-red-500/10 hover:text-red-200 focus-visible:bg-red-500/10 focus-visible:text-red-200 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-red-300';

type MenuAction = (trigger: HTMLButtonElement | null) => void;

export type CardActionMenuItem =
  | { key: string; type: 'separator' }
  | {
      key: string;
      type: 'link';
      label: string;
      to: string;
      onSelect?: MenuAction;
    }
  | {
      key: string;
      type: 'button';
      label: string;
      onSelect: MenuAction;
      disabled?: boolean;
      title?: string;
      danger?: boolean;
    };

interface Props {
  triggerLabel: string;
  menuLabel: string;
  items: readonly CardActionMenuItem[];
}

interface MenuPosition {
  top: number;
  left: number;
}

const VIEWPORT_MARGIN = 8;
const MENU_GAP = 6;

export default function CardActionMenu({ triggerLabel, menuLabel, items }: Props) {
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = menuRef.current?.offsetWidth ?? 208;
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - VIEWPORT_MARGIN),
    );
    const belowTop = rect.bottom + MENU_GAP;
    const fitsBelow = belowTop + menuHeight <= window.innerHeight - VIEWPORT_MARGIN;
    const aboveTop = rect.top - MENU_GAP - menuHeight;
    let top = belowTop;
    if (menuHeight > 0 && !fitsBelow && aboveTop >= VIEWPORT_MARGIN) {
      top = aboveTop;
    } else if (menuHeight > 0) {
      top = Math.max(
        VIEWPORT_MARGIN,
        Math.min(belowTop, window.innerHeight - VIEWPORT_MARGIN - menuHeight),
      );
    }
    setMenuPosition({ top, left });
  }, []);

  const closeMenu = useCallback(() => {
    setOpen(false);
  }, []);

  const toggleMenu = () => {
    if (open) {
      closeMenu();
      return;
    }
    const trigger = triggerRef.current;
    if (trigger) {
      const rect = trigger.getBoundingClientRect();
      const menuWidth = 208;
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - VIEWPORT_MARGIN),
      );
      setMenuPosition({ top: rect.bottom + MENU_GAP, left });
    }
    setOpen(true);
  };

  useDismissOnOutsidePointerDown(
    open,
    closeMenu,
    (target) =>
      Boolean(
        containerRef.current?.contains(target) || menuRef.current?.contains(target),
      ),
  );

  useLayoutEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }
    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const handleViewportChange = () => updateMenuPosition();
    window.addEventListener('resize', handleViewportChange);
    document.addEventListener('scroll', handleViewportChange, true);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      document.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const firstItem = menuRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]:not([disabled])',
    );
    firstItem?.focus();

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') triggerRef.current?.focus();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [open]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const menuItems = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ) ?? [],
    );
    if (menuItems.length === 0) return;
    const currentIndex = menuItems.indexOf(document.activeElement as HTMLElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex =
      currentIndex < 0
        ? delta > 0
          ? 0
          : menuItems.length - 1
        : (currentIndex + delta + menuItems.length) % menuItems.length;
    menuItems[nextIndex]?.focus();
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        title={triggerLabel}
        onClick={toggleMenu}
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-surface/70 bg-bg-soft text-text-muted transition-colors hover:border-accent/50 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      >
        <MoreIcon className="h-4 w-4" />
      </button>

      {open && menuPosition
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={menuLabel}
              onKeyDown={handleMenuKeyDown}
              style={{ top: menuPosition.top, left: menuPosition.left }}
              className="fixed z-[90] w-52 rounded-lg border border-surface/70 bg-bg-soft p-1 shadow-xl shadow-black/40"
            >
          {items.map((item) => {
            if (item.type === 'separator') {
              return (
                <div
                  key={item.key}
                  role="separator"
                  className="my-1 border-t border-surface/50"
                />
              );
            }
            if (item.type === 'link') {
              return (
                <Link
                  key={item.key}
                  role="menuitem"
                  to={item.to}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect?.(triggerRef.current);
                  }}
                  className={MENU_ITEM_CLASS}
                >
                  {item.label}
                </Link>
              );
            }
            return (
              <button
                key={item.key}
                role="menuitem"
                type="button"
                disabled={item.disabled}
                title={item.title}
                onClick={() => {
                  setOpen(false);
                  item.onSelect(triggerRef.current);
                }}
                className={item.danger ? MENU_ITEM_DANGER_CLASS : MENU_ITEM_CLASS}
              >
                {item.label}
              </button>
            );
          })}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function MoreIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="currentColor"
    >
      <circle cx="4.5" cy="10" r="1.4" />
      <circle cx="10" cy="10" r="1.4" />
      <circle cx="15.5" cy="10" r="1.4" />
    </svg>
  );
}
