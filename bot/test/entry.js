// Обёртка для тестов: настоящий Worker в workerd с настоящей локальной D1, но с управляемыми сбоями,
// часами, моделью и поддельным Telegram. В рабочий код эти переключатели не попадают.
import worker, { InboxBuffer as Real } from '../src/worker.js';
const st = globalThis.__st ||= { shift: 0, db: true, buf: true, tg: 'ok', ai: null, sent: [], aiCalls: [], me: 'IklimaTestBot', hook: '', mid: 0 };
const real = Date.now.bind(Date); Date.now = () => real() + st.shift;
const rf = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = String(u?.url || u);
  if (url.startsWith('https://api.telegram.org/')) {
    const method = url.split('/').pop(), body = JSON.parse(o.body);
    if (method === 'getMe') return Response.json({ ok: true, result: { username: st.me } });
    if (method === 'getWebhookInfo') return Response.json({ ok: true, result: { url: st.hook } });
    if (st.tg === 'down') throw new Error('net');
    if (st.tg === '500') return new Response('x', { status: 502 });
    st.sent.push({ method, body, at: Date.now() });
    return Response.json({ ok: true, result: { message_id: ++st.mid } });
  }
  if (url.includes('tours.json')) return Response.json(st.tours);
  throw new Error('unexpected fetch ' + url);
};
const wrap = env => new Proxy(env, { get(e, k) {
  if (k === 'DB') return new Proxy(e.DB, { get(d, m) { if (!st.db) return () => { throw new Error('D1_ERROR: down'); }; const v = d[m]; return typeof v === 'function' ? v.bind(d) : v; } });
  // Локальный workerd не умеет юрисдикции: проверяем только, что код просит именно eu.
  if (k === 'BUFFER') return { jurisdiction(j) { if (!st.buf || j !== 'eu') throw new Error('do down'); return e.BUFFER; } };
  if (k === 'AI') return { run: async (model, input) => { st.aiCalls.push(input); if (!st.ai) throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); const r = st.ai.shift ? st.ai.shift() : st.ai; return r?.raw ? r.raw : { choices: [{ message: { content: JSON.stringify(r) } }] }; } };
  return e[k];
} });
export class InboxBuffer extends Real { constructor(c, e) { super(c, wrap(e)); } }
export default {
  async fetch(r, env, ctx) {
    const u = new URL(r.url);
    if (u.pathname === '/__set') { Object.assign(st, await r.json()); return Response.json({ ok: 1 }); }
    if (u.pathname === '/__sent') { const s = st.sent; st.sent = []; return Response.json(s); }
    if (u.pathname === '/__cnt') return env.BUFFER.get(env.BUFFER.idFromName('inbox-v1')).fetch('https://b/count');
    if (u.pathname === '/__ai') { const s = st.aiCalls; st.aiCalls = []; return Response.json(s); }
    if (u.pathname === '/__sql') { const { q, a = [] } = await r.json(); return Response.json(await env.DB.prepare(q).bind(...a).all()); }
    if (u.pathname === '/__cron') { const w = []; await worker.scheduled({}, wrap(env), { waitUntil: p => w.push(p) }); await Promise.all(w); return Response.json({ ok: 1 }); }
    if (u.pathname === '/__kick') { const n = env.BUFFER; await n.get(n.idFromName('inbox-v1')).fetch('https://b/kick'); return Response.json({ ok: 1 }); }
    const w = [], res = await worker.fetch(r, wrap(env), { waitUntil: p => w.push(p) });
    await Promise.allSettled(w); return res;
  }
};
