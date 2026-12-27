export interface OcrLine {
  text: string;
  /** 0–1 */
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

const midY = (l: OcrLine): number => l.y + l.height / 2;

/** Groups recognised fragments into visual rows (top→bottom, left→right). */
export function toRows(lines: readonly OcrLine[]): OcrLine[][] {
  const rows: OcrLine[][] = [];
  for (const line of [...lines].sort((a, b) => midY(a) - midY(b))) {
    const row = rows.find((r) => {
      const ref = r[0];
      return ref && Math.abs(midY(ref) - midY(line)) < Math.min(ref.height, line.height) * 0.6;
    });
    if (row) row.push(line);
    else rows.push([line]);
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x);
  return rows;
}

export const rowText = (row: readonly OcrLine[]): string => row.map((l) => l.text.trim()).join('  ');

/** Builds synthetic lines from plain text; used for manual input and tests. */
export function linesFromText(text: string, confidence = 0.95): OcrLine[] {
  return text.split('\n').filter((t) => t.trim()).map((t, i) => ({ text: t, confidence, x: 0, y: i * 40, width: t.length * 12, height: 24 }));
}

/** Packets and bills shout in capitals; mixed-case text is left as printed. */
export const titleCase = (s: string): string =>
  s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, p: string, c: string) => p + c.toUpperCase()) : s;
