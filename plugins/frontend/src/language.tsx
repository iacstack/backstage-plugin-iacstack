import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { StorageApi } from '@backstage/frontend-plugin-api';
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

function initialLanguage(host?: string): Language {
  if (typeof window === 'undefined') return 'en';
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(storageKey);
  } catch {
    /* Storage is optional. */
  }
  return preferredLanguage(saved, host || document.documentElement.lang, window.navigator.language);
}

// Only plugin copy goes through this lookup. Git data, user input and wire identifiers stay literal.
export function translate(language: Language, message: string) {
  return language === 'pt-BR' && Object.hasOwn(ptBR, message) ? ptBR[message] : message;
}

type Term = { singular: string; plural: string };
type Theme = 'Blue' | 'Red' | 'Light' | 'Dark';
const themes: Theme[] = ['Blue', 'Red', 'Light', 'Dark'];
export type Presentation = {
  terms?: unknown;
  hostLanguage?: string;
  defaultTheme?: Theme;
  store?: StorageApi;
};
export function vocabulary(language: Language, terms?: unknown): Term {
  const defaults =
    language === 'en'
      ? { singular: 'Capability', plural: 'Capabilities' }
      : { singular: 'Capacidade', plural: 'Capacidades' };
  const pair = (terms as Partial<Record<Language, Term>> | undefined)?.[language];
  if (
    !pair ||
    ![pair.singular, pair.plural].every(
      (v) => typeof v === 'string' && v === v.trim() && /^[^<>\p{Cc}\p{Cf}]{1,64}$/u.test(v),
    )
  )
    return defaults;
  return pair;
}
export function copy(language: Language, message: string, terms?: unknown) {
  const text = translate(language, message);
  if (!/\bofferings?\b/i.test(message) || !Object.hasOwn(ptBR, message)) return text;
  const pair = vocabulary(language, terms);
  return text.replace(/\b(offerings?|ofertas?)\b/gi, (word) => {
    const value = word.endsWith('s') ? pair.plural : pair.singular;
    return word[0] === word[0].toUpperCase() ||
      value !== vocabulary(language)[word.endsWith('s') ? 'plural' : 'singular']
      ? value
      : value.toLowerCase();
  });
}
function locale(
  language: Language,
  change: (l: Language) => void,
  theme: Theme,
  choose: (theme?: Theme) => void,
  terms?: unknown,
) {
  return { language, change, theme, choose, t: (s: string) => copy(language, s, terms) };
}
const Locale = createContext(
  locale(
    'en',
    () => {},
    'Blue',
    () => {},
  ),
);
export const useLanguage = () => useContext(Locale);
export function LanguageProvider({
  children,
  settings,
}: {
  children: ReactNode;
  settings?: Presentation;
}) {
  const { store, hostLanguage, defaultTheme = 'Blue', terms } = settings ?? {};
  const [language, setLanguage] = useState(() => initialLanguage(hostLanguage));
  const [theme, setTheme] = useState<Theme>(defaultTheme);
  useEffect(() => {
    if (!store) return;
    const l = store.observe$<string>('language').subscribe((s) => {
      if (s.value === 'en' || s.value === 'pt-BR') setLanguage(s.value);
    });
    const t = store.observe$<string>('theme').subscribe((s) => {
      if (s.presence !== 'unknown') setTheme(themes.find((v) => v === s.value) ?? defaultTheme);
    });
    return () => {
      l.unsubscribe();
      t.unsubscribe();
    };
  }, [store, defaultTheme]);
  function change(next: Language) {
    setLanguage(next);
    if (store) {
      void store.set('language', next).catch(() => {});
      return;
    }
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      /* memory only */
    }
  }
  function choose(next?: Theme) {
    setTheme(next ?? defaultTheme);
    if (store) void (next ? store.set('theme', next) : store.remove('theme')).catch(() => {});
  }
  return (
    <Locale.Provider value={locale(language, change, theme, choose, terms)}>
      {children}
    </Locale.Provider>
  );
}
export function LanguagePicker() {
  const { language, change, t, theme, choose } = useLanguage();
  return (
    <div className="ia-preferences">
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
      <select
        aria-label={t('Appearance')}
        value={theme}
        onChange={(e) => choose(e.target.value as Theme)}
      >
        {themes.map((name) => (
          <option key={name} value={name}>
            {t(name)}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => choose()}>
        {t('Reset theme')}
      </button>
    </div>
  );
}
