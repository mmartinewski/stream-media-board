import { Link } from 'react-router-dom';
import { APP_DISPLAY_NAME } from '../../lib/appName';

const BRAND_ICON_SRC = '/brand/smb-icon.png';
const BRAND_LOCKUP_SRC = '/brand/smb-lockup.png';

export type BrandLinkVariant = 'compact' | 'lockup' | 'icon';

interface Props {
  variant?: BrandLinkVariant;
  onNavigate?: () => void;
  className?: string;
}

export default function BrandLink({
  variant = 'compact',
  onNavigate,
  className = '',
}: Props) {
  const iconOnly = variant === 'icon';

  return (
    <Link
      to="/"
      onClick={onNavigate}
      aria-label={APP_DISPLAY_NAME}
      title={iconOnly ? APP_DISPLAY_NAME : undefined}
      className={'flex min-w-0 items-center ' + className}
    >
      {variant === 'lockup' ? (
        <img
          src={BRAND_LOCKUP_SRC}
          alt=""
          draggable={false}
          className="h-[72px] w-auto max-w-full select-none object-contain"
        />
      ) : (
        <>
          <img
            src={BRAND_ICON_SRC}
            alt=""
            draggable={false}
            className={
              'w-auto shrink-0 select-none object-contain ' + (iconOnly ? 'h-9' : 'h-8')
            }
          />
          {iconOnly ? null : (
            <span className="ml-2.5 truncate text-lg font-semibold tracking-tight">
              {APP_DISPLAY_NAME}
            </span>
          )}
        </>
      )}
    </Link>
  );
}
