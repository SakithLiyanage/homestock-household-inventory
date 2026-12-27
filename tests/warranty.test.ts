import { commandSchemas, type CommandName } from '@shared/schemas';
import type { Warranty } from '@shared/types';
import { endOf, searchWarranties, sortWarranties, termFrom, termOf, warrantyDaysLeft, warrantyState } from '@shared/warranty';
import { applyOperation, emptyView, type View } from '@/database/replica';
import { warrantyPhoto } from '@/features/warranty/photos';

const hex = (n: number) => n.toString(16).padStart(24, '0');
const H = hex(1), U = hex(2), W = hex(3);
const who = { householdId: H, userId: U };
let next = 100;
const run = (view: View, type: CommandName, payload: object) => applyOperation(view, { opId: `op-${next}`, type, payload, createdAt: '2026-12-27T06:00:00.000Z' }, who, () => hex(next++));
const bulb = { _id: W, name: 'LED bulb', boughtOn: '2026-12-27', endsOn: '2027-06-27', shop: 'Singer' };

describe('warranty dates', () => {
  test('the last day still counts', () => {
    const w = { endsOn: '2027-01-10' };
    expect([warrantyState(w, '2026-12-01'), warrantyState(w, '2026-12-27'), warrantyState(w, '2027-01-10'), warrantyState(w, '2027-01-11')]).toEqual(['covered', 'ending', 'ending', 'ended']);
    expect(warrantyDaysLeft(w, '2027-01-10')).toBe(0);
  });
  test('a chosen length gives the end date, also at the end of a month', () => {
    expect(endOf({ choice: '3', other: null }, '2026-11-30')).toBe('2027-02-28');
    expect(endOf({ choice: '12', other: null }, '2026-12-27')).toBe('2027-12-27');
    expect(endOf({ choice: 'keep', other: null }, '2026-12-27', '2027-01-01')).toBe('2027-01-01');
    expect([endOf({ choice: null, other: null }, '2026-12-27'), endOf({ choice: 'other', other: null }, '2026-12-27')]).toEqual([null, null]);
  });
  test('opening a saved warranty shows the length it was saved with', () => {
    expect(termOf('2026-12-27', '2027-06-27')).toBe(6);
    expect(termFrom('2026-12-27', '2027-06-27').choice).toBe('6');
    expect(termFrom('2026-12-27', '2027-06-20')).toEqual({ choice: 'other', other: '2027-06-20' });
  });
  test('covered ones come first, soonest on top; ended ones last, latest on top', () => {
    const w = (name: string, endsOn: string) => ({ name, endsOn, shop: '', serial: '', notes: '' });
    const list = [w('old', '2025-01-01'), w('phone', '2028-01-01'), w('gone', '2026-12-01'), w('bulb', '2027-01-01')];
    expect(sortWarranties(list, '2026-12-27').map((x) => x.name)).toEqual(['bulb', 'phone', 'gone', 'old']);
    expect(searchWarranties([{ ...w('LED bulb', ''), shop: 'Singer' }, w('Iron', '')], 'singer bul').map((x) => x.name)).toEqual(['LED bulb']);
  });
});

describe('warranty changes on the phone', () => {
  test('save, edit, replace and delete', async () => {
    let view = await run(emptyView(), 'warranty.create', bulb);
    expect(view.warranties[W]).toMatchObject({ name: 'LED bulb', price: null, billUrl: null, replacedOn: [], createdBy: U });
    view = await run(view, 'warranty.update', { warrantyId: W, changes: { price: 95000 }, base: { price: null } });
    view = await run(view, 'warranty.replace', { warrantyId: W, day: '2027-03-01', endsOn: '2027-06-27' });
    view = await run(view, 'warranty.replace', { warrantyId: W, day: '2027-02-01', endsOn: '2027-08-01' });
    expect(view.warranties[W]).toMatchObject({ price: 95000, replacedOn: ['2027-02-01', '2027-03-01'], endsOn: '2027-08-01' });
    view = await run(view, 'warranty.delete', { warrantyId: W });
    expect(view.warranties[W]).toBeUndefined();
    expect(Object.values(view.auditLogs).map((a) => a.type).sort()).toEqual(['warranty.added', 'warranty.deleted', 'warranty.replaced', 'warranty.replaced', 'warranty.updated']);
  });
  test('impossible dates are refused', async () => {
    expect(commandSchemas['warranty.create'].safeParse({ ...bulb, endsOn: '2026-12-26' }).success).toBe(false);
    const view = await run(emptyView(), 'warranty.create', bulb);
    await expect(run(view, 'warranty.update', { warrantyId: W, changes: { boughtOn: '2027-07-01' }, base: { boughtOn: bulb.boughtOn } })).rejects.toThrow('cannot end before');
    await expect(run(view, 'warranty.replace', { warrantyId: W, day: '2026-12-01', endsOn: '2027-06-27' })).rejects.toThrow('cannot be before');
  });
  test('a warranty stays when its product is deleted', async () => {
    const P = hex(4);
    let view = await run(emptyView(), 'inventory.add', { productId: P, product: { _id: P, name: 'LED bulb', unit: 'pcs' }, batch: { _id: hex(5), quantity: 1 } });
    view = await run(view, 'warranty.create', { ...bulb, productId: P });
    view = await run(view, 'product.delete', { productId: P });
    expect(view.warranties[W]).toMatchObject({ productId: null, name: 'LED bulb' });
  });
});

describe('warranty photos', () => {
  const saved = { _id: W, billUrl: '/api/v1/files/a.jpg', imageUrl: null } as Warranty;
  const entry = (over: object) => ({ type: 'warranty.update' as const, status: 'pending' as const, images: [], payload: {}, ...over });
  test('a photo that waits to be sent is already shown', () => {
    const create = entry({ type: 'warranty.create', payload: { _id: W, billUrl: null }, images: [{ path: 'billUrl', uri: 'file:///new.jpg' }] });
    expect(warrantyPhoto({ ...saved, billUrl: null }, 'billUrl', [create])).toBe('file:///new.jpg');
    const change = entry({ payload: { warrantyId: W, changes: { billUrl: null } }, images: [{ path: 'changes.billUrl', uri: 'file:///better.jpg' }] });
    expect(warrantyPhoto(saved, 'billUrl', [create, change])).toBe('file:///better.jpg');
    expect(warrantyPhoto(saved, 'billUrl', [{ ...change, status: 'failed' }])).toBe(saved.billUrl);
  });
  test('a removed photo is gone, and other warranties are left alone', () => {
    expect(warrantyPhoto(saved, 'billUrl', [entry({ payload: { warrantyId: W, changes: { billUrl: null } } })])).toBeNull();
    expect(warrantyPhoto(saved, 'billUrl', [entry({ payload: { warrantyId: hex(9), changes: { billUrl: null } } })])).toBe(saved.billUrl);
    expect(warrantyPhoto(saved, 'imageUrl', [])).toBeNull();
  });
});
