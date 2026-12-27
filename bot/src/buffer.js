import { MIN, now, json } from './util.js';

/**
 * Резервная очередь на случай, когда D1 недоступна. Хранит то, что уже принято от клиента,
 * и повторяет обработку, пока запись не попадёт в базу. Срока жизни у записей нет.
 */
export class Buffer {
  constructor(ctx, env, handle) { this.ctx = ctx; this.env = env; this.handle = handle; }
  async fetch(request) {
    const s = this.ctx.storage, path = new URL(request.url).pathname;
    if (path === '/count') {
      const all = [...(await s.list({ prefix: 'q:' })).values()];
      return json({ waiting: all.filter(x => !x.dead).length, dead: all.filter(x => x.dead).length });
    }
    if (path === '/kick') { await this.alarm(); return json({ ok: true }); }
    const item = await request.json();
    const key = `q:${item.key}`;
    if (!(await s.get(key))) {
      const n = ((await s.get('seq')) || 0) + 1;
      await s.put({ seq: n, [key]: { ...item, n, at: now(), attempts: 0 } });
    }
    if (!(await s.getAlarm())) await s.setAlarm(now() + MIN);
    return json({ ok: true });
  }
  async alarm() {
    const s = this.ctx.storage;
    const items = [...(await s.list({ prefix: 'q:' }))].filter(([, v]) => !v.dead).sort((a, b) => a[1].n - b[1].n);
    let left = items.length;
    for (const [key, item] of items.slice(0, 20)) {
      let up = true;
      try { await this.env.DB.prepare('SELECT 1').first(); } catch { up = false; }
      if (!up) break; // база ещё не поднялась: попытки не тратим
      try { await this.handle(item); await s.delete(key); left--; }
      catch {
        item.attempts++;
        // База работает, а запись не проходит: оставляем для ручного разбора, владелец увидит её в сводке.
        if (item.attempts >= 20) { item.dead = true; left--; }
        await s.put(key, item);
      }
    }
    if (left > 0) await s.setAlarm(now() + MIN);
  }
}
const stub = env => { const ns = env.BUFFER.jurisdiction('eu'); return ns.get(ns.idFromName('inbox-v1')); };
export async function bufferPut(env, item) {
  const r = await stub(env).fetch('https://buffer/put', { method: 'POST', body: JSON.stringify(item) });
  if (!r.ok) throw new Error('buffer_failed');
}
export const bufferCount = async env => (await stub(env).fetch('https://buffer/count')).json();
export const bufferKick = env => stub(env).fetch('https://buffer/kick');
