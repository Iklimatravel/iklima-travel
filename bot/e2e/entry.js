// Временный стенд: код бота и ИИ настоящие, Telegram заменён записью ответов, база отдельная.
// Шаги берутся из таблицы e2e_in: {from:{id,username,first_name,language_code}, text|cb|contact} или {cron:1}.
import worker, { InboxBuffer } from '../src/worker.js';
import { webhookSecret } from '../src/tg.js';
export { InboxBuffer };
let sent = [], mid = 0;
const real = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (u, o) => {
  const url = String(u?.url || u);
  if (!url.startsWith('https://api.telegram.org/')) return real(u, o);
  const method = url.split('/').pop(), b = JSON.parse(o.body);
  if (method === 'getMe') return Response.json({ ok: true, result: { username: 'IklimaE2eBot' } });
  if (method === 'getWebhookInfo') return Response.json({ ok: true, result: { url: '' } });
  if (/^(send|edit)/.test(method)) sent.push({ m: method, to: b.chat_id, text: b.text, kb: (b.reply_markup?.inline_keyboard || b.reply_markup?.keyboard || []).flat().map(x => `${x.text} [${x.callback_data || (x.web_app ? 'app' : 'kb')}]`) });
  return Response.json({ ok: true, result: { message_id: ++mid } });
};
async function step(env, id, s) {
  sent = [];
  const w = [], ctx = { waitUntil: p => w.push(p) }, t = Date.now();
  let status = 200;
  if (s.cron) await worker.scheduled({}, env, ctx);
  else {
    const chat = { id: s.from.id, type: 'private' }, upd = { update_id: s.update_id || 1000 + id };
    if (s.cb) upd.callback_query = { id: String(id), data: s.cb, from: s.from, message: { message_id: 1, chat } };
    else upd.message = { message_id: id, date: Math.floor(t / 1000), text: s.text, contact: s.contact, from: s.from, chat };
    const r = await worker.fetch(new Request('https://e2e/tg', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(env) }, body: JSON.stringify(upd) }), env, ctx);
    status = r.status;
  }
  await Promise.allSettled(w);
  return { status, ms: Date.now() - t, sent };
}
export default {
  async scheduled(e, env) {
    const until = Date.now() + 50000;
    while (Date.now() < until) {
      const r = await env.DB.prepare('UPDATE e2e_in SET taken=1 WHERE id=(SELECT id FROM e2e_in WHERE taken=0 ORDER BY id LIMIT 1) RETURNING id,body').first();
      if (!r) { await new Promise(x => setTimeout(x, 2500)); continue; }
      let out; try { out = await step(env, r.id, JSON.parse(r.body)); } catch (x) { out = { error: String(x?.stack || x) }; }
      await env.DB.prepare('INSERT INTO e2e_out(id,body) VALUES(?,?)').bind(r.id, JSON.stringify(out)).run();
    }
  }
};
