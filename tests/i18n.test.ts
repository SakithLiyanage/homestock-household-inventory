/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { formatDay } from '../shared/dates';
import { t } from '../src/i18n';
import { MESSAGES, SINHALA } from '../src/i18n/sinhala';
import { ROWS, STRINGS } from '../src/i18n/strings';
import { useSettings } from '../src/stores/settings';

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

  test('Sinhala: nothing is unused, listed twice, or missing a value', () => {
    const shared = `${source}\n${files(join(root, 'shared')).map((f) => readFileSync(f, 'utf8')).join('\n')}`;
    expect(SINHALA.map((r) => r[0]).filter((k) => !shared.includes(`'${k}'`))).toEqual([]);
    const all = [...ROWS, ...SINHALA, ...MESSAGES].map((r) => r[0]);
    expect(all.filter((k, i) => all.indexOf(k) !== i)).toEqual([]);
    expect([...SINHALA, ...MESSAGES].filter((r) => String(holes(r[0])) !== String(holes(r[1]))).map((r) => r[0])).toEqual([]);
    expect([...SINHALA, ...MESSAGES].filter((r) => /[a-z]/i.test(r[0].replace(/\{\w+\}/g, '')) && !/[\u0D80-\u0DFF]/.test(r[1])).map((r) => r[0])).toEqual([]);
  });

  test('every text on a screen has Sinhala', () => {
    const missing = new Set<string>();
    const literals = (n: ts.Node): string[] => ts.isStringLiteralLike(n) ? [n.text]
      : ts.isConditionalExpression(n) ? [...literals(n.whenTrue), ...literals(n.whenFalse)]
        : ts.isParenthesizedExpression(n) ? literals(n.expression) : ts.isBinaryExpression(n) ? literals(n.right) : [];
    for (const file of [...files(join(root, 'app')), ...files(join(root, 'src'))]) {
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 't' && n.arguments[0]) {
          for (const key of literals(n.arguments[0])) if (key && !STRINGS.si[key]) missing.add(key);
        }
        // Tables of texts such as TITLE or HELP, and the validation messages of forms.
        if (ts.isPropertyAssignment(n) && ts.isStringLiteralLike(n.initializer) && /^[A-Z][a-z’]*( [^/]*)?$/.test(n.initializer.text) && !STRINGS.si[n.initializer.text]) missing.add(n.initializer.text);
        n.forEachChild(visit);
      };
      visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));
    }
    expect([...missing].filter((k) => !['English', 'Phone', 'Bearer'].includes(k))).toEqual([]);
  });

  test('messages from the server and the shared rules have Sinhala', () => {
    useSettings.setState({ language: 'si' });
    const texts = [...files(join(root, 'server/src')), ...files(join(root, 'shared'))].flatMap((f) => {
      const code = readFileSync(f, 'utf8');
      return [...code.matchAll(/(?:CommandError\('\w+', |badRequest\(|forbidden\(|notFound\(|conflict\(|unauthorized\(|limited\(|reject\((?:'\w+', )?|HttpError\(\d+, '\w+', )(['`])(.+?)\1/g)].map((m) => (m[2] ?? '').replace(/\$\{(\w+)\}/g, (_, name: string) => (name === 'label' ? 'product' : '7')).replace(/\$\{[^}]+\}/g, 'X'));
    }).filter((x) => / /.test(x));
    expect(texts.length).toBeGreaterThan(45);
    expect([...new Set(texts)].filter((x) => t(x.replace(/7 (?=X of)/, '7 ').replace('at most X', 'at most 7')) === x && !/refreshed|Unknown/.test(x))).toEqual([]);
  });

  test('values inside a message are translated too, and names are left alone', () => {
    useSettings.setState({ language: 'si' });
    expect(t('Only 2 bottle of Milk left')).toBe('Milk ඉතිරි 2 බෝතල් පමණයි');
    expect(t('This list no longer exists')).toBe('මේ ලැයිස්තුව තවදුරටත් නැත');
    expect(t('Already in Fridge')).toBe('දැනටමත් ඇත්තේ: ශීතකරණය');
    expect(t('Rice expires in 1 day')).toBe('Rice හෙට කල් ඉකුත් වේ');
    expect(t('Rice expires in 7 days')).toBe('Rice දින 7කින් කල් ඉකුත් වේ');
    expect(t('1.5 kg · 30 Dec 2026')).toBe('1.5 kg · 30 දෙසැ 2026');
    expect(t('Rs 40,000 of Rs 45,000 spent.')).toBe('Rs 45,000 න් Rs 40,000 වියදම් කළා.');
    expect(t('Kamala added Milk to the shopping list.')).toBe('Kamala සාප්පු ලැයිස්තුවට Milk එක් කළා.');
    expect(formatDay('2026-12-30')).toBe('30 දෙසැ 2026');
    useSettings.setState({ language: 'en' });
    expect(t('Only 2 bottle of Milk left')).toBe('Only 2 bottle of Milk left');
    expect(formatDay('2026-12-30')).toBe('30 Dec 2026');
  });
});
