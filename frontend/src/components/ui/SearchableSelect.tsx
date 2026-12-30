import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useDismissOnOutsidePointerDown } from '../../hooks/useDismissOnOutsidePointerDown';
import { SearchIcon } from './SearchField';

export interface SearchableSelectOption {
  value: string;
  label: string;
}

interface Props {
  id?: string;
  value: string;
  options: readonly SearchableSelectOption[];
  onChange: (value: string) => void;
  searchPlaceholder: string;
  searchLabel: string;
  noResultsLabel: string;
  optionsLabel: string;
  disabled?: boolean;
  className?: string;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
}

const VIEWPORT_MARGIN = 8;
const MENU_GAP = 6;

const TRIGGER_CLASS =
  'flex w-full items-center justify-between gap-2 rounded-lg border border-surface/70 bg-bg px-3 py-2 text-left text-sm text-text outline-none transition-colors hover:border-accent/50 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50';

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();
}

/**
 * Single-select combobox with local search, liked to the shared listbox
 * behavior documented in docs/ui-patterns.md. The menu is portaled so it is
 * not clipped by cards or modals.
 */
export default function SearchableSelect({
  id,
  value,
  options,
  onChange,
  searchPlaceholder,
  searchLabel,
  noResultsLabel,
  optionsLabel,
  disabled = false,
  className = '',
}: Props) {
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);

  const selectedOption = useMemo(
    () => options.find((option) => option.value === value) ?? null,
    [options, value],
  );
  const filteredOptions = useMemo(() => {
    const needle = normalizeSearch(query.trim());
    if (!needle) return [...options];
    return options.filter((option) => normalizeSearch(option.label).includes(needle));
  }, [options, query]);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setQuery('');
    if (returnFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 220), window.innerWidth - VIEWPORT_MARGIN * 2);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN),
    );
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const belowTop = rect.bottom + MENU_GAP;
    const aboveTop = rect.top - MENU_GAP - menuHeight;
    let top = belowTop;
    if (
      menuHeight > 0 &&
      belowTop + menuHeight > window.innerHeight - VIEWPORT_MARGIN &&
      aboveTop >= VIEWPORT_MARGIN
    ) {
      top = aboveTop;
    } else if (menuHeight > 0) {
      top = Math.max(
        VIEWPORT_MARGIN,
        Math.min(belowTop, window.innerHeight - VIEWPORT_MARGIN - menuHeight),
      );
    }
    setMenuPosition({ top, left, width });
  }, []);

  const openMenu = () => {
    if (disabled) return;
    setQuery('');
    const selectedIndex = options.findIndex((option) => option.value === value);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const selectOption = (option: SearchableSelectOption | undefined) => {
    if (!option) return;
    onChange(option.value);
    close(true);
  };

  useDismissOnOutsidePointerDown(
    open,
    () => close(false),
    (target) =>
      Boolean(
        triggerRef.current?.closest('[data-searchable-select]')?.contains(target) ||
          menuRef.current?.contains(target),
      ),
  );

  useLayoutEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }
    updateMenuPosition();
  }, [open, query, options, updateMenuPosition]);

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
    // Focus after the portaled menu mounts so a real mouse click on the
    // trigger still leaves the caret in the search field.
    const frame = window.requestAnimationFrame(() => {
      searchRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (filteredOptions.length === 0) {
      setActiveIndex(0);
      return;
    }
    setActiveIndex((index) => Math.min(index, filteredOptions.length - 1));
  }, [filteredOptions, open]);

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (filteredOptions.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex(
        (index) => (index + delta + filteredOptions.length) % filteredOptions.length,
      );
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      selectOption(filteredOptions[activeIndex]);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(false);
    }
  };

  return (
    <div data-searchable-select="" className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            openMenu();
          }
        }}
        className={`${TRIGGER_CLASS} ${className}`}
      >
        <span className={'min-w-0 flex-1 truncate ' + (selectedOption ? '' : 'text-text-muted')}>
          {selectedOption?.label ?? ''}
        </span>
        <ChevronIcon className="h-4 w-4 shrink-0 text-text-muted" />
      </button>

      {open && menuPosition
        ? createPortal(
            <div
              ref={menuRef}
              style={{
                top: menuPosition.top,
                left: menuPosition.left,
                width: menuPosition.width,
              }}
              className="fixed z-[90] rounded-lg border border-surface/70 bg-bg-soft p-2 shadow-xl shadow-black/40"
            >
              <div className="relative">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted">
                  <SearchIcon className="h-4 w-4" />
                </span>
                <input
                  ref={searchRef}
                  autoFocus
                  type="search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={searchPlaceholder}
                  aria-label={searchLabel}
                  aria-controls={listboxId}
                  aria-activedescendant={
                    filteredOptions[activeIndex]
                      ? `${listboxId}-option-${activeIndex}`
                      : undefined
                  }
                  autoComplete="off"
                  className="w-full rounded-md border border-surface/70 bg-bg py-1.5 pl-8 pr-2 text-sm text-text outline-none placeholder:text-text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/20"
                />
              </div>

              <div
                id={listboxId}
                role="listbox"
                aria-label={optionsLabel}
                className="mt-2 max-h-56 overflow-y-auto"
              >
                {filteredOptions.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-text-muted">{noResultsLabel}</p>
                ) : (
                  filteredOptions.map((option, index) => {
                    const selected = option.value === value;
                    const active = index === activeIndex;
                    return (
                      <button
                        key={option.value || '__empty__'}
                        id={`${listboxId}-option-${index}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => selectOption(option)}
                        title={option.label}
                        className={
                          'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none ' +
                          (active
                            ? 'bg-surface-soft text-text'
                            : 'text-text-muted hover:bg-surface-soft hover:text-text') +
                          (selected ? ' font-medium text-text' : '')
                        }
                      >
                        <span className="min-w-0 flex-1 truncate">{option.label}</span>
                        {selected ? (
                          <span aria-hidden="true" className="shrink-0 text-accent-highlight">
                            ✓
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    >
      <path d="m6 8 4 4 4-4" />
    </svg>
  );
}
