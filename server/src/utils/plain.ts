import { Types } from 'mongoose';

/** Converts a lean MongoDB document into the JSON shape shared with the app. */
export function plain<T>(value: unknown): T {
  return convert(value) as T;
}
function convert(v: unknown): unknown {
  if (v instanceof Types.ObjectId) return v.toHexString();
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(convert);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([k]) => k !== '__v' && k !== 'syncSeq').map(([k, x]) => [k, convert(x)]));
  }
  return v;
}
