// IKLIMA TRAVEL — обработчик заявок (Cloudflare Worker)
// Секреты (Cloudflare → Worker → Settings → Variables and Secrets, тип Secret):
//   TG_BOT_TOKEN      — токен Telegram-бота от @BotFather
//   TURNSTILE_SECRET  — секретный ключ Cloudflare Turnstile
// Переменные (тип Text):
//   ALLOWED_ORIGINS   — сайты, которым можно отправлять заявки, через запятую
//   SETUP_CODE        — код привязки менеджеров: в боте написать /start <код>
// Привязки: LEADS (KV namespace). Необязательно: SEND_EMAIL (send_email) + LEAD_EMAIL_TO.
// Cron: каждые 10 минут — повторная отправка заявок, не дошедших до Telegram.

const MAX = { name: 80, phone: 32, handle: 64, dest: 80, dates: 80, people: 120, budget: 60, wish: 1000, tour: 300, source: 60, utm: 120, page: 300 };
const LEAD_TTL = 60 * 60 * 24 * 365;            // заявки в KV храним 1 год
const DUP_TTL = 60 * 30;                         // одинаковая заявка в течение 30 минут = дубль
const REQ_TTL = 60 * 60 * 24;                    // повтор того же request_id в течение суток = дубль

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      if (url.pathname === '/api/lead' && request.method === 'POST') return await handleLead(request, env, ctx, cors);
      if (url.pathname === '/api/health' && request.method === 'GET') return json(await health(env), 200, cors);
      if (url.pathname === '/api/setup' && request.method === 'GET') return json(await setup(url, env), 200, cors);
      if (url.pathname === '/api/tg-webhook' && request.method === 'POST') return await tgWebhook(request, env);
      return json({ ok: false, error: 'not_found' }, 404, cors);
    } catch (e) {
      console.error('fatal', e && e.stack || e);
      return json({ ok: false, error: 'server_error' }, 500, cors);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(retryPending(env));
  }
};

/* ---------- заявка ---------- */
async function handleLead(request, env, ctx, cors) {
  const origin = request.headers.get('Origin') || '';
  if (!originAllowed(origin, env)) return json({ ok: false, error: 'origin_not_allowed' }, 403, cors);
  if ((request.headers.get('Content-Type') || '').indexOf('application/json') !== 0) return json({ ok: false, error: 'bad_content_type' }, 415, cors);
  const raw = await request.text();
  if (raw.length > 8000) return json({ ok: false, error: 'too_large' }, 413, cors);
  let body; try { body = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad_json' }, 400, cors); }

  // ловушка для ботов: скрытое поле должно быть пустым
  if (body.website) return json({ ok: true, id: 'ignored' }, 200, cors);

  const lead = clean(body);
  const err = validate(lead);
  if (err) return json({ ok: false, error: err }, 422, cors);

  if (!env.TURNSTILE_SECRET) return json({ ok: false, error: 'turnstile_not_configured' }, 503, cors);
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const ts = await verifyTurnstile(String(body.turnstile || ''), ip, lead.request_id, env);
  if (!ts.success) return json({ ok: false, error: 'captcha_failed' }, 403, cors);

  // дубли: тот же request_id или та же заявка за 30 минут
  const reqKey = 'req:' + lead.request_id;
  const dupKey = 'dup:' + await sha256(norm(lead.phone) + '|' + norm(lead.dest) + '|' + norm(lead.dates) + '|' + norm(lead.tour));
  const kvOk = !!env.LEADS;
  if (kvOk) {
    const prev = (await safeGet(env.LEADS, reqKey)) || (await safeGet(env.LEADS, dupKey));
    if (prev) return json({ ok: true, id: prev, duplicate: true }, 200, cors);
  }

  const id = newId();
  lead.id = id;
  lead.created_at = new Date().toISOString();
  lead.country = request.cf && request.cf.country || '';
  lead.status = { telegram: false, email: false, crm: false };

  // 1) сохраняем (чтобы заявка не потерялась, даже если Telegram недоступен)
  let saved = false;
  if (kvOk) {
    try {
      await env.LEADS.put('lead:' + id, JSON.stringify(lead), { expirationTtl: LEAD_TTL });
      await env.LEADS.put(reqKey, id, { expirationTtl: REQ_TTL });
      await env.LEADS.put(dupKey, id, { expirationTtl: DUP_TTL });
      saved = true;
    } catch (e) { console.error('kv_put', e); }
  }

  // 2) уведомляем менеджеров
  const tg = await notifyTelegram(lead, env);
  lead.status.telegram = tg.ok;
  const em = await notifyEmail(lead, env);
  lead.status.email = em.ok;

  if (saved) {
    if (!tg.ok) ctx.waitUntil(safePut(env.LEADS, 'pending:' + id, id, LEAD_TTL));
    ctx.waitUntil(safePut(env.LEADS, 'lead:' + id, JSON.stringify(lead), LEAD_TTL));
  }

  if (!saved && !tg.ok && !em.ok) return json({ ok: false, error: 'delivery_failed' }, 503, cors);
  return json({ ok: true, id, delivered: tg.ok }, 200, cors);
}

function clean(b) {
  const s = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
  const utm = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) { const v = s(b.utm && b.utm[k], MAX.utm); if (v) utm[k] = v; }
  return {
    request_id: s(b.request_id, 64).replace(/[^A-Za-z0-9_-]/g, '') || newId(),
    name: s(b.name, MAX.name), phone: s(b.phone, MAX.phone), handle: s(b.handle, MAX.handle),
    dest: s(b.dest, MAX.dest), dates: s(b.dates, MAX.dates), people: s(b.people, MAX.people),
    budget: s(b.budget, MAX.budget), wish: s(b.wish, MAX.wish), tour: s(b.tour, MAX.tour),
    source: s(b.source, MAX.source) || 'Сайт', utm, page: s(b.page, MAX.page), lang: s(b.lang, 5),
    referrer: s(b.referrer, MAX.page), consent: b.consent === true
  };
}
function validate(l) {
  if (!l.name) return 'name_required';
  const digits = l.phone.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return 'phone_invalid';
  if (!l.consent) return 'consent_required';
  return '';
}

/* ---------- Turnstile (обязательная серверная проверка) ---------- */
async function verifyTurnstile(token, ip, idem, env) {
  if (!token) return { success: false };
  try {
    const fd = new FormData();
    fd.append('secret', env.TURNSTILE_SECRET);
    fd.append('response', token);
    if (ip) fd.append('remoteip', ip);
    fd.append('idempotency_key', crypto.randomUUID());
    const r = await fetchT('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd }, 8000);
    const j = await r.json();
    return { success: !!j.success, codes: j['error-codes'] };
  } catch (e) { console.error('turnstile', e); return { success: false }; }
}

/* ---------- Telegram ---------- */
async function managerChats(env) {
  const fromKv = env.LEADS ? await safeGet(env.LEADS, 'cfg:chats') : null;
  return (fromKv || '').split(',').map(x => x.trim()).filter(Boolean);
}
async function notifyTelegram(lead, env) {
  if (!env.TG_BOT_TOKEN) return { ok: false, error: 'tg_not_configured' };
  const chats = await managerChats(env);
  if (!chats.length) return { ok: false, error: 'no_manager_chats' };
  const text = leadText(lead);
  let okAny = false;
  for (const chat_id of chats) {
    try {
      const r = await fetchT(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true })
      }, 8000);
      const j = await r.json().catch(() => ({}));
      if (j.ok) okAny = true; else console.error('tg_send', chat_id, j.description);
    } catch (e) { console.error('tg_send', e); }
  }
  return { ok: okAny };
}
function leadText(l) {
  const e = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const tel = l.phone.replace(/[^\d+]/g, '');
  const rows = [
    `🆕 <b>Заявка с сайта</b> · ${e(l.id)}`,
    `👤 ${e(l.name)}`,
    `📞 <a href="tel:${e(tel)}">${e(l.phone)}</a>`,
    l.handle && `💬 ${e(l.handle)}`,
    l.tour && `🏝 Тур: ${e(l.tour)}`,
    l.dest && `📍 Направление: ${e(l.dest)}`,
    l.dates && `📅 Даты: ${e(l.dates)}`,
    l.people && `👨‍👩‍👧 Туристы: ${e(l.people)}`,
    l.budget && `💰 Бюджет: ${e(l.budget)}`,
    l.wish && `📝 ${e(l.wish)}`,
    `🔗 Источник: ${e(l.source)}${Object.keys(l.utm).length ? ' · ' + e(Object.entries(l.utm).map(([k, v]) => k.replace('utm_', '') + '=' + v).join(', ')) : ''}`,
    l.referrer && `↩️ ${e(l.referrer)}`,
    `🕒 ${e(new Date(l.created_at).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' }))} · ${e(l.lang || 'ru')}`
  ];
  return rows.filter(Boolean).join('\n');
}

/* ---------- email (для импорта в CRM; включается после настройки Email Routing) ---------- */
async function notifyEmail(lead, env) {
  if (!env.SEND_EMAIL || !env.LEAD_EMAIL_TO || !env.LEAD_EMAIL_FROM) return { ok: false, error: 'email_not_configured' };
  try {
    const body = 'IKLIMA_LEAD_JSON\n' + JSON.stringify(lead, null, 1);
    const raw = [
      `From: IKLIMA site <${env.LEAD_EMAIL_FROM}>`, `To: ${env.LEAD_EMAIL_TO}`,
      `Subject: [IKLIMA LEAD] ${lead.id} ${lead.name}`.replace(/[\r\n]/g, ' '),
      `Message-ID: <${lead.id}@iklimatravel.uz>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', body
    ].join('\r\n');
    const { EmailMessage } = await import('cloudflare:email');
    await env.SEND_EMAIL.send(new EmailMessage(env.LEAD_EMAIL_FROM, env.LEAD_EMAIL_TO, raw));
    return { ok: true };
  } catch (e) { console.error('email', e); return { ok: false }; }
}

/* ---------- повтор при недоступности Telegram (cron) ---------- */
async function retryPending(env) {
  if (!env.LEADS || !env.TG_BOT_TOKEN) return;
  const list = await env.LEADS.list({ prefix: 'pending:', limit: 50 });
  for (const k of list.keys) {
    const id = k.name.slice(8);
    const raw = await safeGet(env.LEADS, 'lead:' + id);
    if (!raw) { await env.LEADS.delete(k.name); continue; }
    const lead = JSON.parse(raw);
    const tg = await notifyTelegram(lead, env);
    if (tg.ok) {
      lead.status.telegram = true;
      await env.LEADS.put('lead:' + id, JSON.stringify(lead), { expirationTtl: LEAD_TTL });
      await env.LEADS.delete(k.name);
    }
  }
}

/* ---------- привязка менеджеров к боту ---------- */
async function webhookSecret(env) { return (await sha256('iklima-webhook:' + env.TG_BOT_TOKEN)).slice(0, 48); }
async function setup(url, env) {
  if (!env.SETUP_CODE || url.searchParams.get('code') !== env.SETUP_CODE) return { ok: false, error: 'bad_code' };
  if (!env.TG_BOT_TOKEN) return { ok: false, error: 'tg_not_configured' };
  const hook = `${url.origin}/api/tg-webhook`;
  const r = await fetchT(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/setWebhook`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: hook, secret_token: await webhookSecret(env), allowed_updates: ['message'] })
  }, 8000);
  const j = await r.json().catch(() => ({}));
  return { ok: !!j.ok, webhook: hook, telegram: j.description || '' };
}
async function tgWebhook(request, env) {
  if (!env.TG_BOT_TOKEN || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await webhookSecret(env)) return new Response('forbidden', { status: 403 });
  const upd = await request.json().catch(() => ({}));
  const m = upd.message; if (!m || !m.chat) return new Response('ok');
  const text = String(m.text || '').trim();
  const chat = String(m.chat.id);
  let reply = '';
  if (env.SETUP_CODE && text === '/start ' + env.SETUP_CODE) {
    const chats = new Set(await managerChats(env)); chats.add(chat);
    await env.LEADS.put('cfg:chats', [...chats].join(','));
    reply = '✅ Этот чат подключён. Сюда будут приходить заявки с сайта iklimatravel.uz.';
  } else if (text === '/stop') {
    const chats = (await managerChats(env)).filter(c => c !== chat);
    await env.LEADS.put('cfg:chats', chats.join(','));
    reply = 'Чат отключён от заявок.';
  } else if (text.startsWith('/start')) {
    reply = 'Здравствуйте! Это служебный бот IKLIMA TRAVEL. Чтобы подобрать тур, напишите менеджеру: @iklimatravelvip';
  }
  if (reply) await fetchT(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: reply })
  }, 8000).catch(() => {});
  return new Response('ok');
}

/* ---------- служебное ---------- */
async function health(env) {
  let kv = false; try { if (env.LEADS) { await env.LEADS.get('cfg:chats'); kv = true; } } catch { }
  const chats = kv ? (await managerChats(env)).length : 0;
  return { ok: true, kv, telegram: !!env.TG_BOT_TOKEN, manager_chats: chats, turnstile: !!env.TURNSTILE_SECRET, email: !!(env.SEND_EMAIL && env.LEAD_EMAIL_TO) };
}
function originAllowed(origin, env) {
  const list = String(env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
  return list.includes(origin);
}
function corsHeaders(origin, env) {
  const h = { 'Vary': 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (originAllowed(origin, env)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}
function json(obj, status, headers) { return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } }); }
async function fetchT(u, opt, ms) { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { return await fetch(u, { ...opt, signal: c.signal }); } finally { clearTimeout(t); } }
async function sha256(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }
function newId() { const d = new Date(); const p = n => String(n).padStart(2, '0'); return `L${d.getUTCFullYear() % 100}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${crypto.randomUUID().slice(0, 8)}`; }
async function safeGet(kv, k) { try { return await kv.get(k); } catch (e) { console.error('kv_get', e); return null; } }
async function safePut(kv, k, v, ttl) { try { await kv.put(k, v, { expirationTtl: ttl }); } catch (e) { console.error('kv_put', e); } }
