import { createContext, useContext, useState, type ReactNode } from 'react';
import { Languages } from 'lucide-react';
import { ptBR } from './ptBR.js';

export type Language = 'en' | 'pt-BR';
const storageKey = 'iacstack.language';

export function preferredLanguage(
  saved?: string | null,
  host?: string,
  browser?: string,
): Language {
  if (saved === 'pt-BR' || saved === 'en') return saved;
  return /^pt(?:-|$)/i.test(host || browser || '') ? 'pt-BR' : 'en';
}

function initialLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(storageKey);
  } catch {
    /* Storage is optional. */
  }
  return preferredLanguage(saved, document.documentElement.lang, window.navigator.language);
}

// Only plugin copy goes through this lookup. Git data, user input and wire identifiers stay literal.
export function translate(language: Language, message: string) {
  return language === 'pt-BR' && Object.hasOwn(ptBR, message) ? ptBR[message] : message;
}
function locale(language: Language, change: (l: Language) => void) {
  return { language, change, t: (s: string) => translate(language, s) };
}
const Locale = createContext(locale('en', () => {}));
export const useLanguage = () => useContext(Locale);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(initialLanguage);
  function change(next: Language) {
    setLanguage(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      /* Keep the in-memory choice. */
    }
  }
  return <Locale.Provider value={locale(language, change)}>{children}</Locale.Provider>;
}

export function LanguagePicker() {
  const { language, change, t } = useLanguage();
  return (
    <label className="ia-language">
      <Languages aria-hidden="true" />
      <select
        aria-label={t('Language')}
        value={language}
        onChange={(e) => change(e.target.value === 'pt-BR' ? 'pt-BR' : 'en')}
      >
        <option lang="en" value="en">
          English
        </option>
        <option lang="pt-BR" value="pt-BR">
          Português (BR)
        </option>
      </select>
    </label>
  );
}
