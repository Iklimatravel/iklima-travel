import { now, json, cut, esc, hmac, hex, sameText, phoneOk, phoneKey, localDay, local, daytime, fmtTime, redact, DAY, HOUR, MIN } from './util.js';
import { tg, say, kb, btn, webhookSecret } from './tg.js';
import { ensureSchema, getMeta, setMetaQ, createLead, createLeadQ, getLead, getLeadNo, listLeads, setStatus, eventQ, loadSession, sessionQ, seenUpdate, takeQuota, repeatRemind, autoRemind, Conflict, LIMITS } from './store.js';
import { Buffer, bufferPut, bufferCount } from './buffer.js';
import { clientTurn, appendQ, sourceOf } from './client.js';
import { ownerTurn, card, send, STATUS, SOURCE } from './owner.js';
import { refreshCatalog } from './catalog.js';
import { tr } from './i18n.js';
import { APP_HTML, FORM_HTML } from './pages.js';

export class InboxBuffer extends Buffer {
  constructor(ctx, env) {
    super(ctx, env, async item => {
      await ensureSchema(env);
      if (item.kind === 'update') await processUpdate(env, item.body, false);
      else if (item.kind === 'lead') await createLead(env, item.body, item.req);
    });
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), at = request.method + ' ' + url.pathname;
    try {
      if (at === 'POST /tg') return await webhook(request, env, ctx);
      if (at === 'POST /api/lead') return await siteLead(request, env, ctx);
      if (at === 'GET /health') return await health(env);
      if (at === 'GET /app') return page(APP_HTML);
      if (at === 'GET /form' && env.TEST_MODE === 'true') return page(FORM_HTML);
      if (url.pathname.startsWith('/api/owner/')) return await ownerApi(request, env, url);
      return json({ ok: false, error: 'not_found' }, 404);
    } catch {
      return json({ ok: false, error: 'server_error' }, 500);
    }
  },
  async scheduled(event, env) {
    await ensureSchema(env);
    const steps = [setup, catalogTick, reminders, digest, flushOutbox, cleanup];
    for (const f of steps) { try { await f(env); } catch { console.error('cron_step_failed', f.name); } }
  }
};
const page = html => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' } });

/* ---------- Telegram ---------- */
async function webhook(request, env, ctx) {
  if (!env.TG_BOT_TOKEN || !sameText(request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', await webhookSecret(env))) return new Response('forbidden', { status: 403 });
  const upd = await request.json().catch(() => null);
  if (!Number.isInteger(upd?.update_id)) return new Response('ok');
  try {
    await ensureSchema(env);
    const urgent = await processUpdate(env, upd, true);
    if (urgent) ctx.waitUntil(flushOutbox(env).catch(() => {}));
  } catch {
    // База недоступна или сбой обработки. 200 отвечаем, только если событие надёжно сохранено в очереди,
    // иначе Telegram пришлёт его ещё раз.
    try { await bufferPut(env, { key: 'u' + upd.update_id, kind: 'update', body: slim(upd) }); }
    catch { return new Response('retry', { status: 500 }); }
    const m = upd.message, lang = { uz: 'uz', en: 'en' }[m?.from?.language_code?.slice(0, 2)] || 'ru';
    if (m?.chat?.type === 'private') ctx.waitUntil(send(env, m.chat.id, [say(0, tr(lang, 'wait'))]));
  }
  return new Response('ok');
}
/** Фото, голос и документы не сохраняются даже в резервной очереди. */
function slim(u) {
  const pick = (o, ks) => o && Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
  const msg = m => m && { ...pick(m, ['message_id', 'date', 'text', 'caption', 'contact', 'forward_origin']), from: pick(m.from, ['id', 'first_name', 'last_name', 'username', 'language_code', 'is_bot']), chat: pick(m.chat, ['id', 'type']) };
  return { update_id: u.update_id, message: msg(u.message), callback_query: u.callback_query && { id: u.callback_query.id, data: u.callback_query.data, from: u.callback_query.from, message: msg(u.callback_query.message) } };
}

export async function processUpdate(env, upd, useAi) {
  const cb = upd.callback_query, msg = upd.message, from = cb?.from || msg?.from, chat = cb ? cb.message?.chat : msg?.chat;
  if (!from || from.is_bot || chat?.type !== 'private') return false;
  if (await seenUpdate(env, upd.update_id)) return false;
  for (let i = 0; ; i++) {
    try { return await turn(env, upd, { cb, msg, from, useAi: useAi && i === 0 }); }
    catch (e) {
      if (/updates\.id/.test(e?.message)) return false; // это же событие уже обработано параллельно
      if (!(e instanceof Conflict || /sessions\.ver/.test(e?.message)) || i >= 4) throw e;
    }
  }
}
async function turn(env, upd, { cb, msg, from, useAi }) {
  if (cb) tg(env, 'answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  const s = await loadSession(env, from.id), ownerId = await getMeta(env, 'owner_id'), text = msg?.text?.trim() || '';
  if (!await takeQuota(env, `msg:${localDay(now())}:${from.id}`, 400)) return false;

  if (text === '/owner' && !ownerId && from.username && from.username.toLowerCase() === env.OWNER_USERNAME.toLowerCase()) {
    await setMetaQ(env, 'owner_id', from.id).run();
    return turn(env, upd, { cb, msg, from, useAi });
  }
  const isOwner = ownerId === String(from.id);
  if (isOwner && text === '/client') {
    s.mode = 'client';
    await env.DB.batch(sessionQ(env, from.id, s, upd.update_id));
    await send(env, from.id, [say(0, 'Режим клиента включён. Отправьте /start, чтобы пройти путь клиента. /owner вернёт к заявкам.')]);
    return false;
  }
  if (isOwner && (s.mode !== 'client' || text === '/owner' || cb?.data?.startsWith('o:'))) {
    if (text === '/owner') s.mode = 'owner';
    const p = await ownerTurn(env, s, { msg, cb, updateId: upd.update_id }), save = sessionQ(env, from.id, s, upd.update_id);
    if (p.leadQ) {
      const res = await env.DB.batch(await p.leadQ([...save, ...p.q])), row = res[res.length - 1].results[0], l = await getLead(env, row.id), c = card(env, l, row.duplicate ? 'Такая заявка уже есть' : 'Заявка создана');
      p.out = [say(0, c.text, { reply_markup: c.reply_markup })];
    } else await env.DB.batch([...save, ...p.q]);
    await send(env, from.id, p.out);
    return false;
  }

  const p = await clientTurn(env, s, { msg, cb, from, useAi }), save = () => sessionQ(env, from.id, s, upd.update_id), L = s.lang;
  if (p.submit) {
    let row;
    if (p.submit.again) { await env.DB.batch(save()); row = { ...await byReq(env, p.submit.req), duplicate: 1 }; }
    else row = await createLead(env, p.submit.lead, p.submit.req, save());
    const m = p.submit.lead?.wants_manager ? tr(L, 'called', { no: row.no, m: env.MANAGER_USERNAME }) : tr(L, row.duplicate ? 'dup' : 'accepted', { no: row.no });
    await send(env, from.id, [say(0, m, kb([[btn(tr(L, 'again'), 'new')]]))]);
    return true;
  }
  if (p.append) {
    const l = await byReq(env, p.append.req);
    if (!l) throw new Error('lead_missing');
    await env.DB.batch([...save(), ...appendQ(env, l.id, p.append.text),
      ...(p.append.manager ? [env.DB.prepare('UPDATE leads SET wants_manager=1 WHERE id=?').bind(l.id), env.DB.prepare(`UPDATE outbox SET next_at=? WHERE dedup='msg:'||?`).bind(now(), l.id)] : []),
      ...(p.append.phone ? [env.DB.prepare('UPDATE leads SET phone=COALESCE(phone,?2),phone_key=COALESCE(phone_key,?3) WHERE id=?1').bind(l.id, p.append.phone, phoneKey(p.append.phone))] : [])]);
    await send(env, from.id, [say(0, p.append.manager ? tr(L, 'called', { no: l.no, m: env.MANAGER_USERNAME }) : tr(L, 'added', { no: l.no }), kb([[btn(tr(L, 'again'), 'new')]]))]);
    return !!p.append.manager;
  }
  await env.DB.batch([...save(), ...p.q]);
  await send(env, from.id, p.out);
  return false;
}
const byReq = (env, req) => env.DB.prepare('SELECT l.id,l.no FROM idem i JOIN leads l ON l.id=i.lead_id WHERE i.key=?').bind('req:' + req).first();

/* ---------- Заявка с тестовой формы ---------- */
async function siteLead(request, env, ctx) {
  if (env.TEST_MODE !== 'true') return json({ ok: false, error: 'disabled' }, 503);
  if (Number(request.headers.get('content-length')) > 16000) return json({ ok: false, error: 'too_large' }, 413);
  const raw = await request.text();
  if (raw.length > 16000) return json({ ok: false, error: 'too_large' }, 413);
  let b; try { b = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad_json' }, 400); }
  if (!b || typeof b !== 'object' || !/^[A-Za-z0-9_-]{16,64}$/.test(b.request_id || '')) return json({ ok: false, error: 'request_id_invalid' }, 422);
  if (b.website) return json({ ok: false, error: 'spam_rejected' }, 400);
  const name = cut(b.name, 80), contact = cut(b.contact, 64), nick = contact.match(/^(?:https?:\/\/t\.me\/|@)?([A-Za-z]\w{4,31})$/)?.[1];
  if (!name) return json({ ok: false, error: 'name_required' }, 422);
  if (!nick && !phoneOk(contact)) return json({ ok: false, error: 'contact_invalid' }, 422);
  if (b.consent !== true) return json({ ok: false, error: 'consent_required' }, 422);
  const lead = { id: crypto.randomUUID(), channel: 'form', source: sourceOf(b.source) || 'site', lang: ['ru', 'uz', 'en'].includes(b.lang) ? b.lang : 'ru', name, phone: nick ? '' : '+' + phoneKey(contact), tg_username: nick || '',
    consent_at: now(), policy: 'bot-test-2026-12-27', created_at: now(), ...Object.fromEntries(['dest', 'dates', 'departure', 'people', 'budget', 'wish'].map(k => [k, cut(b[k], LIMITS[k])])) };
  const req = 'site:' + b.request_id;
  try {
    await ensureSchema(env);
    const ip = hex(await hmac(env.TG_BOT_TOKEN || 'test', request.headers.get('CF-Connecting-IP') || '')).slice(0, 16), day = localDay(now());
    if (!await takeQuota(env, `form:${day}:${ip}`, 300) || !await takeQuota(env, `form:${day}`, 1000)) return json({ ok: false, error: 'too_many' }, 429);
    const row = await createLead(env, lead, req);
    ctx.waitUntil(flushOutbox(env).catch(() => {}));
    return json({ ok: true, no: row.no, duplicate: !!row.duplicate });
  } catch {
    try { await bufferPut(env, { key: req, kind: 'lead', body: lead, req }); return json({ ok: true, queued: true }); }
    catch { return json({ ok: false, error: 'unavailable' }, 503); } // клиент не увидит «принято»
  }
}

/* ---------- Уведомления ---------- */
const HEAD = { new: 'Новая заявка', client_msg: 'Клиент дополнил заявку' };
const REMIND = { new: 'Заявка ждёт ответа', work: 'По заявке давно нет действий', kp: 'Узнайте решение по КП' };
export async function flushOutbox(env) {
  const owner = await getMeta(env, 'owner_id');
  if (!owner || !env.TG_BOT_TOKEN) return; // записи остаются в базе и уйдут после входа владельца
  for (let i = 0; i < 20; i++) {
    // Захват записи: параллельный запуск её не возьмёт, а при падении она вернётся через минуту.
    const o = await env.DB.prepare(`UPDATE outbox SET next_at=?1+60000,attempts=attempts+1 WHERE id=(SELECT id FROM outbox WHERE next_at<=?1 ORDER BY next_at,id LIMIT 1) AND next_at<=?1 RETURNING *`).bind(now()).first();
    if (!o) return;
    const l = o.lead_id && await getLead(env, o.lead_id);
    let body;
    if (o.kind === 'digest') body = { text: o.data };
    else if (l) {
      if (o.kind === 'remind' && !REMIND[l.status]) { await env.DB.prepare('DELETE FROM outbox WHERE id=?').bind(o.id).run(); continue; }
      const c = card(env, l, (o.uncertain ? 'Повтор. ' : '') + (o.kind === 'remind' ? '⏰ ' + REMIND[l.status] : HEAD[o.kind])); body = { text: c.text, reply_markup: c.reply_markup };
    }
    const r = body ? await tg(env, 'sendMessage', { chat_id: owner, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...body }) : { ok: true };
    if (r.ok) { await env.DB.prepare('DELETE FROM outbox WHERE id=?').bind(o.id).run(); continue; }
    // Уведомление не выбрасывается никогда. Если неизвестно, дошло ли оно, повтор помечается словом «Повтор».
    const wait = r.retryAfter ? r.retryAfter * 1000 : Math.min(10 * MIN, MIN * 2 ** Math.min(o.attempts - 1, 4));
    await env.DB.prepare('UPDATE outbox SET next_at=?2,uncertain=MAX(uncertain,?3) WHERE id=?1').bind(o.id, now() + wait, r.uncertain ? 1 : 0).run();
    if (r.uncertain || r.code === 429) return;
  }
}
async function reminders(env) {
  const t = now(), due = (await env.DB.prepare('SELECT id,status,remind_at,remind_kind FROM leads WHERE remind_at<=? ORDER BY remind_at LIMIT 20').bind(t).all()).results;
  for (const l of due) {
    const later = daytime(t);
    if (later > t) { await env.DB.prepare('UPDATE leads SET remind_at=? WHERE id=? AND remind_at=?').bind(later, l.id, l.remind_at).run(); continue; } // ночью не беспокоим
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO outbox(dedup,lead_id,kind,next_at) VALUES('rem:'||?1,?1,'remind',?2) ON CONFLICT(dedup) DO NOTHING`).bind(l.id, t),
      env.DB.prepare('UPDATE leads SET remind_at=?1 WHERE id=?2 AND remind_at=?3').bind(repeatRemind(l.status, t), l.id, l.remind_at)
    ]);
  }
}
async function digest(env) {
  const t = now(), day = localDay(t);
  if (local(t).getUTCHours() < 9 || await getMeta(env, 'digest_day') === day) return;
  const n = await env.DB.prepare(`SELECT SUM(status='new') a,SUM(status='work') b,SUM(status='kp') c,SUM(remind_at IS NOT NULL AND remind_at<?1) d,SUM(status='new' AND created_at<?2) e FROM leads`).bind(Date.parse(day) + DAY - 5 * HOUR, t - DAY).first();
  let q = { waiting: 0, dead: 0 }; try { q = await bufferCount(env); } catch { /* покажем без очереди */ }
  const text = [`<b>Сводка на ${day.slice(8)}.${day.slice(5, 7)}</b>`, `Новых: ${n.a || 0}${n.e ? `, из них дольше суток: ${n.e}` : ''}`, `В работе: ${n.b || 0}`, `Ждут решения по КП: ${n.c || 0}`, `Напоминаний на сегодня: ${n.d || 0}`, q.waiting + q.dead ? `⚠️ В резервной очереди: ${q.waiting}, требуют разбора: ${q.dead}` : ''].filter(Boolean).join('\n');
  await env.DB.batch([setMetaQ(env, 'digest_day', day), env.DB.prepare(`INSERT INTO outbox(dedup,kind,data,next_at) VALUES(?1,'digest',?2,?3) ON CONFLICT(dedup) DO NOTHING`).bind('digest:' + day, text, t)]);
}

/* ---------- Обслуживание ---------- */
async function setup(env) {
  if (!env.TG_BOT_TOKEN) return;
  const want = `${env.PUBLIC_URL}/tg#${(await webhookSecret(env)).slice(0, 8)}`;
  if (await getMeta(env, 'webhook') === want) return;
  const me = await tg(env, 'getMe', {});
  if (!me.ok) return;
  const banned = env.FORBIDDEN_BOTS.toLowerCase().split(',').map(x => x.trim());
  if (banned.includes(me.result.username.toLowerCase())) { await setMetaQ(env, 'bot', 'forbidden').run(); return; } // действующий бот не трогаем
  // У чужого webhook тоже есть хозяин: подключаемся, только если адрес пуст или уже наш.
  const info = await tg(env, 'getWebhookInfo', {});
  if (!info.ok) return;
  if (info.result.url && !info.result.url.startsWith(env.PUBLIC_URL)) { await setMetaQ(env, 'bot', 'webhook_taken').run(); return; }
  const r = await tg(env, 'setWebhook', { url: `${env.PUBLIC_URL}/tg`, secret_token: await webhookSecret(env), allowed_updates: ['message', 'callback_query'], max_connections: 10 });
  if (!r.ok) return;
  await tg(env, 'setMyCommands', { commands: [{ command: 'start', description: 'Начать / Boshlash / Start' }, { command: 'new', description: 'Новая заявка / Yangi ariza / New request' }, { command: 'manager', description: 'Менеджер / Menejer / Manager' }, { command: 'delete', description: 'Удалить черновик / Qoralamani o‘chirish / Delete draft' }] });
  await env.DB.batch([setMetaQ(env, 'webhook', want), setMetaQ(env, 'bot', me.result.username)]);
}
async function catalogTick(env) {
  const t = now(), last = Number(await getMeta(env, 'catalog_try')) || 0;
  if (t - last < HOUR) return;
  await setMetaQ(env, 'catalog_try', t).run();
  await refreshCatalog(env);
}
async function cleanup(env) {
  const day = localDay(now());
  if (await getMeta(env, 'clean_day') === day) return;
  const t = now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM updates WHERE at<?').bind(t - 7 * DAY), env.DB.prepare(`DELETE FROM idem WHERE at<? AND key LIKE 'dup:%'`).bind(t - 2 * DAY),
    env.DB.prepare(`DELETE FROM usage WHERE key NOT LIKE '%'||?1||'%' AND key NOT LIKE '%'||?2||'%'`).bind(day, new Date(t).toISOString().slice(0, 10)),
    env.DB.prepare('DELETE FROM sessions WHERE at<?').bind(t - 30 * DAY), setMetaQ(env, 'clean_day', day)]);
}
async function health(env) {
  let db = false, bot = '', owner = false, tours = '';
  try { await ensureSchema(env); bot = await getMeta(env, 'bot') || ''; owner = !!await getMeta(env, 'owner_id'); tours = JSON.parse(await getMeta(env, 'catalog') || '{}').updated || ''; db = true; } catch { /* db=false */ }
  let buffer = false; try { await bufferCount(env); buffer = true; } catch { /* buffer=false */ }
  return json({ ok: db && buffer, test: env.TEST_MODE === 'true', db, buffer, token: !!env.TG_BOT_TOKEN, bot, owner, catalog: tours, ai: env.AI_ENABLED === 'true' && !!env.AI });
}

/* ---------- Страница владельца ---------- */
/** Подпись Telegram Mini App: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app */
export async function initUser(env, data) {
  const p = new URLSearchParams(data || ''), hash = p.get('hash') || '';
  p.delete('hash');
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const good = hex(await hmac(await hmac('WebAppData', env.TG_BOT_TOKEN), check));
  if (!sameText(good, hash) || now() - Number(p.get('auth_date')) * 1000 > DAY) return null;
  try { return JSON.parse(p.get('user')); } catch { return null; }
}
const csvSig = async (env, exp) => hex(await hmac(env.TG_BOT_TOKEN, 'csv:' + exp));
async function ownerApi(request, env, url) {
  if (!env.TG_BOT_TOKEN) return json({ ok: false }, 403);
  await ensureSchema(env);
  const path = url.pathname.slice('/api/owner/'.length);
  if (path === 'csv') {
    const exp = url.searchParams.get('e') || '';
    if (!(Number(exp) > now()) || !sameText(url.searchParams.get('s') || '', await csvSig(env, exp))) return json({ ok: false, error: 'link_expired' }, 403);
    return csv(env);
  }
  const u = await initUser(env, request.headers.get('X-Init-Data')), owner = await getMeta(env, 'owner_id');
  if (!u || !owner || String(u.id) !== owner) return json({ ok: false, error: 'forbidden' }, 403);
  if (request.method !== 'POST') return json({ ok: false }, 405);
  const b = await request.json().catch(() => ({}));
  if (path === 'list') return json({ ok: true, statuses: STATUS, leads: (await listLeads(env, { status: STATUS[b.status] ? b.status : '', q: cut(b.q, 60), limit: 50, offset: Math.max(0, Number(b.offset) || 0) })).map(l => ({ no: l.no, status: l.status, name: l.name, dest: l.dest, dates: l.dates, at: fmtTime(l.created_at) })) });
  if (path === 'csv-link') { const exp = String(now() + 2 * MIN); return json({ ok: true, url: `${env.PUBLIC_URL}/api/owner/csv?e=${exp}&s=${await csvSig(env, exp)}` }); }
  const l = await getLeadNo(env, b.no);
  if (!l) return json({ ok: false, error: 'not_found' }, 404);
  if (path === 'save') {
    const phone = cut(b.phone, 32);
    if (phone && !phoneOk(phone)) return json({ ok: false, error: 'phone' }, 422);
    await env.DB.batch([env.DB.prepare('UPDATE leads SET name=?2,phone=?3,phone_key=?4,note=?5,updated_at=?6 WHERE id=?1').bind(l.id, cut(b.name, 80) || null, phone ? '+' + phoneKey(phone) : null, phone ? phoneKey(phone) : null, cut(b.note, 2000) || null, now()), eventQ(env, l.id, 'edited', '')]);
    return json({ ok: true });
  }
  if (path === 'status' && STATUS[b.status]) { await setStatus(env, l.id, b.status); return json({ ok: true }); }
  if (path === 'get') {
    const ev = (await env.DB.prepare('SELECT at,kind,data FROM events WHERE lead_id=? ORDER BY at DESC,id DESC LIMIT 50').bind(l.id).all()).results;
    return json({ ok: true, statuses: STATUS, lead: { ...l, id: undefined, source: SOURCE[l.source] || l.source, created_at: fmtTime(l.created_at), remind_at: l.remind_at ? fmtTime(l.remind_at) : '' }, events: ev.map(e => ({ ...e, at: fmtTime(e.at) })) });
  }
  return json({ ok: false }, 404);
}
async function csv(env) {
  // Значения, похожие на формулы, экранируются: Excel не должен выполнять текст клиента.
  const q = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const cols = [['no', '№'], ['status', 'Статус'], ['created_at', 'Создана'], ['source', 'Источник'], ['lang', 'Язык'], ['name', 'Имя'], ['phone', 'Телефон'], ['tg_username', 'Telegram'], ['dest', 'Направление'], ['dates', 'Даты'], ['departure', 'Вылет'], ['people', 'Туристы'], ['budget', 'Бюджет'], ['tour', 'Тур'], ['wish', 'Пожелания'], ['note', 'Заметка']];
  const rows = (await env.DB.prepare('SELECT * FROM leads ORDER BY no').all()).results;
  const val = (l, k) => k === 'status' ? STATUS[l.status].replace(/^\S+\s/, '') : k === 'created_at' ? new Date(l.created_at + 5 * HOUR).toISOString().slice(0, 16).replace('T', ' ') : k === 'source' ? SOURCE[l.source] || l.source : k === 'phone' ? (l.phone || '').replace('+', '') : l[k];
  const body = '\uFEFF' + [cols.map(c => q(c[1])).join(';'), ...rows.map(l => cols.map(c => q(val(l, c[0]))).join(';'))].join('\r\n');
  return new Response(body, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="iklima-leads-${localDay(now())}.csv"`, 'cache-control': 'no-store' } });
}
