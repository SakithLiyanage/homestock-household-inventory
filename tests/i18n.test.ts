/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROWS } from '../src/i18n/strings';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const root = join(__dirname, '..');
const source = [...files(join(root, 'app')), ...files(join(root, 'src')), join(root, 'shared/types.ts')]
  .filter((f) => !f.includes('i18n')).map((f) => readFileSync(f, 'utf8').replace(/\\'/g, "'")).join('\n');
const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('translations', () => {
  test('every translated text is still used in the app', () => {
    expect(ROWS.map((r) => r[0]).filter((k) => !source.includes(`'${k}'`))).toEqual([]);
  });
  test('placeholders survive translation', () => {
    expect(ROWS.filter((r) => String(holes(r[0])) !== String(holes(r[1])) || String(holes(r[0])) !== String(holes(r[2]))).map((r) => r[0])).toEqual([]);
  });
  test('no text is listed twice or left in the wrong script', () => {
    expect(new Set(ROWS.map((r) => r[0])).size).toBe(ROWS.length);
    expect(ROWS.filter((r) => !/[\u0D80-\u0DFF]/.test(r[1]) || /[\u0B80-\u0BFF]/.test(r[1]) || !/[\u0B80-\u0BFF]/.test(r[2]) || /[\u0D80-\u0DFF]/.test(r[2])).map((r) => r[0])).toEqual([]);
  });
});
