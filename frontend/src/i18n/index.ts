import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  readStoredLanguage,
  writeStoredLanguage,
  type LanguageCode,
} from './languages';
import alerts from './locales/en/alerts';
import auth from './locales/en/auth';
import checklistEditor from './locales/en/checklistEditor';
import checklists from './locales/en/checklists';
import chatCommands from './locales/en/chatCommands';
import common from './locales/en/common';
import contentPanels from './locales/en/contentPanels';
import cueSound from './locales/en/cueSound';
import lanHelp from './locales/en/lanHelp';
import macros from './locales/en/macros';
import nav from './locales/en/nav';
import panelEditor from './locales/en/panelEditor';
import panels from './locales/en/panels';
import shell from './locales/en/shell';
import streamerbotEvents from './locales/en/streamerbotEvents';
import twitchPresets from './locales/en/twitchPresets';

export const defaultNS = 'common' as const;
export const namespaces = [
  'common',
  'nav',
  'shell',
  'panels',
  'checklists',
  'chatCommands',
  'macros',
  'streamerbotEvents',
  'cueSound',
  'twitchPresets',
  'alerts',
  'panelEditor',
  'checklistEditor',
  'contentPanels',
  'auth',
  'lanHelp',
] as const;

export const resources = {
  en: {
    common,
    nav,
    shell,
    panels,
    checklists,
    chatCommands,
    macros,
    streamerbotEvents,
    cueSound,
    twitchPresets,
    alerts,
    panelEditor,
    checklistEditor,
    contentPanels,
    auth,
    lanHelp,
  },
} as const;

function resolveInitialLanguage(): LanguageCode {
  return readStoredLanguage() ?? DEFAULT_LANGUAGE;
}

const initialLanguage = resolveInitialLanguage();

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: LANGUAGES.map((language) => language.code),
  defaultNS,
  ns: namespaces,
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
});

if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLanguage;
}

i18n.on('languageChanged', (language) => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = language;
  }
});

export async function setAppLanguage(language: LanguageCode): Promise<void> {
  await i18n.changeLanguage(language);
  writeStoredLanguage(language);
}

export default i18n;
