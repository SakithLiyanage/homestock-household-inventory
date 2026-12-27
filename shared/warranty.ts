import { addMonths, diffDays } from './dates';
import type { Warranty } from './types';

/** Lengths shops usually give, in months. */
export const WARRANTY_TERMS = [3, 6, 12, 24, 36, 60] as const;
export const ENDING_SOON_DAYS = 30;
/** Early enough to find the bill and go to the shop, and once more on the last day. */
export const WARRANTY_REMIND_DAYS = [7, 0] as const;

export type WarrantyState = 'ending' | 'covered' | 'ended';
/** The last day still counts, so 0 days left is covered. */
export const warrantyDaysLeft = (w: Pick<Warranty, 'endsOn'>, today: string): number => diffDays(today, w.endsOn);
export function warrantyState(w: Pick<Warranty, 'endsOn'>, today: string): WarrantyState {
  const left = warrantyDaysLeft(w, today);
  return left < 0 ? 'ended' : left <= ENDING_SOON_DAYS ? 'ending' : 'covered';
}
/** The usual length these dates stand for, or null when the end was chosen by hand. */
export const termOf = (from: string, endsOn: string): number | null => WARRANTY_TERMS.find((m) => addMonths(from, m) === endsOn) ?? null;

/** 'keep' leaves the end as it was; 'other' is a date chosen by hand; otherwise a number of months. */
export interface Term { choice: string | null; other: string | null }
export function termFrom(from: string, endsOn: string): Term {
  const months = termOf(from, endsOn);
  return months ? { choice: String(months), other: null } : { choice: 'other', other: endsOn };
}
export function endOf({ choice, other }: Term, from: string, keep?: string): string | null {
  if (choice === 'keep') return keep ?? null;
  return choice === 'other' ? other : choice ? addMonths(from, Number(choice)) : null;
}

/** What needs attention first: still covered by end date, then the ended ones, latest on top. */
export const sortWarranties = <T extends Pick<Warranty, 'endsOn' | 'name'>>(list: readonly T[], today: string): T[] =>
  [...list].sort((a, b) => {
    const [endedA, endedB] = [a.endsOn < today, b.endsOn < today];
    if (endedA !== endedB) return endedA ? 1 : -1;
    return (endedA ? b.endsOn.localeCompare(a.endsOn) : a.endsOn.localeCompare(b.endsOn)) || a.name.localeCompare(b.name);
  });
export function searchWarranties<T extends Pick<Warranty, 'name' | 'shop' | 'serial' | 'notes'>>(list: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((w) => { const text = `${w.name} ${w.shop} ${w.serial} ${w.notes}`.toLowerCase(); return words.every((x) => text.includes(x)); });
}
