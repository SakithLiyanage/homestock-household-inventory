import { env } from '../config/env';
import { logger } from '../utils/logger';

export interface BarcodeInfo {
  barcode: string;
  name: string;
  brand: string;
  size: { quantity: number; unit: string } | null;
  imageUrl: string | null;
  /** Key of one of our default categories. */
  categoryKey: string | null;
}

const CATEGORY_HINTS: [RegExp, string][] = [
  [/frozen/, 'frozen'], [/baby/, 'baby'], [/dairies|milk|cheese|yogurt|yoghurt|butter|eggs/, 'dairy'], [/meats?|fish|seafood|sausage/, 'meat'],
  [/breads?|bakery|cakes|pastr/, 'bakery'], [/spice|sauce|condiment|salt/, 'spices'], [/snack|biscuit|chocolate|crisps|candies|sweet/, 'snacks'],
  [/beverage|drink|water|juice|tea|coffee|soda/, 'beverages'], [/rice|cereal|pasta|noodle|flour|lentil|legume/, 'grains'],
  [/vegetable/, 'vegetables'], [/fruit/, 'fruits'],
];

const cache = new Map<string, { at: number; value: BarcodeInfo | null }>();
const HOUR = 3_600_000;

interface OffResponse { status?: number; product?: { product_name?: string; product_name_en?: string; brands?: string; quantity?: string; image_front_url?: string; categories_tags?: string[] } }

/** Returns null when the product is unknown; throws when the service cannot be reached. */
export async function lookupBarcode(barcode: string): Promise<BarcodeInfo | null> {
  const hit = cache.get(barcode);
  if (hit && Date.now() - hit.at < 24 * HOUR) return hit.value;
  const url = `${env.OFF_BASE_URL}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_en,brands,quantity,image_front_url,categories_tags`;
  const response = await fetch(url, { headers: { 'User-Agent': env.OFF_USER_AGENT }, signal: AbortSignal.timeout(6000) });
  if (!response.ok && response.status !== 404) {
    logger.warn({ status: response.status }, 'Open Food Facts error');
    throw new Error(`Open Food Facts answered ${response.status}`);
  }
  const body = response.status === 404 ? {} : ((await response.json()) as OffResponse);
  const p = body.product;
  const name = (p?.product_name_en || p?.product_name || '').trim().slice(0, 80);
  const size = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i.exec(p?.quantity ?? '');
  const tags = (p?.categories_tags ?? []).join(' ');
  const image = p?.image_front_url;
  const value: BarcodeInfo | null = name
    ? {
        barcode, name, brand: (p?.brands ?? '').split(',')[0]!.trim().slice(0, 60),
        size: size ? { quantity: Number(size[1]!.replace(',', '.')), unit: size[2]!.toLowerCase() } : null,
        imageUrl: image?.startsWith('https://') && image.length <= 500 ? image : null,
        categoryKey: CATEGORY_HINTS.find(([re]) => re.test(tags))?.[1] ?? null,
      }
    : null;
  if (cache.size > 5000) cache.clear();
  cache.set(barcode, { at: Date.now(), value });
  return value;
}
