import { saysWhatItIs } from '../goods';
import { parseMoney } from '../numbers';
import { findDates, findLabels, readDates, type DateResolution } from './dates';
import { rowText, titleCase, toRows, type OcrLine } from './lines';

export interface Extracted<T> { value: T; confidence: number }

export interface ProductLabel {
  name: Extracted<string> | null;
  brand: Extracted<string> | null;
  batchNumber: Extracted<string> | null;
  price: Extracted<number> | null;
  size: Extracted<{ quantity: number; unit: string }> | null;
  dates: DateResolution;
}

const NOISE =
  /(ingredient|nutrition|energy|protein|storage|store in|keep (in|refrig|away)|manufactured|marketed|distributed|imported|address|www\.|http|@|tel[: .]|hotline|\bnet\b|weight|contents|barcode|allerg|contains|serving|\bpvt\b|\bltd\b|\bplc\b|sri lanka|product of|made in|customer|halal|certified|\bsls\b|\biso\b|recycle|m\.?r\.?p|price|batch|\blot\b)/i;

const PRICE = /(?:M\.?\s*R\.?\s*P\.?|MAX(?:IMUM)?\s*RETAIL\s*PRICE|PRICE|RS\.?|LKR|රු)\s*[:.\-]?\s*(?:RS\.?|LKR|රු)?\s*[:.]?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:\.\d{1,2})?)/i;
const BATCH = /(?:\bB(?:ATCH)?\s*\.?\s*(?:NO|NUMBER|CODE|#)\b|\bBATCH\b|\bLOT(?:\s*\.?\s*(?:NO|NUMBER))?\b|\bB\.N\b)\s*[.:#\-]*\s*([A-Z0-9][A-Z0-9\-/]{1,19})/i;
const SIZE = /(?<![\d.])(\d{1,4}(?:[.,]\d{1,3})?)\s*(kg|g|gm|grams?|ml|ltr?|l|litres?|liters?)\b/i;

const UNIT: Record<string, string> = { kg: 'kg', g: 'g', gm: 'g', gram: 'g', grams: 'g', ml: 'ml', l: 'l', lt: 'l', ltr: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l' };
const round = (n: number): number => Math.round(n * 100) / 100;

function isNameLike(text: string): boolean {
  const t = text.trim();
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  return letters >= 3 && letters / t.length > 0.55 && t.length <= 48 && !NOISE.test(t) && !findLabels(t).length && !findDates(t).some((d) => d.quality >= 0.75);
}

/**
 * Package names are printed big: rank text by height, then prefer what is higher up.
 * `more` are readings prepared for small print and dots, used for the dates.
 */
export function parseProductLabel(lines: readonly OcrLine[], more: readonly (readonly OcrLine[])[] = [], today?: string): ProductLabel {
  const rows = toRows(lines);
  const full = rows.map(rowText);
  const conf = (row: OcrLine[]) => row.reduce((s, l) => s + l.confidence, 0) / Math.max(1, row.length);

  const names = lines.filter((l) => isNameLike(l.text)).sort((a, b) => b.height - a.height || a.y - b.y);
  const tallest = names[0]?.height ?? 0;
  const second = names[1];
  // One dominant headline is a strong hint; many same-size lines are a weak one.
  const dominance = !second ? 0.8 : tallest >= second.height * 1.3 ? 0.85 : 0.6;
  const headline = names[0];
  // Many packets print the brand biggest. The line that says what the product is should be the name.
  const plain = headline && !saysWhatItIs(headline.text) ? names.find((l) => l !== headline && l.height >= tallest * 0.3 && saysWhatItIs(l.text)) : undefined;
  const main = plain ?? headline;
  const other = plain ? headline : names.find((l) => l !== main && l.height >= tallest * 0.45);

  let batchNumber: ProductLabel['batchNumber'] = null;
  let price: ProductLabel['price'] = null;
  let size: ProductLabel['size'] = null;
  rows.forEach((row, i) => {
    const text = full[i]!;
    const b = BATCH.exec(text);
    if (!batchNumber && b?.[1] && /\d/.test(b[1]) && !findDates(b[1]).some((d) => d.quality >= 0.75)) batchNumber = { value: b[1].toUpperCase(), confidence: round(conf(row) * 0.85) };
    const p = PRICE.exec(text);
    const amount = p?.[1] ? parseMoney(p[1]) : null;
    if (!price && amount) price = { value: amount, confidence: round(conf(row) * 0.85) };
    const s = SIZE.exec(text);
    const unit = s?.[2] ? UNIT[s[2].toLowerCase()] : undefined;
    if (!size && s?.[1] && unit) size = { value: { quantity: Number(s[1].replace(',', '.')), unit }, confidence: round(conf(row) * 0.85) };
  });

  return {
    name: main ? { value: titleCase(main.text.trim()), confidence: round(main.confidence * (plain ? 0.75 : dominance)) } : null,
    brand: other ? { value: titleCase(other.text.trim()), confidence: round(other.confidence * 0.5) } : null,
    batchNumber, price, size,
    dates: readDates(more.length ? more : [lines], today),
  };
}
