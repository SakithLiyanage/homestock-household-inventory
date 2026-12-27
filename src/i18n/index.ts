import { MONTHS, setMonthNames } from '@shared/dates';
import { useSettings } from '@/stores/settings';
import { MESSAGES, MONTHS_SI } from './sinhala';
import { STRINGS, type Language } from './strings';

type Params = Record<string, string | number>;

/** Texts are written for many; this makes "1 changes need" read "1 change needs". Sinhala and Tamil texts do not need it. */
const ONE: [RegExp, string][] = [
  [/\b1 (change|product|item|day|time|purchase|other)s\b/g, '1 $1'], [/\b1 batches\b/g, '1 batch'], [/\ball 1 members\b/g, 'the only member'],
  [/\b(1 change) need\b/g, '$1 needs'], [/\b(1 change) have\b/g, '$1 has'], [/\b(1 product) are\b/g, '$1 is'], [/\b(1 without a price) are\b/g, '$1 is'],
];
export const singular = (text: string): string => ONE.reduce((s, [re, to]) => s.replace(re, to), text);

const fill = (text: string, value: (name: string) => string | number | undefined): string => text.replace(/\{(\w+)\}/g, (whole, name: string) => String(value(name) ?? whole));

/** "Only 2 kg left" arrives with its values already filled in, so it is recognised by its shape. */
const SHAPES = MESSAGES.filter(([en]) => en.includes('{')).map(([en, si]) => ({
  si,
  names: [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? ''),
  shape: new RegExp(`^${en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_, name: string) => (name === 'n' ? '(\\d+)' : '(.+?)'))}$`, 's'),
}));
function inside(name: string, value: string): string {
  const words = STRINGS.si;
  if (name === 'what') return words[value] ?? value;
  if (name === 'who') return value === 'Someone' ? (words[value] ?? value) : value;
  if (name === 'amount') return value.replace(/^([\d.,]+ )(\w+)$/, (_, n: string, unit: string) => n + (words[unit] ?? unit));
  if (name === 'date') return value.replace(/[A-Z][a-z]{2}/, (m) => MONTHS_SI[MONTHS.indexOf(m)] ?? m);
  return value;
}
function recognise(text: string): string | undefined {
  for (const { si, names, shape } of SHAPES) {
    const found = shape.exec(text);
    if (found) return fill(si, (name) => inside(name, found[names.indexOf(name) + 1] ?? ''));
  }
  return undefined;
}

function translate(language: Language, key: string, params?: Params): string {
  const text = language === 'en' ? key : (STRINGS[language][key] ?? (language === 'si' ? recognise(key) : undefined) ?? key);
  if (!params) return text;
  const filled = fill(text, (name) => params[name]);
  return language === 'en' && Object.values(params).includes(1) ? singular(filled) : filled;
}
/** English text is the key, so anything untranslated is still readable. Messages from the server work too. */
export const t = (key: string, params?: Params): string => translate(useSettings.getState().language, key, params);

/** Inside components: re-renders when the language changes. */
export function useT(): typeof t {
  const language = useSettings((s) => s.language);
  return (key, params) => translate(language, key, params);
}

const months = (language: Language) => setMonthNames(language === 'si' ? MONTHS_SI : MONTHS);
months(useSettings.getState().language);
useSettings.subscribe((s) => months(s.language));
