import type { DateResolution } from '@shared/ocr/dates';

interface Box { x: number; y: number; width: number; height: number }
interface Size { width: number; height: number }

/**
 * The part of a photo that was behind the frame, with room around it, as fractions of the photo.
 * The preview fills the screen, so the sides (or top and bottom) of the photo were not visible.
 */
export function frameInPhoto(frame: Box, screen: Size, photo: Size): Box | null {
  const sideways = photo.width > photo.height !== screen.width > screen.height;
  if (!frame.width || !frame.height || !screen.width || !screen.height || !photo.width || !photo.height || sideways) return null;
  const scale = Math.max(screen.width / photo.width, screen.height / photo.height);
  const [w, h] = [Math.min(photo.width, (frame.width * 1.4) / scale), Math.min(photo.height, (frame.height * 2.4) / scale)];
  const middle = { x: photo.width / 2 + (frame.x + frame.width / 2 - screen.width / 2) / scale, y: photo.height / 2 + (frame.y + frame.height / 2 - screen.height / 2) / scale };
  const x = Math.max(0, Math.min(photo.width - w, middle.x - w / 2));
  const y = Math.max(0, Math.min(photo.height - h, middle.y - h / 2));
  return { x: x / photo.width, y: y / photo.height, width: w / photo.width, height: h / photo.height };
}

/** While reading by itself: stop and ask only when a date was read more than once. */
export function seenEnough(result: DateResolution): boolean {
  const best = result.options[0];
  if (!best || best.weak || best.derived) return false;
  const votes = best.votes ?? 1;
  return best.kind === 'expiry' ? votes >= 2 && best.confidence >= 0.6 : votes >= 3 && best.confidence >= 0.5;
}

/** EAN and UPC codes carry a check digit; a wrong reading is refused by the reader itself. */
export function surelyRead(type: string, value: string): boolean {
  return /ean|upc/i.test(type) && isChecked(value);
}
function isChecked(value: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(value)) return false;
  const sum = [...value.slice(0, -1)].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(value.at(-1));
}

/** The same code is 12 digits long on some phones and 13, with a 0 in front, on others. */
export const sameBarcode = (a: string, b: string): boolean => a === b || (/^\d{12,13}$/.test(a) && /^\d{12,13}$/.test(b) && a.padStart(13, '0') === b.padStart(13, '0'));
