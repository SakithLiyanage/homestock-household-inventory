import { useSettings } from '@/stores/settings';
import { STRINGS } from './strings';

type Params = Record<string, string | number>;

/** Texts are written for many; this makes "1 changes need" read "1 change needs". Sinhala and Tamil texts do not need it. */
const ONE: [RegExp, string][] = [
  [/\b1 (change|product|item|day|time|purchase|other)s\b/g, '1 $1'], [/\b1 batches\b/g, '1 batch'], [/\ball 1 members\b/g, 'the only member'],
  [/\b(1 change) need\b/g, '$1 needs'], [/\b(1 change) have\b/g, '$1 has'], [/\b(1 product) are\b/g, '$1 is'], [/\b(1 without a price) are\b/g, '$1 is'],
];
export const singular = (text: string): string => ONE.reduce((s, [re, to]) => s.replace(re, to), text);

function translate(language: keyof typeof STRINGS | 'en', key: string, params?: Params): string {
  const text = language === 'en' ? key : (STRINGS[language][key] ?? key);
  if (!params) return text;
  const filled = text.replace(/\{(\w+)\}/g, (whole, name: string) => String(params[name] ?? whole));
  return language === 'en' && Object.values(params).includes(1) ? singular(filled) : filled;
}
/** English text is the key, so anything untranslated is still readable. */
export const t = (key: string, params?: Params): string => translate(useSettings.getState().language, key, params);

/** Inside components: re-renders when the language changes. */
export function useT(): typeof t {
  const language = useSettings((s) => s.language);
  return (key, params) => translate(language, key, params);
}
