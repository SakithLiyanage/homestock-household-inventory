import { extractDates, findDates, mergeReadings, monthFrom, readDates, resolveDates } from '@shared/ocr/dates';
import { frameInPhoto, sameBarcode, seenEnough, surelyRead } from '@/features/scanner/reading';
import { linesFromText, type OcrLine } from '@shared/ocr/lines';
import { guessCategory, looksLikeSame } from '@shared/goods';
import { parseProductLabel } from '@shared/ocr/product';
import { parseReceipt } from '@shared/ocr/receipt';

const read = (text: string) => resolveDates(extractDates(linesFromText(text)));
const values = (text: string) => findDates(text).map((d) => d.date.value);

describe('date formats', () => {
  test.each([
    ['14/03/2027', '2027-03-14'], ['14.03.27', '2027-03-14'], ['14-03-2027', '2027-03-14'], ['14 03 2027', '2027-03-14'],
    ['2027-03-14', '2027-03-14'], ['2027/3/14', '2027-03-14'], ['14 MAR 2027', '2027-03-14'], ['14MAR27', '2027-03-14'],
    ['Mar 14, 2027', '2027-03-14'], ['14 September 2027', '2027-09-14'], ['03/2027', '2027-03'], ['MAR 2027', '2027-03'],
    ['MAR/27', '2027-03'], ['29.02.2028', '2028-02-29'], ['14032027', '2027-03-14'],
    ['03/25/2027', '2027-03-25'], // cannot be day-first
    ['I4/O3/2O27', '2027-03-14'], // letters misread as digits
  ])('%s → %s', (text, expected) => expect(values(text)).toEqual([expected]));

  test.each(['31/02/2027', '45/13/2027', '29.02.2027', 'SOIL BIO', '4791234567890', '0112 345 678', 'Rs. 450.00', '1.5 kg'])('ignores %s', (text) => {
    expect(values(text)).toEqual([]);
  });
});

describe('what a date means', () => {
  test('tells manufacture and expiry apart on separate lines', () => {
    const r = read('MFG: 14/01/2026\nEXP: 14/07/2027');
    expect(r.status).toBe('confident');
    expect(r.expiry!.date).toEqual({ value: '2027-07-14', precision: 'day' });
    expect(r.manufacture!.date.value).toBe('2026-01-14');
  });
  test('reads both from one line, in either order', () => {
    expect(read('MFD 20.01.26 EXP 20.01.27').expiry!.date.value).toBe('2027-01-20');
    expect(read('EXP 20.01.27 MFD 20.01.26').expiry!.date.value).toBe('2027-01-20');
  });
  test('handles labels grouped before the dates', () => {
    const c = extractDates(linesFromText('MFG / EXP  20.01.2026  20.01.2027'));
    expect(c.find((x) => x.kind === 'expiry')!.date.value).toBe('2027-01-20');
    expect(c.find((x) => x.kind === 'manufacture')!.date.value).toBe('2026-01-20');
  });
  test('uses the label above a date in the same column', () => {
    const at = (text: string, x: number, y: number): OcrLine => ({ text, x, y, width: 120, height: 24, confidence: 0.95 });
    const c = extractDates([at('MFG', 0, 0), at('EXP', 300, 0), at('20/01/2026', 5, 40), at('20/01/2027', 305, 40)]);
    expect(c.find((x) => x.kind === 'expiry')!.date.value).toBe('2027-01-20');
    expect(c.find((x) => x.kind === 'manufacture')!.date.value).toBe('2026-01-20');
  });
  test.each(['BEST BEFORE 20 MAR 2027', 'USE BY 20/03/2027', 'BBE: 20.03.2027', 'Expiry Date 2027-03-20', 'EXP.DATE:20.03.2027', 'EXP20/03/2027'])('%s', (text) => {
    expect(extractDates(linesFromText(text))[0]).toMatchObject({ kind: 'expiry', date: { value: '2027-03-20' } });
  });
  test('keeps month-only labels month-only', () => {
    expect(read('EXP 03/2027').expiry!.date).toEqual({ value: '2027-03', precision: 'month' });
  });
  test('does not mix up a packing date', () => {
    expect(extractDates(linesFromText('PKD 20/03/2026'))[0]!.kind).toBe('packaging');
    expect(read('PKD 20/03/2026').status).toBe('none');
  });
});

describe('never guesses', () => {
  test('a manufacturing date alone is not an expiry date', () => {
    const r = read('MFG 20/03/2026');
    expect(r.expiry).toBeNull();
    expect(r.options).toHaveLength(0);
  });
  test('unlabelled dates are offered, not chosen', () => {
    const r = read('20/01/2026\n20/01/2027');
    expect(r.status).toBe('choose');
    expect(r.expiry).toBeNull();
    expect(r.options.map((o) => o.date.value)).toEqual(['2027-01-20', '2026-01-20']);
  });
  test('asks when day and month could be swapped', () => {
    const r = read('EXP 04/05/2027');
    expect(r.status).toBe('choose');
    expect(r.options[0]).toMatchObject({ ambiguous: true, date: { value: '2027-05-04' } });
  });
  test('asks when the text was hard to read', () => {
    expect(resolveDates(extractDates(linesFromText('EXP 20/03/2027', 0.5))).status).toBe('choose');
  });
  test('asks when expiry would be before manufacture', () => {
    expect(read('MFG 20/03/2028\nEXP 20/03/2027').status).toBe('choose');
  });
  test('asks when two expiry dates are printed', () => {
    expect(read('EXP 20/03/2027\nEXP 21/04/2028').status).toBe('choose');
  });
  test('works out "best before N months" but asks for confirmation', () => {
    const r = read('MFG 31/01/2026\nBEST BEFORE 6 MONTHS FROM MANUFACTURE');
    expect(r.status).toBe('choose');
    expect(r.options[0]).toMatchObject({ derived: true, date: { value: '2026-07-31' } });
  });
});

describe('dates as printers and phones really give them', () => {
  const TODAY = '2026-12-27';
  // Texts marked * were returned by the recogniser for real photos and samples of printed packets.
  const best = (text: string, confidence = 0.75) => readDates([linesFromText(text, confidence)], TODAY).options[0]?.date.value;
  test.each([
    ['EXP 04NOV2 027 14:32', '2027-11-04'], ['EXF 04/2028', '2028-04'], ['EKP:21/07/2027', '2027-07-21'], ['EXP 13.C6.27', '2027-06-13'], ['Ep.C3.08.2027/ 4723', '2027-08-03'], // *
    ["EXP:17,'06/28", '2028-06-17'], ['EXP 03 2028', '2028-03'], ['MFD 03 2026\nEXP 03 2028', '2028-03'], ['MFD20261015EXP20271014', '2027-10-14'], ['MFG  EXP\n130826  120827', '2027-08-12'], // *
    ['E 21.10.27\nM 21.10.26', '2027-10-21'], ['EXP. DT. : JUN. 2028', '2028-06'], ['Date of Exp.: 18-07-2027', '2027-07-18'], ['Best before end: See lid\n14 AUG 2027', '2027-08-14'], // *
    ['EXP 14 0CT 2027', '2027-10-14'], ['EXP 14N0V27', '2027-11-14'], ['BBE 27/10/14', '2027-10-14'], ['2027.09.17 K3', '2027-09-17'], ['EXPIRES ON 20.03.2027', '2027-03-20'],
  ])('%s → %s', (text, expected) => expect(best(text)).toBe(expected));

  test('sharp print next to its label is believed', () => {
    // The recogniser scores perfect readings about 0.75.
    expect(readDates([linesFromText('MFD 22.09.2026\nEXP 21.03.2027', 0.75)], TODAY)).toMatchObject({ status: 'confident', expiry: { date: { value: '2027-03-21' } } });
  });
  test('without labels the later date comes first, but is not chosen', () => {
    const r = readDates([linesFromText('29/01/2026 02:48\n29/07/2028 900240', 0.75)], TODAY);
    expect(r.status).toBe('choose');
    expect(r.options.map((o) => o.date.value)).toEqual(['2028-07-29', '2026-01-29']);
  });
  test('a loose form without a label is offered only when there is nothing better', () => {
    expect(best('03 2026\n03 2028')).toBe('2028-03');
    expect(readDates([linesFromText('EXP 21.03.2027\nL 140327')], TODAY).options).toHaveLength(1);
  });
  test('six digits that can be read two ways are both offered', () => {
    const r = readDates([linesFromText('EXP 280831')], TODAY);
    expect(r.status).toBe('choose');
    expect(r.options.map((o) => o.date.value).sort()).toEqual(['2028-08-31', '2031-08-28']);
  });
  test('the date in pieces on one row is put together', () => {
    const at = (text: string, x: number): OcrLine => ({ text, x, y: 0, width: 80, height: 24, confidence: 0.75 });
    expect(readDates([[at('/ 2027', 300), at('EXP', 0), at('20 / 03', 150)]], TODAY)).toMatchObject({ status: 'confident', expiry: { date: { value: '2027-03-20' } } });
  });
  test('one date that can only be day first settles the other', () => {
    expect(readDates([linesFromText('MFD 20/01/2026\nEXP 05/01/2028')], TODAY)).toMatchObject({ status: 'confident', expiry: { date: { value: '2028-01-05' } } });
  });
  test('"Manufactured by" is not a date label', () => {
    expect(readDates([linesFromText('Manufactured by Lanka Foods\n21.03.2027')], TODAY).options[0]).toMatchObject({ kind: 'unknown', date: { value: '2027-03-21' } });
  });
  test.each(['4 792024 013204  Hotline 0112 345 678', 'Energy 480 kcal  Protein 7.2 g  Fat 18.5 g', '2g  45g  15', '1.5 kg x 2 = 3.0', 'Cert no. 9720102', 'Rs. 1,240.00', '1800-56-56-56'])('no date in %s', (text) => {
    expect(readDates([linesFromText(text)], TODAY).options).toEqual([]);
  });
  test.each([['0CT', 10], ['JU1', 7], ['MAV', 5], ['0EC', 12], ['5EP', 9], ['AU6', 8], ['JUH', undefined], ['XYZ', undefined]])('month %s', (word, month) => expect(monthFrom(word)?.month).toBe(month));

  describe('several readings of one packet', () => {
    const say = (...texts: string[]) => readDates(texts.map((t) => linesFromText(t, 0.75)), TODAY);
    test('a wrong digit in one of four does not win', () => {
      expect(say('EXP 28.11.2027', 'EXP 28.11.2027', 'EXP 25.11.2027', 'EXP 28.11.2027')).toMatchObject({ status: 'confident', expiry: { date: { value: '2027-11-28' }, votes: 3 } });
    });
    test('when readings disagree, the user chooses', () => {
      const r = say('EXP 28.11.2027', 'EXP 25.11.2027');
      expect(r.status).toBe('choose');
      expect(r.options).toHaveLength(2);
    });
    test('a label seen once is enough to know what the date means', () => {
      expect(say('28.11.2027', 'EXP 28.11.2027').options[0]!.kind).toBe('expiry');
      expect(mergeReadings([extractDates(linesFromText('EXP 28.11.2027')), extractDates(linesFromText('MFD 28.11.2027'))])[0]!.kind).toBe('unknown');
    });
    test('part of a date does not compete with the whole', () => {
      expect(say('EXP 14 03 2027', 'EXP 03 2027').options.map((o) => o.date.value)).toEqual(['2027-03-14']);
    });
    test('reading by itself waits until a date was seen twice', () => {
      expect(seenEnough(say('EXP 28.11.2027'))).toBe(false);
      expect(seenEnough(say('EXP 28.11.2027', 'EXP 28.11.2027'))).toBe(true);
      expect(seenEnough(say('28.11.2027', '28.11.2027'))).toBe(false);
      expect(seenEnough(say('28.11.2027', '28.11.2027', '28.11.2027'))).toBe(true);
      expect(seenEnough(say('MFD 28.11.2026', 'MFD 28.11.2026', 'MFD 28.11.2026'))).toBe(false);
    });
  });
});

describe('the frame and barcodes', () => {
  test('finds the frame in the photo', () => {
    const r = frameInPhoto({ x: 100, y: 400, width: 200, height: 100 }, { width: 400, height: 900 }, { width: 3000, height: 4000 })!;
    expect(r.x + r.width / 2).toBeCloseTo(0.5);
    expect(r.y + r.height / 2).toBeCloseTo(0.5);
    expect(r.width * 3000).toBeCloseTo(200 * 1.4 * (4000 / 900));
    const high = frameInPhoto({ x: 100, y: 0, width: 200, height: 100 }, { width: 400, height: 900 }, { width: 3000, height: 4000 })!;
    expect(high.y).toBe(0);
    expect(frameInPhoto({ x: 100, y: 400, width: 200, height: 100 }, { width: 400, height: 900 }, { width: 4000, height: 3000 })).toBeNull();
  });
  test('codes without a check digit are read twice', () => {
    expect(surelyRead('ean13', '4792024013204')).toBe(false);
    expect(surelyRead('ean13', '7290006374684')).toBe(true);
    expect(surelyRead('code128', 'A1234')).toBe(false);
    expect(sameBarcode('012345678905', '0012345678905')).toBe(true);
    expect(sameBarcode('4791234567890', '4791234567891')).toBe(false);
  });
});

describe('product labels', () => {
  const label: OcrLine[] = [
    { text: 'ANCHOR', x: 60, y: 20, width: 200, height: 50, confidence: 0.97 },
    { text: 'FULL CREAM MILK POWDER', x: 20, y: 100, width: 500, height: 80, confidence: 0.95 },
    { text: 'Net weight 400g', x: 20, y: 220, width: 150, height: 22, confidence: 0.93 },
    { text: 'Ingredients: milk solids, vitamins', x: 20, y: 260, width: 300, height: 18, confidence: 0.9 },
    { text: 'B.NO: AB1234', x: 20, y: 300, width: 160, height: 20, confidence: 0.92 },
    { text: 'MRP Rs. 1,240.00', x: 20, y: 330, width: 180, height: 20, confidence: 0.92 },
    { text: 'EXP: 20/11/2027', x: 20, y: 360, width: 180, height: 20, confidence: 0.92 },
  ];
  test('extracts name, brand, size, batch, price and expiry', () => {
    const r = parseProductLabel(label);
    expect(r.name!.value).toBe('Full Cream Milk Powder');
    expect(r.brand!.value).toBe('Anchor');
    expect(r.size!.value).toEqual({ quantity: 400, unit: 'g' });
    expect(r.batchNumber!.value).toBe('AB1234');
    expect(r.price!.value).toBe(124000);
    expect(r.dates.expiry!.date.value).toBe('2027-11-20');
    expect(r.name!.confidence).toBeGreaterThan(r.brand!.confidence);
  });
  test('a brand printed biggest does not become the name', () => {
    const r = parseProductLabel(label.map((l) => (l.text === 'ANCHOR' ? { ...l, height: 150 } : l)));
    expect(r.name!.value).toBe('Full Cream Milk Powder');
    expect(r.brand!.value).toBe('Anchor');
  });
  test.each([
    ['Red rice', 'grains'], ['Coconut', 'vegetables'], ['Coconut oil', 'spices'], ['King coconut', 'beverages'], ['Full cream milk powder', 'dairy'], ['Sunlight soap', 'cleaning'],
    ['Lux soap', 'personal'], ['Green chillies', 'vegetables'], ['Chilli powder', 'spices'], ['Eggs', 'dairy'], ['Eggplant', null], ['Cream crackers', 'snacks'], ['Zebra', null],
  ])('suggests a category for %s', (name, key) => expect(guessCategory(name)).toBe(key));
  test('returns nothing rather than noise', () => {
    const r = parseProductLabel(linesFromText('www.example.com\n4791234567890\nStore in a cool dry place'));
    expect(r.name).toBeNull();
    expect(r.price).toBeNull();
  });
});

describe('receipts', () => {
  test('reads store, date, items and total', () => {
    const r = parseReceipt(linesFromText(`KEELLS SUPER
No 12 Galle Road
Date: 26/12/2026 18:20
RED ONIONS 1.500 kg x 320.00  480.00
1 SUNLIGHT SOAP 2 x 95.00 190.00
ANCHOR MILK 400G
  1,240.00
SUB TOTAL 1,910.00
TOTAL 1,910.00
CASH 2,000.00
CHANGE 90.00`));
    expect(r.store).toBe('Keells Super');
    expect(r.date).toBe('2026-12-26');
    expect(r.items).toEqual([
      { name: 'Red Onions', quantity: 1.5, unitPrice: 32000, total: 48000 },
      { name: 'Sunlight Soap', quantity: 2, unitPrice: 9500, total: 19000 },
      { name: 'Anchor Milk 400g', quantity: 1, unitPrice: 124000, total: 124000 },
    ]);
    expect(r.total).toBe(191000);
    expect(r.balanced).toBe(true);
  });
  test('reads a quantity column and a discount that explains the total', () => {
    const r = parseReceipt(linesFromText('CITY MART\nNESTOMALT 400G 1 780.00\nEGGS LARGE 10S 2 1,100.00\nSUB TOTAL 1,880.00\nDISCOUNT 80.00\nNET TOTAL 1,800.00\nCASH 2,000.00'));
    expect(r.items).toEqual([
      { name: 'Nestomalt 400g', quantity: 1, unitPrice: 78000, total: 78000 },
      { name: 'Eggs Large 10s', quantity: 2, unitPrice: 55000, total: 110000 },
    ]);
    expect(r).toMatchObject({ discount: 8000, total: 180000, balanced: true });
  });
  test('a number that is part of one name is not a quantity', () => {
    expect(parseReceipt(linesFromText('CITY MART\nCREAM SODA 7 200.00\nRICE 500.00\nTOTAL 700.00')).items[0]).toMatchObject({ name: 'Cream Soda 7', quantity: 1 });
  });
  test('a name that ends in "rs" keeps it', () => {
    expect(parseReceipt(linesFromText('CITY MART\nCREAM CRACKERS 350.00\nRED RICE Rs.500.00\nTOTAL 850.00')).items.map((i) => i.name)).toEqual(['Cream Crackers', 'Red Rice']);
  });
  test('"x1" is not part of the name', () => {
    expect(parseReceipt(linesFromText('TEST ELECTRICALS\nLED BULB 9W  x1\n  Rs 950.00\nTOTAL Rs 950.00')).items).toEqual([{ name: 'Led Bulb 9w', quantity: 1, unitPrice: 95000, total: 95000 }]);
  });
  test('says so when the lines do not add up', () => {
    expect(parseReceipt(linesFromText('SHOP NAME\nRICE 500.00\nTOTAL 900.00')).balanced).toBe(false);
  });
});

test.each([['Milk Powder 400g', 'Full Cream Milk Powder 400 g', true], ['Milk Powder 400g', 'Milk Powder', true], ['ri', 'Rice', false], ['Rice', 'Sugar', false], ['හාල් 1kg', 'හාල් 1 kg', true]])(
  'suggests a known product: %s / %s', (a, b, same) => expect(looksLikeSame(a, b)).toBe(same));
