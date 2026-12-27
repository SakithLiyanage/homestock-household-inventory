import { convertQty, matchProducts, parseVoice } from '@shared/voice';

describe('voice commands', () => {
  it.each([
    ['Add two kilograms of rice.', { kind: 'add', name: 'Rice', quantity: 2, unit: 'kg' }],
    ['We finished the milk.', { kind: 'consume', name: 'Milk', quantity: null, unit: null }],
    ['What expires this week?', { kind: 'askExpiring', days: 7 }],
    ['How much did we spend this month?', { kind: 'askSpending', period: 'month' }],
    ['Add onions to the shopping list.', { kind: 'shopping', name: 'Onions', quantity: 1, unit: null }],
  ])('understands the example "%s"', (text, expected) => { expect(parseVoice(text)).toEqual(expected); });

  it.each([
    ['add 2kg rice', { kind: 'add', name: 'Rice', quantity: 2, unit: 'kg' }],
    ['add half a kilo of sugar', { kind: 'add', name: 'Sugar', quantity: 0.5, unit: 'kg' }],
    ['we bought one and a half litres of milk', { kind: 'add', name: 'Milk', quantity: 1.5, unit: 'l' }],
    ['add a dozen eggs', { kind: 'add', name: 'Eggs', quantity: 12, unit: null }],
    ['add twenty five eggs to the fridge', { kind: 'add', name: 'Eggs', quantity: 25, unit: null }],
    ['used 250 grams of flour', { kind: 'consume', name: 'Flour', quantity: 250, unit: 'g' }],
    ['the bread is finished', { kind: 'consume', name: 'Bread', quantity: null, unit: null }],
    ['we need to buy three packets of tea', { kind: 'shopping', name: 'Tea', quantity: 3, unit: 'pack' }],
    ['we spent 1,250 rupees on vegetables at Keells', { kind: 'expense', amount: 125000, what: 'Vegetables', store: 'Keells' }],
    ['spent two thousand five hundred on fish', { kind: 'expense', amount: 250000, what: 'Fish', store: '' }],
    ['how much rice do we have', { kind: 'askStock', name: 'Rice' }],
    ['is there any milk left?', { kind: 'askStock', name: 'Milk' }],
    ['what expires in 3 days', { kind: 'askExpiring', days: 3 }],
    ['what expires tomorrow', { kind: 'askExpiring', days: 1 }],
    ['how much did we spend last month', { kind: 'askSpending', period: 'lastMonth' }],
    ['what is on the shopping list', { kind: 'askShopping' }],
  ])('understands "%s"', (text, expected) => { expect(parseVoice(text)).toEqual(expected); });

  it.each(['', 'hello there', 'spent a lot of money', 'add'])('does not guess for "%s"', (text) => { expect(parseVoice(text)).toEqual({ kind: 'unknown' }); });
});

describe('finding the product that was meant', () => {
  const products = [{ name: 'Red rice' }, { name: 'White rice' }, { name: 'Anchor milk powder' }, { name: 'Onions' }, { name: 'Tomatoes' }];
  it('ignores plural and case', () => {
    expect(matchProducts('onion', products)[0]).toMatchObject({ product: { name: 'Onions' }, score: 1 });
    expect(matchProducts('Tomato', products)[0]?.product.name).toBe('Tomatoes');
  });
  it('returns every candidate when it is unclear', () => { expect(matchProducts('rice', products).map((m) => m.product.name)).toEqual(['Red rice', 'White rice']); });
  it('tolerates a small mistake but not another product', () => {
    expect(matchProducts('onians', products)[0]?.product.name).toBe('Onions');
    expect(matchProducts('soap', products)).toEqual([]);
  });
});

it('converts spoken units to the product’s unit', () => {
  expect(convertQty(500, 'g', 'kg')).toBe(0.5);
  expect(convertQty(2, null, 'pack')).toBe(2);
  expect(convertQty(2, 'kg', 'pcs')).toBeNull();
});
