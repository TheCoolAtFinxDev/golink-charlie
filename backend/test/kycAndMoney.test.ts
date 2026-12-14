import { describe, it, expect, beforeEach } from 'vitest';
import { api, prisma, resetDb, makeUser, makeMatch, makeChallenge } from './helpers';
import { isAdult } from '../src/lib/age';
import { parseMoney, toApi } from '../src/lib/money';

beforeEach(resetDb);

const reg = (over: object = {}) => api().post('/api/auth/register').send({
  email: `r${Math.random()}@t.test`, username: `r${Math.random().toString(36).slice(2, 10)}`, password: 'longenough1', dateOfBirth: '1995-05-05', ...over,
});

describe('18+ at signup', () => {
  it('requires a date of birth', async () => {
    expect((await reg({ dateOfBirth: undefined })).status).toBe(400);
  });
  it('rejects under-18s and invalid dates', async () => {
    const y = new Date().getUTCFullYear();
    expect((await reg({ dateOfBirth: `${y - 17}-01-01` })).status).toBe(400);
    expect((await reg({ dateOfBirth: '2001-02-30' })).status).toBe(400);
    expect((await reg({ dateOfBirth: '05/05/1995' })).status).toBe(400);
  });
  it('accepts adults and returns dateOfBirth', async () => {
    const r = await reg();
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ dateOfBirth: '1995-05-05', isVerified: false, winningsBalance: 0 });
  });
  it('isAdult: exactly 18 today passes, 18 tomorrow fails', () => {
    const today = new Date(Date.UTC(2026, 10, 16));
    expect(isAdult('2008-11-16', today).ok).toBe(true);
    expect(isAdult('2008-11-17', today).ok).toBe(false);
  });
  it('legacy accounts can set their date of birth once', async () => {
    const u = await makeUser();
    await prisma.user.update({ where: { id: u.id }, data: { dateOfBirth: null } });
    expect((await api().patch('/api/users/profile').set(...u.auth).send({ dateOfBirth: '2015-01-01' })).status).toBe(400);
    expect((await api().patch('/api/users/profile').set(...u.auth).send({ dateOfBirth: '1980-01-01' })).status).toBe(200);
    expect((await api().patch('/api/users/profile').set(...u.auth).send({ dateOfBirth: '1981-01-01' })).status).toBe(400);
  });
});

describe('KYC', () => {
  it('anyone can apply (no score gate); approval verifies the user', async () => {
    const admin = await makeUser({ admin: true });
    const u = await makeUser();
    const a = await api().post('/api/verification/apply').set(...u.auth).send({ fullName: 'Test Person', dateOfBirth: '1990-01-01', nationalIdNumber: 'LS123' });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const ok = await api().patch(`/api/verification/admin/${a.body.id}`).set(...admin.auth).send({ action: 'APPROVED' });
    expect(ok.status).toBe(200);
    expect((await prisma.user.findUnique({ where: { id: u.id } }))?.isVerified).toBe(true);
  });
  it('KYC date of birth must match the account', async () => {
    const u = await makeUser(); // 1990-01-01
    const r = await api().post('/api/verification/apply').set(...u.auth).send({ fullName: 'X', dateOfBirth: '1991-01-01', nationalIdNumber: 'LS1' });
    expect(r.status).toBe(400);
  });
  it('public challenges need KYC and the engagement score', async () => {
    const low = await makeUser({ balance: 100, verified: true });
    const high = await makeUser({ balance: 4000, verified: true }); // deposits × 0.05 = 200
    const other = await makeUser({ balance: 100 });
    const m = await makeMatch();
    const c1 = await makeChallenge(low, other, m.id, 'HOME_WIN', 1, false);
    const c2 = await makeChallenge(high, other, m.id, 'HOME_WIN', 1, false);
    expect((await api().patch(`/api/public-challenges/${c1}/visibility`).set(...low.auth).send({ isPublic: true })).status).toBe(403);
    expect((await api().patch(`/api/public-challenges/${c2}/visibility`).set(...high.auth).send({ isPublic: true })).status).toBe(200);
  });
});

describe('integer-cents money at the API boundary', () => {
  it('parseMoney accepts ≤ 2 decimals only', () => {
    expect(parseMoney(12.34)).toBe(1234);
    expect(parseMoney(0.1 + 0.2)).toBe(30); // float noise tolerated
    expect(parseMoney(1.005)).toBeNull();
    expect(parseMoney(-1)).toBeNull();
    expect(parseMoney(0)).toBeNull();
    expect(parseMoney(0, { allowZero: true })).toBe(0);
    expect(parseMoney('10')).toBeNull();
  });
  it('toApi converts xCents → x (Maloti), deeply, leaving dates alone', () => {
    const d = new Date();
    expect(toApi({ amountCents: 1234, nested: [{ payoutCents: null, when: d }], plain: 5 })).toEqual({ amount: 12.34, nested: [{ payout: null, when: d }], plain: 5 });
  });
  it('API returns Maloti, never cents fields', async () => {
    const u = await makeUser({ balance: 12.34 });
    const me = await api().get('/api/users/me').set(...u.auth);
    expect(me.body.winningsBalance).toBe(12.34);
    expect(JSON.stringify(me.body)).not.toContain('Cents');
    const tx = await api().get('/api/users/transactions').set(...u.auth);
    expect(tx.body[0].amount).toBe(12.34);
  });
  it('rejects wagers with more than 2 decimals', async () => {
    const a = await makeUser({ balance: 100 });
    const b = await makeUser({ balance: 100 });
    const m = await makeMatch();
    const r = await api().post('/api/challenges').set(...a.auth).send({ receiverId: b.id, matchId: m.id, prediction: 'HOME_WIN', wagerAmount: 1.234 });
    expect(r.status).toBe(400);
  });
});
