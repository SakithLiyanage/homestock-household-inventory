import { parseMoney, roundQty } from './numbers';
import type { Unit } from './types';

/** What a spoken sentence means. Nothing is executed here; the user confirms every change first. */
export type VoiceCommand =
  | { kind: 'add' | 'shopping'; name: string; quantity: number; unit: Unit | null }
  /** quantity null: all of it ("we finished the milk"). */
  | { kind: 'consume'; name: string; quantity: number | null; unit: Unit | null }
  | { kind: 'expense'; amount: number; store: string; what: string }
  | { kind: 'askExpiring'; days: number }
  | { kind: 'askSpending'; period: 'today' | 'week' | 'month' | 'lastMonth' }
  | { kind: 'askStock'; name: string }
  | { kind: 'askShopping' }
  | { kind: 'unknown' };

const ONES: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, dozen: 12,
};
const UNIT_WORDS: [RegExp, Unit][] = [
  [/^(kilograms?|kilogrammes?|kilos?|kgs?)$/, 'kg'], [/^(grams?|grammes?|g|gms?)$/, 'g'], [/^(litres?|liters?|l)$/, 'l'], [/^(millilitres?|milliliters?|mls?)$/, 'ml'],
  [/^(packets?|packs?)$/, 'pack'], [/^bottles?$/, 'bottle'], [/^(cans?|tins?)$/, 'can'], [/^box(es)?$/, 'box'], [/^(pieces?|pcs|items?)$/, 'pcs'],
];
const unitOf = (word: string | undefined): Unit | null => UNIT_WORDS.find(([re]) => re.test(word ?? ''))?.[1] ?? null;

/** Reads a number at the start of `words`; returns it and how many words it used. */
function readNumber(words: string[]): { value: number; used: number } | null {
  let i = 0;
  let value: number | null = null;
  const first = words[0] ?? '';
  const digits = /^(\d+(?:\.\d+)?)([a-z]+)?$/.exec(first);
  if (digits) {
    if (digits[2]) {
      if (!unitOf(digits[2])) return null;
      // "2kg" arrives as one word.
      words.splice(0, 1, digits[1]!, digits[2]);
    }
    value = Number(digits[1]);
    i = 1;
  } else if (first === 'half') {
    value = 0.5;
    i = words[1] === 'a' || words[1] === 'an' ? 2 : 1;
    return { value, used: i };
  } else {
    // "two thousand five hundred": thousands are set aside, the rest keeps counting.
    let thousands = 0;
    while (i < words.length) {
      const word = words[i]!;
      if (word === 'hundred' && value !== null) value *= 100;
      else if (word === 'thousand' && value !== null) { thousands = value * 1000; value = 0; }
      else if (word in ONES) value = word === 'dozen' ? (value || 1) * 12 : (value ?? 0) + ONES[word]!;
      else break;
      i += 1;
    }
    if (value !== null) value += thousands;
  }
  if (value === null) return null;
  if (words[i] === 'and' && words[i + 1] === 'a' && /^(half|quarter)$/.test(words[i + 2] ?? '')) { value += words[i + 2] === 'half' ? 0.5 : 0.25; i += 3; }
  else if (words[i] === 'and' && words[i + 1] === 'half') { value += 0.5; i += 2; }
  return { value, used: i };
}

function amountAndName(text: string): { quantity: number | null; unit: Unit | null; name: string } {
  const words = text.split(' ').filter(Boolean);
  const number = readNumber(words);
  let rest = number ? words.slice(number.used) : words;
  const unit = unitOf(rest[0]);
  // "Add a bottle of water", but keep "box" when it is the product itself.
  if (unit && rest.length > 1) rest = rest.slice(1);
  while (/^(of|the|some|our|my|more)$/.test(rest[0] ?? '')) rest = rest.slice(1);
  return { quantity: number ? roundQty(number.value) : null, unit: unit && rest.length ? unit : null, name: rest.join(' ') };
}

const tidy = (name: string) => name.replace(/^(the|some|our|my|a|an)\s+/, '').replace(/\s+(please|now|today|again)$/, '').trim();
const title = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export function parseVoice(input: string): VoiceCommand {
  const text = input.toLowerCase().replace(/[’']/g, "'").replace(/(\d),(\d{3})/g, '$1$2').replace(/[?!,;]|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(please|hey|ok|okay|can you|could you)\s+/, '').replace(/\s+please$/, '');
  if (!text) return { kind: 'unknown' };

  if (/\b(expir\w*|go(es|ing)? (bad|off)|use (up )?(first|soon))\b/.test(text) && !/^(add|buy|put)\b/.test(text)) {
    const days = /(\d+|\w+) days?\b/.exec(text);
    const n = days ? (Number(days[1]) || ONES[days[1]!]) : undefined;
    return { kind: 'askExpiring', days: n ?? (/today/.test(text) ? 0 : /tomorrow/.test(text) ? 1 : /month/.test(text) ? 30 : 7) };
  }
  if (/\b(how much|what)\b.*\b(spen[dt]|expenses?|spending)\b/.test(text)) {
    return { kind: 'askSpending', period: /last month/.test(text) ? 'lastMonth' : /week/.test(text) ? 'week' : /today/.test(text) ? 'today' : 'month' };
  }
  if (/^(what('s| is| do we need).*(shopping|list|buy)|what should (i|we) buy|(show|open|read).*shopping list)/.test(text)) return { kind: 'askShopping' };

  let m = /^(?:add|put|write)\s+(.+?)\s+(?:to|on|onto|in|into)\s+(?:the |our |my )?(?:shopping|grocery)(?: list)?$/.exec(text) ?? /^(?:we need(?: to buy)?|i need(?: to buy)?|need to buy|buy)\s+(.+)$/.exec(text);
  if (m) {
    const { quantity, unit, name } = amountAndName(m[1]!);
    return tidy(name) ? { kind: 'shopping', name: title(tidy(name)), quantity: quantity || 1, unit } : { kind: 'unknown' };
  }

  m = /^(?:(?:i|we)(?:'ve| have)? )?(?:spent|paid)\s+(?:rs\.? ?|rupees |lkr )?([\w. ]+?)(?:\s+(?:rupees|lkr|rs))?(?:\s+(?:on|for)\s+(.+?))?(?:\s+(?:at|in)\s+(.+))?$/.exec(text);
  if (m) {
    const words = m[1]!.split(' ');
    const n = readNumber(words);
    const amount = n && n.used === words.length ? parseMoney(String(n.value)) : null;
    return amount ? { kind: 'expense', amount, what: m[2] ? title(tidy(m[2])) : '', store: m[3] ? title(tidy(m[3])) : '' } : { kind: 'unknown' };
  }

  m = /^(?:how much|how many)\s+(.+?)\s+(?:do we have|is there|are there|is left|are left|do i have|have we got|left)\b.*$/.exec(text) ?? /^(?:do we have|is there|are there|have we got)\s+(?:any\s+)?(.+?)(?:\s+(?:left|at home))?$/.exec(text);
  if (m) return { kind: 'askStock', name: title(tidy(m[1]!)) };

  m = /^(?:(?:i|we)(?:'ve| have)? )?(?:finished|ran out of|are out of|run out of)\s+(.+)$/.exec(text) ?? /^(.+?)\s+(?:is|are|has|have)\s+(?:all\s+)?(?:been\s+)?(?:finished|gone|over)$/.exec(text);
  if (m) {
    const { quantity, unit, name } = amountAndName(m[1]!);
    // "finished the milk" is all of it; "finished two eggs" is two.
    const counted = quantity !== null && !/^(a|an)\b/.test(m[1]!);
    return tidy(name) ? { kind: 'consume', name: title(tidy(name)), quantity: counted ? quantity : null, unit: counted ? unit : null } : { kind: 'unknown' };
  }
  m = /^(?:(?:i|we)(?:'ve| have)? )?(?:used|use|ate|drank|consumed|cooked|took|take|remove)\s+(?:up\s+)?(.+)$/.exec(text);
  if (m) {
    const { quantity, unit, name } = amountAndName(m[1]!);
    return tidy(name) ? { kind: 'consume', name: title(tidy(name)), quantity: quantity || 1, unit } : { kind: 'unknown' };
  }
  m = /^(?:(?:i|we)(?:'ve| have)? )?(?:add|added|bought|got|store|put)\s+(.+?)(?:\s+(?:to|in|into)\s+(?:the |our |my )?(?:inventory|stock|house|home|kitchen|fridge|pantry|freezer))?$/.exec(text);
  if (m) {
    const { quantity, unit, name } = amountAndName(m[1]!);
    return tidy(name) ? { kind: 'add', name: title(tidy(name)), quantity: quantity || 1, unit } : { kind: 'unknown' };
  }
  return { kind: 'unknown' };
}

const simple = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/ies$/, 'y').replace(/(oes)$/, 'o').replace(/s$/, '') : w));

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** Best matches first. `score` 1 is the same name; below about 0.6 is not offered. */
export function matchProducts<T extends { name: string }>(spoken: string, products: readonly T[]): { product: T; score: number }[] {
  const want = simple(spoken);
  const joined = want.join(' ');
  if (!joined) return [];
  return products.map((product) => {
    const have = simple(product.name);
    const name = have.join(' ');
    if (name === joined) return { product, score: 1 };
    if (want.every((w) => have.includes(w))) return { product, score: 0.9 - Math.min(0.2, (have.length - want.length) * 0.05) };
    const near = 1 - distance(name, joined) / Math.max(name.length, joined.length);
    return { product, score: near * 0.85 };
  }).filter((x) => x.score >= 0.6).sort((a, b) => b.score - a.score);
}

const SCALE: Partial<Record<Unit, { base: 'mass' | 'volume'; factor: number }>> = { kg: { base: 'mass', factor: 1000 }, g: { base: 'mass', factor: 1 }, l: { base: 'volume', factor: 1000 }, ml: { base: 'volume', factor: 1 } };
/** 500 g of something counted in kg is 0.5. Returns null when the units cannot be compared. */
export function convertQty(quantity: number, from: Unit | null, to: Unit): number | null {
  if (!from || from === to) return quantity;
  const a = SCALE[from];
  const b = SCALE[to];
  return a && b && a.base === b.base ? roundQty((quantity * a.factor) / b.factor) : null;
}
