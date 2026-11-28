import worker from '../src/worker.js';
const ORIGIN = 'https://iklimatravel.uz';
let results = [];
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, extra]); };

function kv(fail = false) {
  const m = new Map();
  return { m,
    get: async k => { if (fail) throw new Error('kv down'); const v = m.get(k); return v ? v.v : null; },
    put: async (k, v, o) => { if (fail) throw new Error('kv down'); m.set(k, { v, o }); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) })
  };
}
let tgUp = true, captchaOk = true, sent = [];
globalThis.fetch = async (url, opt) => {
  url = String(url);
  if (url.includes('turnstile')) return new Response(JSON.stringify({ success: captchaOk }));
  if (url.includes('api.telegram.org')) {
    if (!tgUp) throw new Error('telegram down');
    sent.push(JSON.parse(opt.body)); return new Response(JSON.stringify({ ok: true }));
  }
  throw new Error('unexpected ' + url);
};
const ctx = () => { const p = []; return { waitUntil: x => p.push(x), done: () => Promise.all(p) }; };
const env = (over = {}) => ({ LEADS: kv(), TG_BOT_TOKEN: 'T', TURNSTILE_SECRET: 'S', ALLOWED_ORIGINS: ORIGIN + ',https://www.iklimatravel.uz', SETUP_CODE: 'abc123', ...over });
const lead = (o = {}) => ({ request_id: 'r' + Math.random().toString(36).slice(2), name: 'Азиз', phone: '+998 90 123 45 67', dest: 'Египет', dates: '10–17 января', people: '2 взр', budget: '2000$', wish: 'всё включено <b>', tour: 'Rixos Radamis', source: 'Сайт', utm: { utm_source: 'instagram', utm_campaign: 'egypt' }, consent: true, turnstile: 'tok', ...o });
async function post(e, body, origin = ORIGIN) {
  const c = ctx();
  const r = await worker.fetch(new Request('https://api.test/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) }), e, c);
  await c.done(); return { status: r.status, j: await r.json(), h: r.headers };
}
async function chats(e, ids) { await e.LEADS.put('cfg:chats', ids); }

// 1 нормальная заявка
let e = env(); await chats(e, '111'); sent = [];
let r = await post(e, lead());
ok('valid lead → 200 + delivered', r.status === 200 && r.j.ok && r.j.delivered === true, JSON.stringify(r.j));
ok('telegram message sent with tour/utm, HTML escaped', sent.length === 1 && sent[0].text.includes('Rixos Radamis') && sent[0].text.includes('source=instagram') && sent[0].text.includes('&lt;b&gt;'));
ok('lead saved in KV with status', [...e.LEADS.m.keys()].some(k => k.startsWith('lead:')) && JSON.parse(e.LEADS.m.get('lead:' + r.j.id).v).status.telegram === true);
ok('CORS header for allowed origin', r.h.get('Access-Control-Allow-Origin') === ORIGIN);
// 2 дубли
const l2 = lead({ phone: '+998977777777' }); sent = [];
await post(e, l2); r = await post(e, l2);
ok('same request_id → duplicate, one message', r.j.duplicate === true && sent.length === 1);
sent = []; r = await post(e, lead({ request_id: 'other1' }));
ok('same phone+dest+dates+tour within 30 min → duplicate', r.j.duplicate === true && sent.length === 0);
// 3 капча
captchaOk = false; r = await post(e, lead({ phone: '+998911111111' }));
ok('captcha failed → 403', r.status === 403 && r.j.error === 'captcha_failed'); captchaOk = true;
r = await post(env({ TURNSTILE_SECRET: '' }), lead());
ok('turnstile not configured → 503 (no lead accepted without check)', r.status === 503);
// 4 валидация и защита
r = await post(e, lead({ phone: '123' })); ok('invalid phone → 422', r.status === 422);
r = await post(e, lead({ consent: false, phone: '+998922222222' })); ok('no consent → 422', r.status === 422 && r.j.error === 'consent_required');
sent = []; r = await post(e, lead({ website: 'spam', phone: '+998933333333' })); ok('honeypot → silently ignored, nothing sent', r.j.id === 'ignored' && sent.length === 0);
r = await post(e, lead(), 'https://evil.example'); ok('foreign origin → 403, no CORS', r.status === 403 && !r.h.get('Access-Control-Allow-Origin'));
// 5 Telegram недоступен → сохраняем и повторяем по cron
e = env(); await chats(e, '111'); tgUp = false;
r = await post(e, lead({ phone: '+998944444444' }));
ok('telegram down → still 200, delivered=false, queued', r.status === 200 && r.j.delivered === false && e.LEADS.m.has('pending:' + r.j.id));
tgUp = true; sent = []; const c = ctx(); await worker.scheduled({}, e, c); await c.done();
ok('cron retry delivers and clears queue', sent.length === 1 && !e.LEADS.m.has('pending:' + r.j.id) && JSON.parse(e.LEADS.m.get('lead:' + r.j.id).v).status.telegram === true);
// 6 KV и Telegram оба недоступны → 503, клиент видит запасной вариант
tgUp = false; r = await post(env({ LEADS: kv(true) }), lead({ phone: '+998955555555' }));
ok('kv + telegram down → 503 delivery_failed', r.status === 503 && r.j.error === 'delivery_failed'); tgUp = true;
// 7 настройка менеджеров через бота
e = env();
const sec = async () => { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('iklima-webhook:T')); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 48); };
const hook = async (text, secret) => worker.fetch(new Request('https://api.test/api/tg-webhook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify({ message: { chat: { id: 555 }, text } }) }), e, ctx());
let h = await hook('/start abc123', 'wrong'); ok('webhook with wrong secret → 403', h.status === 403);
await hook('/start wrongcode', await sec()); ok('wrong setup code does not register chat', !(await e.LEADS.get('cfg:chats')));
await hook('/start abc123', await sec()); ok('correct setup code registers manager chat', (await e.LEADS.get('cfg:chats')) === '555');
let hres = await (await worker.fetch(new Request('https://api.test/api/health'), e, ctx())).json();
ok('health reports config without secrets', hres.kv && hres.telegram && hres.manager_chats === 1 && !JSON.stringify(hres).includes('"T"'));
r = await (await worker.fetch(new Request('https://api.test/api/setup?code=nope'), e, ctx())).json(); ok('setup with wrong code refused', r.ok === false);

for (const [s, n, x] of results) console.log(s, '-', n, x && s === 'FAIL' ? x : '');
console.log(results.filter(r => r[0] === 'PASS').length + '/' + results.length + ' passed');
