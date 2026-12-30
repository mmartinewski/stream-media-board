export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSolid';
export type ButtonSize = 'sm' | 'md';

interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

const BASE_CLASS =
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-45';

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'h-9 px-3',
  md: 'h-10 px-4',
};

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'bg-accent-strong text-white shadow-sm shadow-accent-strong/20 hover:bg-accent-strong/90',
  secondary:
    'border border-surface/70 bg-bg-soft text-text hover:border-accent/50 hover:bg-surface-soft/50',
  ghost: 'text-text-muted hover:bg-surface-soft/60 hover:text-text',
  danger: 'text-red-300 hover:bg-red-500/10 hover:text-red-200',
  dangerSolid: 'bg-red-600 text-white shadow-sm shadow-red-950/30 hover:bg-red-500',
};

export function buttonClassName({
  variant = 'primary',
  size = 'md',
  className = '',
}: ButtonStyleOptions = {}): string {
  return [BASE_CLASS, SIZE_CLASS[size], VARIANT_CLASS[variant], className]
    .filter(Boolean)
    .join(' ');
}
