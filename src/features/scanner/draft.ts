import { create } from 'zustand';
import type { FlexibleDate } from '@shared/dates';
import { moneyToInput } from '@shared/numbers';
import type { DateCandidate } from '@shared/ocr/dates';
import type { ProductLabel } from '@shared/ocr/product';
import type { ReceiptScan } from '@shared/ocr/receipt';
import { UNITS, type Product, type Unit } from '@shared/types';
import type { Photo } from '@/features/inventory/PhotoField';

export type Field = 'name' | 'brand' | 'expiry' | 'manufactureDate' | 'price' | 'batchNumber';
export interface ProductDraft {
  /** Set when adding stock to something the household already has. */
  productId: string | null;
  photo: Photo;
  name: string;
  brand: string;
  barcode: string;
  categoryId: string | null;
  categoryKey: string | null;
  quantity: number;
  unit: Unit;
  expiry: FlexibleDate | null;
  manufactureDate: FlexibleDate | null;
  /** Dates seen on the packet that the user has not chosen between yet. */
  dateOptions: DateCandidate[];
  price: string;
  purchaseDate: string | null;
  locationId: string | null;
  batchNumber: string;
  notes: string;
  store: string;
  recordExpense: boolean;
  /** How sure the scanner was, 0–1. Fields the user edits are removed. */
  confidence: Partial<Record<Field, number>>;
}

const blank = (): ProductDraft => ({
  productId: null, photo: null, name: '', brand: '', barcode: '', categoryId: null, categoryKey: null, quantity: 1, unit: 'pcs', expiry: null, manufactureDate: null, dateOptions: [],
  price: '', purchaseDate: null, locationId: null, batchNumber: '', notes: '', store: '', recordExpense: true, confidence: {},
});

interface DraftState { draft: ProductDraft; receipt: { scan: ReceiptScan; uri: string } | null }
/** Shared by the scanner and the confirmation form, so several scans can fill in one product. */
export const useDraft = create<DraftState>(() => ({ draft: blank(), receipt: null }));
export const startDraft = (values: Partial<ProductDraft> = {}) => useDraft.setState({ draft: { ...blank(), ...values } });
export const setDraft = (values: Partial<ProductDraft>) => useDraft.setState((s) => ({ draft: { ...s.draft, ...values } }));

/** An edit by the user: the scanner's confidence no longer applies. */
export function editDraft(values: Partial<ProductDraft>): void {
  useDraft.setState((s) => {
    const confidence = { ...s.draft.confidence };
    for (const key of Object.keys(values)) delete confidence[key as Field];
    return { draft: { ...s.draft, ...values, confidence } };
  });
}

export const draftFromProduct = (p: Product): Partial<ProductDraft> => ({
  productId: p._id, name: p.name, brand: p.brand, barcode: p.barcode ?? '', categoryId: p.categoryId, unit: p.unit, locationId: p.defaultLocationId, photo: p.imageUrl ? { url: p.imageUrl } : null,
});

/** 5 kg of rice is counted in kilograms, but a 400 g packet is simply one packet. */
export function sizeToStock(size: { quantity: number; unit: string } | null, name: string): Pick<ProductDraft, 'quantity' | 'unit' | 'name'> {
  if (!size) return { quantity: 1, unit: 'pcs', name };
  const unit = size.unit as Unit;
  if ((unit === 'kg' || unit === 'l') && UNITS.includes(unit)) return { quantity: size.quantity, unit, name };
  const label = `${size.quantity}${size.unit}`;
  const has = name.replace(/\s/g, '').toLowerCase().includes(label.replace(/\s/g, '').toLowerCase());
  return { quantity: 1, unit: 'pack', name: has || !name ? name : `${name} ${label}`.slice(0, 80) };
}

/** Fills only what is still empty: earlier answers and the user's own typing win. */
export function applyLabel(label: ProductLabel, photoUri: string): void {
  const { draft: d } = useDraft.getState();
  const confidence = { ...d.confidence };
  const next: Partial<ProductDraft> = { dateOptions: label.dates.status === 'choose' ? label.dates.options : [] };
  if (!d.photo) next.photo = { uri: photoUri };
  if (!d.name && label.name) {
    Object.assign(next, sizeToStock(label.size?.value ?? null, label.name.value));
    confidence.name = label.name.confidence;
  }
  if (!d.brand && label.brand) { next.brand = label.brand.value; confidence.brand = label.brand.confidence; }
  if (!d.batchNumber && label.batchNumber) { next.batchNumber = label.batchNumber.value; confidence.batchNumber = label.batchNumber.confidence; }
  if (!d.price && label.price) { next.price = moneyToInput(label.price.value); confidence.price = label.price.confidence; }
  if (!d.expiry && label.dates.expiry) { next.expiry = label.dates.expiry.date; confidence.expiry = label.dates.expiry.confidence; }
  if (!d.manufactureDate && label.dates.manufacture) { next.manufactureDate = label.dates.manufacture.date; confidence.manufactureDate = label.dates.manufacture.confidence; }
  setDraft({ ...next, confidence });
}
