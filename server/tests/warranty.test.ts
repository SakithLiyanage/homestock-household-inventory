import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayIn } from '@shared/dates';
import { Household, MODELS, Notification } from '../src/models/index';
import { runDigests } from '../src/services/notificationService';
import { addMember, api, connect, home, id, op, person, pullAll, push, reset, type Person } from './helpers';

beforeAll(connect);
let a: Person, h: string;
beforeEach(async () => { await reset(); a = await person(); h = await home(a); });
const today = todayIn('Asia/Colombo');
const bulb = (over: object = {}) => ({ _id: id(), name: 'LED bulb', shop: 'Singer', boughtOn: today, endsOn: addDays(today, 90), ...over });

describe('warranties', () => {
  it('are shared with the family and can be edited and replaced', async () => {
    const b = await addMember(a, h);
    const billUrl = `/api/v1/files/${h}/bill.jpg`;
    const w = bulb({ price: 950_00, billUrl });
    expect((await push(a, h, op('warranty.create', w)))[0]!.status).toBe('applied');
    expect((await pullAll(b, h)).changes['warranties']).toMatchObject([{ name: 'LED bulb', billUrl, createdBy: a.userId, replacedOn: [] }]);
    const res = await push(b, h, op('warranty.update', { warrantyId: w._id, changes: { serial: 'SN-1' }, base: { serial: '' } }), op('warranty.replace', { warrantyId: w._id, day: today, endsOn: addDays(today, 180) }));
    expect(res.map((r) => r.status)).toEqual(['applied', 'applied']);
    expect((await api(a, h).get(`/warranties/${w._id}`).expect(200)).body.warranty).toMatchObject({ serial: 'SN-1', replacedOn: [today], endsOn: addDays(today, 180) });
  });
  it('do not silently overwrite what someone else changed', async () => {
    const w = bulb();
    await push(a, h, op('warranty.create', w), op('warranty.update', { warrantyId: w._id, changes: { shop: 'Abans' }, base: { shop: 'Singer' } }));
    const [r] = await push(a, h, op('warranty.update', { warrantyId: w._id, changes: { shop: 'Softlogic' }, base: { shop: 'Singer' } }));
    expect(r).toMatchObject({ status: 'rejected', code: 'CONFLICT' });
  });
  it('refuse wrong dates, foreign products and pictures from elsewhere', async () => {
    const res = await push(a, h, op('warranty.create', bulb({ endsOn: addDays(today, -1) })), op('warranty.create', bulb({ productId: id() })), op('warranty.create', bulb({ billUrl: 'http://example.com/x.jpg' })));
    expect(res.map((r) => r.code)).toEqual(['VALIDATION', 'NOT_FOUND', 'VALIDATION']);
  });
  it('cannot be changed by someone who may only look, or seen from another home', async () => {
    const w = bulb();
    await push(a, h, op('warranty.create', w));
    const viewer = await addMember(a, h, 'viewer', 'Sunil');
    expect((await push(viewer, h, op('warranty.delete', { warrantyId: w._id })))[0]!.code).toBe('FORBIDDEN');
    expect((await api(viewer, h).get('/warranties').expect(200)).body.warranties).toHaveLength(1);
    const stranger = await person('Ruwan');
    const other = await home(stranger);
    await api(stranger, h).get('/warranties').expect(403);
    await api(stranger, other).get(`/warranties/${w._id}`).expect(404);
    expect((await push(stranger, other, op('warranty.replace', { warrantyId: w._id, day: today, endsOn: today })))[0]!.code).toBe('NOT_FOUND');
  });
  it('work over REST, are part of the export, and go with the home', async () => {
    const w = bulb();
    await api(a, h).post('/warranties').send(w).expect(200);
    await api(a, h).patch(`/warranties/${w._id}`).send({ changes: { notes: 'Box in store room' }, base: { notes: '' } }).expect(200);
    await api(a, h).post(`/warranties/${w._id}/replacements`).send({ day: today, endsOn: w.endsOn }).expect(200);
    const { body } = await api(a).get('/users/me/export').expect(200);
    expect(body.households[0].warranties).toMatchObject([{ notes: 'Box in store room', replacedOn: [today] }]);
    await api(a, h).delete(`/warranties/${w._id}`).expect(200);
    expect((await api(a, h).get('/warranties').expect(200)).body.warranties).toEqual([]);
    await push(a, h, op('warranty.create', bulb()));
    await api(a).delete('/users/me').send({ password: 'correct-horse-1' }).expect(204);
    expect(await MODELS.warranties.countDocuments({})).toBe(0);
  });
  it('are announced a week before and on the last day, once each', async () => {
    const [week, last] = [bulb({ name: 'Iron', endsOn: addDays(today, 7) }), bulb({ endsOn: today })];
    await push(a, h, op('warranty.create', week), op('warranty.create', last), op('warranty.create', bulb({ name: 'Fan', endsOn: addDays(today, 5) })));
    const noon = new Date(`${today}T06:30:00.000Z`);
    await runDigests(noon);
    await Household.updateMany({}, { lastDigestDay: '' });
    await runDigests(noon);
    const found = await Notification.find({ dedupeKey: /^warranty:/ }).sort({ title: 1 }).lean();
    expect(found.map((n) => [n.title, n.route])).toEqual([['The warranty of Iron ends in 7 days', `/warranties/${week._id}`], ['The warranty of LED bulb ends today', `/warranties/${last._id}`]]);
  });
});
