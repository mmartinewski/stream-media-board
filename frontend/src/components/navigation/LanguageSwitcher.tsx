import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { setAppLanguage } from '../../i18n';
import {
  DEFAULT_LANGUAGE,
  getLanguageLabel,
  isSupportedLanguage,
  LANGUAGES,
} from '../../i18n/languages';

interface Props {
  collapsed?: boolean;
}

function GlobeIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.6"
    >
      <circle cx="10" cy="10" r="7" />
      <path d="M3 10h14M10 3c2 2 3 4.4 3 7s-1 5-3 7c-2-2-3-4.4-3-7s1-5 3-7z" />
    </svg>
  );
}

export default function LanguageSwitcher({ collapsed = false }: Props) {
  const { t, i18n } = useTranslation('shell');
  const selectId = useId();

  // The switcher only becomes useful once a second catalog exists.
  if (LANGUAGES.length <= 1) return null;

  const currentCode = isSupportedLanguage(i18n.resolvedLanguage)
    ? i18n.resolvedLanguage
    : isSupportedLanguage(i18n.language)
      ? i18n.language
      : DEFAULT_LANGUAGE;
  const currentLabel = getLanguageLabel(currentCode);

  const handleChange = (value: string) => {
    if (isSupportedLanguage(value)) {
      void setAppLanguage(value);
    }
  };

  if (collapsed) {
    return (
      <div
        className="relative flex h-9 w-full items-center justify-center rounded-md text-text-muted hover:bg-surface-soft hover:text-text focus-within:ring-2 focus-within:ring-accent/70"
        title={`${t('language')}: ${currentLabel}`}
      >
        <GlobeIcon className="h-4 w-4" />
        <select
          value={currentCode}
          onChange={(event) => handleChange(event.target.value)}
          aria-label={t('language')}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        >
          {LANGUAGES.map((language) => (
            <option key={language.code} value={language.code}>
              {language.label}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div>
      <label
        htmlFor={selectId}
        className="mb-1 block px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted/80"
      >
        {t('language')}
      </label>
      <select
        id={selectId}
        value={currentCode}
        onChange={(event) => handleChange(event.target.value)}
        className="form-select w-full rounded-md border border-surface bg-bg-soft px-3 py-2 pr-8 text-sm text-text outline-none focus:border-accent"
      >
        {LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.label}
          </option>
        ))}
      </select>
    </div>
  );
}
