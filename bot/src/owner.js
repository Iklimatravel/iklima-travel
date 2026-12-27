import { now, esc, cut, redact, findPhone, fmtTime, atHour, HOUR, localDay } from './util.js';
import { say, kb, btn, tg } from './tg.js';
import { getLeadNo, listLeads, setStatus, setRemind, eventQ, createLeadQ } from './store.js';
import { catalog, tourById, tourTitle, tourPrice, tourLine, exactPrice, findCountry, countryName } from './catalog.js';

export const STATUS = { new: '🆕 Новая', work: '🔧 В работе', kp: '📄 КП отправлено', booked: '✅ Забронировано', refused: '🚫 Отказ' };
export const SOURCE = { site: 'Сайт', instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', telegram: 'Telegram', manual: 'Вручную', other: 'Другое' };
const OPERATORS = /fun\s*&?\s*sun|aqua\s*travel|prestige|kompas|компас|crystal\s*bay|malva|fly\s*khiva|right\s*flight|easy\s*booking|selfie|kaz\s*union|centrum\s*holidays|\banex\b|анекс|asia\s*luxe|\bpegas\b|пегас/iu;

/** Карточка для чата: без имени и телефона, они открываются только на защищённой странице. */
export function card(env, l, head = '') {
  const c = s => esc(redact(s, [l.name])), rows = [
    head && `<b>${esc(head)}</b>`, `<b>№${l.no}</b> · ${STATUS[l.status]} · ${l.lang.toUpperCase()}`,
    l.wants_manager && '👤 <b>Просит менеджера</b>', l.repeat_client && '🔁 Повторный клиент',
    l.tour && `🏝 ${c(l.tour)}`, l.dest && `📍 ${c(l.dest)}`, l.dates && `📅 ${c(l.dates)}`, l.departure && `🛫 ${c(l.departure)}`, l.people && `👥 ${c(l.people)}`,
    l.budget && `💰 ${c(l.budget)}`, l.wish && `📝 ${c(cut(l.wish, 300))}`,
    `🔗 ${SOURCE[l.source] || esc(l.source)} · ${fmtTime(l.created_at)}`, l.remind_at && `⏰ Напомню ${fmtTime(l.remind_at)}`];
  const st = (k, t) => l.status === k ? null : btn(t, `o:st:${l.no}:${k}`);
  return { text: rows.filter(Boolean).join('\n'), ...kb([
    [st('work', '🔧 В работу'), st('kp', '📄 КП отправлено')].filter(Boolean), [st('booked', '✅ Бронь'), st('refused', '🚫 Отказ')].filter(Boolean),
    [btn('⏰ 1 час', `o:rm:${l.no}:1h`), btn('Завтра 10:00', `o:rm:${l.no}:tm`), btn('3 дня', `o:rm:${l.no}:3d`)],
    [{ text: '👤 Контакт', web_app: { url: `${env.PUBLIC_URL}/app#${l.no}` } }, btn('🧾 Подготовить КП', `o:kp:${l.no}`)]
  ]) };
}
const menu = env => kb([[btn('🆕 Новые', 'o:ls:new'), btn('🔧 В работе', 'o:ls:work')], [btn('📄 КП отправлено', 'o:ls:kp')], [{ text: '📋 Все заявки', web_app: { url: `${env.PUBLIC_URL}/app` } }]]);
const HELP = 'Управление заявками.\n\n• Перешлите сюда сообщение клиента или напишите «+ текст», и я создам заявку.\n• Напишите номер заявки, имя или телефон, чтобы найти её.\n• /client включает режим клиента для проверки бота, /owner возвращает сюда.';

export function parsePrice(s) {
  const m = String(s).match(/([$€])\s*(\d[\d\s.,]*)|(\d[\d\s.,]*)\s*(\$|€|usd|eur|uzs|rub|долл\p{L}*|евро|сум\p{L}*|so[‘'ʻ’`]?m|руб\p{L}*|₽)/iu);
  if (!m) return null;
  const amount = Number((m[2] || m[3]).replace(/[\s]/g, '').replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.').replace(/[.,]$/, ''));
  const c = (m[1] || m[4]).toLowerCase();
  const currency = /^(\$|usd|долл)/.test(c) ? 'USD' : /^(€|eur|евро)/.test(c) ? 'EUR' : /^(руб|rub|₽)/.test(c) ? 'RUB' : 'UZS';
  return amount > 0 ? { amount, currency } : null;
}
/** Задание на КП. Без подтверждённой цены не создаётся, личных данных клиента в нём нет. */
export function kpTask(l, option) {
  if (!option?.price?.amount || !option.price.source || !option.price.checked_at) throw new Error('kp_without_price');
  const c = s => s ? redact(s, [l.name]) : '';
  const data = { template: 'kp-a', lang: l.lang, lead: l.no, offer_date: localDay(now()), destination: c(l.dest), dates: c(l.dates), departure: c(l.departure), party: c(l.people), wishes: c(l.wish), options: [option] };
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== ''));
}
const kpMessage = task => say(0, `Задание на КП по заявке №${task.lead}. Перешлите это сообщение Claude:\n\n<pre>${esc(`Собери КП по шаблону семейства A. Цену не меняй. Чего нет в данных (рейс, номер, питание), спроси у меня, не придумывай.\n${JSON.stringify(task, null, 1)}`)}</pre>`,
  kb([[btn('📄 КП отправлено клиенту', `o:st:${task.lead}:kp`)]]));
const saveKp = (env, l, task) => [env.DB.prepare('INSERT INTO kp(lead_id,body,at) VALUES(?1,?2,?3) ON CONFLICT(lead_id) DO UPDATE SET body=?2,at=?3').bind(l.id, JSON.stringify(task), now()), eventQ(env, l.id, 'kp_task', '')];

export async function ownerTurn(env, s, { msg, cb, updateId }) {
  const text = cut(msg?.text || msg?.caption, 1500), plan = { out: [], q: [] };
  if (cb?.data?.startsWith('o:')) {
    const [, act, a, b] = cb.data.split(':');
    if (act === 'ls') {
      const ls = await listLeads(env, { status: a, limit: 10 });
      plan.out = ls.length ? ls.map(l => { const c = card(env, l); return say(0, c.text, { reply_markup: c.reply_markup }); }) : [say(0, 'Здесь пусто.', menu(env))];
      return plan;
    }
    let l = await getLeadNo(env, a);
    if (!l) { plan.out = [say(0, 'Заявка не найдена.')]; return plan; }
    const redraw = async () => { l = await getLeadNo(env, a); const c = card(env, l); plan.out.push({ method: 'editMessageText', body: { chat_id: 0, message_id: cb.message?.message_id, text: c.text, parse_mode: 'HTML', reply_markup: c.reply_markup } }); };
    if (act === 'st' && STATUS[b]) { await setStatus(env, l.id, b); if (cb.message?.text?.startsWith('Задание')) plan.out = [say(0, `№${l.no}: ${STATUS[b]}`)]; else await redraw(); }
    if (act === 'rm') { const t = now(); await setRemind(env, l.id, b === '1h' ? t + HOUR : atHour(t, 10, b === 'tm' ? 1 : 3)); await redraw(); }
    if (act === 'kp') showPrice(await catalog(env), l, s, plan);
    if (act === 'kp2') act2(s, plan, l);
    if (act === 'kc') {
      const cat = await catalog(env), t = tourById(cat, l.tour_id), p = t && parsePrice(exactPrice(t));
      if (!p) act2(s, plan, l);
      else if (b !== priceTag(t)) showPrice(cat, l, s, plan, 'Цена в каталоге изменилась, проверьте новую.\n\n');
      else {
        const task = kpTask(l, { hotel: t.h, resort: t.r[0], details: tourLine(t, 'ru'), price: { ...p, text: tourPrice(t), basis: t.pp === 'fam' ? 'family_2_2' : 'person', source: 'Каталог сайта, подтвердил Рахим', catalog_date: cat.updated, checked_at: new Date(now()).toISOString() } });
        plan.q = saveKp(env, l, task); plan.out = [kpMessage(task)]; s.await = null;
      }
    }
    return plan;
  }
  if (text === '/start' || text === '/owner' || text === '/help' || text === '/menu') { s.await = null; plan.out = [say(0, HELP, menu(env))]; return plan; }

  const fwd = msg?.forward_origin;
  if (fwd || text.startsWith('+')) {
    const body = fwd ? text : text.slice(1).trim();
    if (!body) { plan.out = [say(0, 'Нужен текст. Фото, документы и голосовые бот не сохраняет.')]; return plan; }
    s.await = null;
    const u = fwd?.sender_user, who = u ? 'u' + u.id : fwd?.sender_user_name ? 'n' + fwd.sender_user_name : '';
    // Несколько пересланных подряд сообщений одного человека складываются в одну заявку.
    if (who && s.fwd?.who === who && now() - s.fwd.at < 10 * 60000) {
      const phone = findPhone(body);
      plan.q = [env.DB.prepare(`UPDATE leads SET wish=substr(COALESCE(wish||char(10),'')||?2,1,1000),phone=COALESCE(phone,?3),phone_key=COALESCE(phone_key,?4),updated_at=?5 WHERE id=?1`).bind(s.fwd.id, body, phone || null, phone ? phone.slice(1) : null, now()), eventQ(env, s.fwd.id, 'owner_add', '')];
      s.fwd.at = now(); plan.out = [say(0, 'Добавил к той же заявке.')]; return plan;
    }
    const id = crypto.randomUUID(), c = findCountry(body);
    const lead = { id, channel: 'owner', source: 'manual', lang: 'ru', name: cut(u ? [u.first_name, u.last_name].filter(Boolean).join(' ') : fwd?.sender_user_name, 80), tg_id: u ? String(u.id) : '', tg_username: u?.username || '', phone: findPhone(body), dest: c ? countryName(c, 'ru') : '', wish: cut(body, 1000) };
    plan.leadReq = 'tg:' + updateId; plan.leadQ = extra => createLeadQ(env, lead, plan.leadReq, extra);
    if (who) s.fwd = { who, id, at: now() };
    return plan;
  }
  if (s.await?.kind === 'kp' && text && !text.startsWith('/')) {
    const l = await getLeadNo(env, s.await.no), p = parsePrice(text);
    if (!l) { s.await = null; plan.out = [say(0, 'Заявка не найдена.')]; return plan; }
    if (!p) { plan.out = [say(0, 'Не вижу цены с валютой, поэтому КП не готовлю. Пример: Rixos Radamis 5*, 3504 USD за двоих')]; return plan; }
    if (OPERATORS.test(text)) { plan.out = [say(0, 'В тексте есть название туроператора, в КП оно попасть не должно. Пришлите строку без него.')]; return plan; }
    const task = kpTask(l, { hotel: redact(cut(text, 300), [l.name], false), price: { ...p, text: cut(text, 300), source: 'Ввёл Рахим', checked_at: new Date(now()).toISOString() } });
    s.await = null; plan.q = saveKp(env, l, task); plan.out = [kpMessage(task)]; return plan;
  }
  if (!text) { plan.out = [say(0, 'Я понимаю текст и пересланные сообщения.')]; return plan; }
  const found = await listLeads(env, { q: text, limit: 5 });
  plan.out = found.length ? found.map(l => { const c = card(env, l); return say(0, c.text, { reply_markup: c.reply_markup }); }) : [say(0, 'Ничего не нашёл. Чтобы создать заявку, начните сообщение с «+».', menu(env))];
  return plan;
}
/** Метка цены в кнопке: подтвердить можно только ту цену, которую владелец видел в сообщении. */
const priceTag = t => exactPrice(t).replace(/\D/g, '') + (exactPrice(t).includes('€') ? 'e' : 'd');
function showPrice(cat, l, s, plan, lead = '') {
  const t = l.tour_id && tourById(cat, l.tour_id);
  if (!t || !exactPrice(t)) return act2(s, plan, l);
  plan.out = [say(0, `${lead}Цена из каталога сайта от ${cat.updated}:\n<b>${esc(tourTitle(t))}</b>\n${esc(tourPrice(t))}\n\nПодтверждаете её для КП?`, kb([[btn('✅ Подтверждаю', `o:kc:${l.no}:${priceTag(t)}`), btn('Другая цена', `o:kp2:${l.no}`)]]))];
}
function act2(s, plan, l) {
  s.await = { kind: 'kp', no: l.no };
  plan.out = [say(0, `КП по заявке №${l.no}. Напишите отель и цену одной строкой, без названия туроператора.\nПример: Rixos Radamis 5*, 3504 USD за двоих`)];
}
export const send = async (env, chat, items) => {
  for (const it of items) { const r = await tg(env, it.method, { ...it.body, chat_id: chat }); if (!r.ok && r.code === 429) { await new Promise(x => setTimeout(x, Math.min(r.retryAfter || 1, 5) * 1000)); await tg(env, it.method, { ...it.body, chat_id: chat }); } }
};
