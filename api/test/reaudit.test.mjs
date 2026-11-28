// Regression tests for the independent re-audit of ac626fc (P1 + five P2 findings).
// Self-contained: fake Durable Object storage, mocked fetch, no network. Run: node --test api/test/reaudit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DeliveryQueue } from '../src/delivery-queue.js';
import worker from '../src/worker.js';
import { checkCatalog } from '../../scripts/check-tours.mjs';

const T0 = Date.UTC(2026, 10, 28, 5, 0, 0);
let clock = T0;
const realNow = Date.now;
test.beforeEach(() => { clock = T0; Date.now = () => clock; });
test.afterEach(() => { Date.now = realNow; });

function makeStorage() {
  const m = new Map(); let alarm = null;
  return {
    m, get alarm() { return alarm; },
    async get(k) { return m.get(k); },
    async put(k, v) { m.set(k, v); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return new Map([...m].filter(([k]) => k.startsWith(prefix)).sort()); },
    async transaction(fn) { return fn(this); },
    async getAlarm() { return alarm; },
    async setAlarm(t) { alarm = t; },
  };
}
const ENV = { LEADS_ENABLED: 'true', DATA_PROCESSING_APPROVED: 'true' };
const accept = (q, n) => q.fetch(new Request('https://internal/accept', { method: 'POST', body: JSON.stringify({ lead: { request_id: 'req-' + n + '-xxxxxxxxxxxx' }, fingerprint: 'fp' + n, contentHash: 'h' + n }) }));

test('P1: leads arriving every 900 ms never postpone the first delivery', async () => {
  const st = makeStorage(); const q = new DeliveryQueue({ storage: st }, ENV, async () => false);
  await accept(q, 0);
  const first = st.alarm; assert.equal(first, T0 + 1000);
  for (let i = 1; i < 100; i++) { clock += 900; await accept(q, i); if (clock < first) assert.equal(st.alarm, first, 'alarm moved at lead ' + i); }
});

test('P1: an earlier alarm replaces a later cleanup alarm, /retry does not postpone either', async () => {
  const st = makeStorage(); const q = new DeliveryQueue({ storage: st }, ENV, async () => false);
  await st.setAlarm(T0 + 3600000);
  await accept(q, 1); assert.equal(st.alarm, T0 + 1000);
  clock += 500; await q.fetch(new Request('https://internal/retry', { method: 'POST' })); assert.equal(st.alarm, T0 + 1000);
});

test('Telegram retry_after is honoured and a rate-limited attempt is not counted', async () => {
  const st = makeStorage(); const q = new DeliveryQueue({ storage: st }, ENV, async () => 180);
  await accept(q, 1); const key = [...st.m.keys()].find(k => k.startsWith('lead:'));
  clock += 1000; await q.alarm();
  const r = st.m.get(key);
  assert.equal(r.attempts, 0); assert.equal(r.finished, false); assert.ok(r.next >= clock + 181000, 'next=' + (r.next - clock));
  assert.ok(st.alarm >= clock + 181000, 'alarm must wait for the limit to clear');
});

test('plain retry (no retry_after) still gives up after 3 attempts', async () => {
  const st = makeStorage(); const q = new DeliveryQueue({ storage: st }, ENV, async () => true);
  await accept(q, 1); const key = [...st.m.keys()].find(k => k.startsWith('lead:'));
  for (let i = 0; i < 3; i++) { clock += 3600000; await q.alarm(); }
  assert.equal(st.m.get(key).finished, true); assert.equal(st.m.get(key).attempts, 3);
});

test('endless 429 is bounded (limited counter) so a record cannot loop forever', async () => {
  const st = makeStorage(); const q = new DeliveryQueue({ storage: st }, ENV, async () => 60);
  await accept(q, 1); const key = [...st.m.keys()].find(k => k.startsWith('lead:'));
  for (let i = 0; i < 30; i++) { clock += 3600000; if (st.m.has(key) && !st.m.get(key).finished) await q.alarm(); }
  assert.equal(st.m.get(key).finished, true);
});

function leadEnv(over = {}) {
  const captured = [];
  const env = { ALLOWED_ORIGINS: 'https://iklimatravel.uz', LEADS_ENABLED: 'true', DATA_PROCESSING_APPROVED: 'true', DEDUP_SECRET: 's3cret', TG_BOT_TOKEN: 't', MANAGER_CHAT_IDS: '1', TURNSTILE_SECRET: 'x',
    LEAD_COORDINATOR: { idFromName: () => 'id', get: () => ({ fetch: async req => { captured.push(await req.json()); return new Response(JSON.stringify({ ok: true }), { status: 200 }); } }) }, ...over };
  return { env, captured };
}
const post = (env, body) => worker.fetch(new Request('https://api/api/lead', { method: 'POST', headers: { Origin: 'https://iklimatravel.uz', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, {});
const goodLead = (n, extra = {}) => ({ request_id: 'req-' + n + '-xxxxxxxxxxxx', name: 'Ali', phone: '+998 90 123 45 67', consent: true, policy_version: '2026-11-28-draft', turnstile: 'tok', ...extra });
function mockTurnstile() { const real = globalThis.fetch; globalThis.fetch = async () => new Response(JSON.stringify({ success: true, hostname: 'iklimatravel.uz', action: 'lead' }), { status: 200 }); return () => { globalThis.fetch = real; }; }

test('A2: MANAGER_CHAT_IDS of only commas/spaces means NOT configured (no silent loss)', async () => {
  for (const v of [', ,', ' ', ',', '']) {
    const { env } = leadEnv({ MANAGER_CHAT_IDS: v });
    const res = await post(env, goodLead(1)); assert.equal(res.status, 503, JSON.stringify(v));
    assert.equal((await res.json()).error, 'integration_not_configured');
  }
  const ok = leadEnv({ MANAGER_CHAT_IDS: ' 123 , ,456' }); const restore = mockTurnstile();
  try { assert.equal((await post(ok.env, goodLead(2))).status, 200); } finally { restore(); }
});

test('A4: "|" inside fields cannot make two different requests look like duplicates', async () => {
  const restore = mockTurnstile();
  try {
    const { env, captured } = leadEnv();
    await post(env, goodLead(1, { dest: 'a|b', dates: 'c' }));
    await post(env, goodLead(2, { dest: 'a', dates: 'b|c' }));
    await post(env, goodLead(3, { dest: 'a|b', dates: 'c', phone: '998901234567' }));
    assert.equal(captured.length, 3);
    assert.notEqual(captured[0].fingerprint, captured[1].fingerprint);
    assert.equal(captured[0].fingerprint, captured[2].fingerprint, 'same request in another phone format is still a duplicate');
  } finally { restore(); }
});

const tour = (over = {}) => ({ c: 'uae', ph: 'uae', fb: 'uae', hot: 1, r: { ru: 'ОАЭ', uz: 'BAA', en: 'UAE' }, h: 'Hotel', d: { ru: '1 декабря 2026, 7 ночей, перелёт из Ташкента', uz: '1 dekabr, 7 tun, Toshkentdan parvoz', en: '1 December, 7 nights, flight from Tashkent' }, m: { ru: 'AI', uz: 'AI', en: 'AI' }, p: { ru: '$900', uz: '$900', en: '$900' }, pp: 'pp', ...over });
const today = new Date(Date.UTC(2026, 10, 28));
const cat = (tours, updated = '27.11.2026') => ({ updated, tours });

test('A6 baseline: a consistent tour raises no date/year errors', () => { const r = checkCatalog(cat([tour({ dep: '2026-12-01' })]), today); assert.deepEqual(r.errors.filter(e => /dep|год|d\.ru|updated/.test(e)), []); });
test('A6: dep year contradicting an explicit year in the text is an error', () => {
  const r = checkCatalog(cat([tour({ dep: '2027-12-01' })]), today); assert.ok(r.errors.some(e => /год не совпадает/.test(e)), r.errors.join('\n'));
});
test('A6: an impossible day ("32 декабря") is an error even when dep is present', () => {
  const t = tour({ dep: '2026-12-01', d: { ru: '32 декабря 2026, 7 ночей, перелёт из Ташкента', uz: 'x 7 tun Toshkentdan parvoz', en: 'x 7 nights flight from Tashkent' } });
  const r = checkCatalog(cat([t]), today); assert.ok(r.errors.some(e => /несуществующая дата/.test(e)), r.errors.join('\n'));
});
test('A6: updated="28.13.2025" (month 13) is rejected', () => {
  const r = checkCatalog(cat([tour({ dep: '2026-12-01' })], '28.13.2025'), today); assert.ok(r.errors.some(e => /updated/.test(e)), r.errors.join('\n'));
});
