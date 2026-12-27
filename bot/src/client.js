import { now, cut, esc, findPhone, phoneOk, phoneKey, redact } from './util.js';
import { say, kb, btn, chunk } from './tg.js';
import { tr, T, guessLang } from './i18n.js';
import { FIELDS, LIMITS, eventQ } from './store.js';
import { COUNTRIES, countryName, findCountry, findMonths, toursFor, tourById, tourTitle, tourPrice, tourLine, catalog } from './catalog.js';
import { askAi } from './ai.js';

const STEPS = ['dest', 'dates', 'people', 'budget', 'phone'];
const POLICY = 'bot-test-2026-12-27';
const SOURCES = { ig: 'instagram', instagram: 'instagram', fb: 'facebook', facebook: 'facebook', wa: 'whatsapp', whatsapp: 'whatsapp', site: 'site', tg: 'telegram' };
export const sourceOf = p => SOURCES[String(p || '').toLowerCase().split(/[_-]/)[0]] || '';
export const MANAGER = /^\/(?:manager|human)\b|(?:позов|соедин|свяжите|переключ|дайте)[\p{L}]*\s+(?:\S+\s+){0,3}(?:менеджер|человек|оператор)|нужен\s+(?:живой\s+)?(?:менеджер|оператор|человек)(?!\p{L})|(?:поговорить|связаться|пообщаться)\s+(?:\S+\s+){0,2}(?:менеджер|человеком|оператор)|жив(?:ой|ого|ому|ым)\s+(?:человек|менеджер|оператор)|(?:menejer|operator)\S*\s+(?:\S+\s+){0,2}(?:kerak|bilan|chaqir|ulang|gaplash)|(?:jonli\s+odam|odam\s+bilan\s+gaplash)|(?:speak|talk|connect)\s+(?:\S+\s+){0,3}(?:human|manager|agent|person)/iu;
const ASKS_PRICE = /цен[аыу]|сколько|стоит|стоимост|почём|narx|qancha|necha pul|price|cost|how much/iu;
const ASKS_ROOMS = /(?<!\p{L})мест[ао]?(?!\p{L})|налич|гарант|joy(?:lar)?(?!\p{L})|kafolat|availab|guarantee/iu;
const ASKS_VISA = /(?<!\p{L})виз[аыуе]|viza|visa/iu;
const CHILD = /реб[её]н|дет(?:и|ей|ьми)|bola|child|kid/iu;

const nextStep = s => STEPS.find(k => !s.draft[k] && !s.skip?.[k]) || 'confirm';
const freshDraft = s => { s.draft = {}; s.skip = {}; s.draftId = crypto.randomUUID(); s.shown = ''; s.step = 'dest'; };

function ask(s, step, lead = '') {
  if (step === 'confirm') return confirm(s, lead);
  const L = s.lang, t = k => tr(L, k), text = [lead, step === 'people' && s.needAges ? t('age') : t(step)].filter(Boolean).join('\n\n');
  const skip = [btn(t('skip'), `skip:${step}`)];
  if (step === 'dest') return say(0, text, kb([...chunk(['uae', 'egypt', 'turkey', 'maldives', 'thai', 'vietnam', 'qatar', 'bali'].map(c => btn(countryName(c, L), `dest:${c}`)), 2), skip]));
  if (step === 'dates') return say(0, text, kb([[btn(t('soon'), 'dates:soon'), btn(t('nextm'), 'dates:nextm')], [btn(t('notsure'), 'skip:dates')]]));
  if (step === 'people') return say(0, text, s.needAges ? kb([skip]) : kb([[btn(t('p1'), 'people:p1'), btn(t('p2'), 'people:p2')], [btn(t('p2c1'), 'people:p2c1'), btn(t('p2c2'), 'people:p2c2')], skip]));
  if (step === 'budget') return say(0, text, kb([[btn(t('notsure'), 'skip:budget')]]));
  return say(0, text, { reply_markup: { keyboard: [[{ text: t('share'), request_contact: true }], [{ text: t('tgonly') }]], resize_keyboard: true, one_time_keyboard: true } });
}
export function summary(s) {
  const d = s.draft;
  return ['tour', 'dest', 'dates', 'departure', 'people', 'budget', 'wish', 'phone'].filter(k => d[k]).map(k => `${tr(s.lang, 'f_' + k)}: <b>${esc(d[k])}</b>`).join('\n');
}
function confirm(s, lead = '') {
  const t = k => tr(s.lang, k);
  return say(0, [lead, `${t('check')}\n${summary(s)}`, t('consent')].filter(Boolean).join('\n\n'), kb([[btn(t('send'), 'send')], [btn(t('edit'), 'edit'), btn(t('human'), 'mgr')]]));
}
async function offers(env, s) {
  const c = findCountry(s.draft.dest);
  if (!c || s.shown === c || s.draft.tour) return [];
  s.shown = c;
  const cat = await catalog(env), list = toursFor(cat, c, findMonths(s.draft.dates));
  if (!list.length) return [];
  // Карточки собирает код из каталога сайта. Модель цен не видит и не пишет.
  const body = list.map((t, i) => `<b>${i + 1}. ${esc(tourTitle(t, s.lang))}</b>\n${esc(tourLine(t, s.lang))}\n💵 ${esc(tourPrice(t, s.lang))}`).join('\n\n');
  return [say(0, `${tr(s.lang, 'offers', { d: cat.updated })}\n\n${body}`, kb([list.map((t, i) => btn(tr(s.lang, 'want', { n: i + 1 }), `tour:${t.id}`))]))];
}
/** Убирает клавиатуру «поделиться номером»: Telegram не даёт сделать это вместе с кнопками под сообщением. */
const dropKeyboard = (s, before) => before === 'phone' && s.step !== 'phone' ? [say(0, tr(s.lang, 'ok'), { reply_markup: { remove_keyboard: true } })] : [];

async function proceed(env, s, lead, before) {
  const step = s.step = nextStep(s);
  const cards = await offers(env, s);
  const q = ask(s, step, cards.length ? '' : lead);
  return [...dropKeyboard(s, before), ...(cards.length && lead ? [say(0, lead)] : []), ...cards, q];
}
function leadFrom(s, from, extra = {}) {
  const d = s.draft;
  return { id: s.draftId, channel: 'telegram', source: s.source || 'telegram', lang: s.lang, name: cut(from.first_name, 80), tg_id: String(from.id), tg_username: from.username || '',
    phone: d.phone || '', consent_at: now(), policy: POLICY, ...Object.fromEntries(FIELDS.map(f => [f, d[f]])), ...extra };
}
/** Дополняет уже отправленную заявку: запись в историю и одно уведомление владельцу, даже если сообщений несколько. */
function appendQ(env, leadId, text) {
  const t = now();
  return [eventQ(env, leadId, 'client_msg', cut(text, 1000), t), env.DB.prepare('UPDATE leads SET updated_at=? WHERE id=?').bind(t, leadId),
    env.DB.prepare(`INSERT INTO outbox(dedup,lead_id,kind,next_at) VALUES('msg:'||?1,?1,'client_msg',?2) ON CONFLICT(dedup) DO NOTHING`).bind(leadId, t + 60000)];
}

/**
 * Обрабатывает одно событие клиента. Возвращает план: что записать и что ответить.
 * Ничего не отправляет сам, поэтому при сбое базы событие можно безопасно обработать ещё раз.
 */
export async function clientTurn(env, s, { msg, cb, from, useAi = true }) {
  const text = cut(msg?.text, 1500), data = cb?.data || '';
  if (!s.draft) freshDraft(s);
  if (!s.lang) s.lang = text && !text.startsWith('/') ? guessLang(text) : ({ uz: 'uz', en: 'en' })[from.language_code?.slice(0, 2)] || 'ru';
  s.source ||= '';
  const L = () => s.lang, t = (k, v) => tr(L(), k, v), before = s.step, plan = { out: [], q: [] };

  if (text.startsWith('/start')) {
    const arg = text.split(/\s+/)[1] || '';
    s.source ||= sourceOf(arg) || 'telegram'; // первый источник клиента не перезаписывается
    if (s.sent) { s.sent = null; freshDraft(s); }
    const hit = arg.match(/^site[_-](t[a-z0-9]+)$/i), tour = hit && tourById(await catalog(env), hit[1]);
    if (tour) pickTour(s, tour);
    const hello = [env.TEST_MODE === 'true' ? t('test') : '', t('hi')].filter(Boolean).join('\n\n');
    plan.out = [say(0, hello, kb([[btn('Русский', 'lang:ru'), btn('O‘zbekcha', 'lang:uz'), btn('English', 'lang:en')]])), ...await proceed(env, s, '', before)];
    return plan;
  }
  s.source ||= 'telegram';
  if (text === '/delete') { freshDraft(s); s.hist = []; s.sent = null; plan.out = [say(0, t('deleted'), { reply_markup: { remove_keyboard: true } })]; return plan; }
  if (text === '/new' || data === 'new') { freshDraft(s); s.sent = null; s.hist = []; plan.out = await proceed(env, s, '', before); return plan; }
  if (data.startsWith('lang:') && T[data.slice(5)]) {
    s.lang = data.slice(5); s.langSet = true; s.shown = '';
    plan.out = s.sent ? [say(0, t('ok'))] : await proceed(env, s, t('hi'), before); return plan;
  }
  if (!data && text && !s.langSet) s.lang = guessLang(text, s.lang);

  // Просьба о человеке: заявка уходит владельцу сразу, с тем, что уже известно.
  if (data === 'mgr' || (text && MANAGER.test(text))) return handoff(env, s, from, text, plan);
  if (data === 'send') {
    if (s.sent) { plan.submit = { req: s.sent.req, again: true }; return plan; }
    if (!STEPS.some(k => s.draft[k]) && !s.draft.wish && !s.draft.tour) { plan.out = [say(0, t('nothing')), ask(s, 'dest')]; return plan; }
    return submit(s, from, plan, {});
  }
  if (msg && !text && !msg.contact) { plan.out = [say(0, t('media'))]; return plan; }

  if (s.sent && !data) { // заявка уже отправлена: сообщение добавляется к ней
    plan.append = { req: s.sent.req, text: text || (msg?.contact ? 'Клиент прислал номер' : '') };
    if (msg?.contact) plan.append.phone = '+' + phoneKey(msg.contact.phone_number);
    return plan;
  }
  if (s.sent) { plan.out = [say(0, t('ok'), kb([[btn(t('again'), 'new')]]))]; return plan; }

  if (data === 'edit') { plan.out = [say(0, t('what'), kb([...chunk(STEPS.map(k => btn(t('f_' + k), `ed:${k}`)), 2)]))]; return plan; }
  const [act, val] = data.split(':');
  if (act === 'ed' && STEPS.includes(val)) { delete s.draft[val]; delete s.skip[val]; if (val === 'dest') { delete s.draft.tour; delete s.draft.tour_id; } s.needAges = false; s.step = val; plan.out = [ask(s, val)]; return plan; }
  if (act === 'skip' && STEPS.includes(val)) { s.skip[val] = 1; s.needAges = false; plan.out = await proceed(env, s, '', before); return plan; }
  if (act === 'dest' && COUNTRIES[val]) { s.draft.dest = countryName(val, L()); plan.out = await proceed(env, s, '', before); return plan; }
  if (act === 'dates' && ['soon', 'nextm'].includes(val)) { s.draft.dates = `${t(val)} (${new Date(now()).toISOString().slice(0, 10)})`; plan.out = await proceed(env, s, '', before); return plan; }
  if (act === 'people' && ['p1', 'p2', 'p2c1', 'p2c2'].includes(val)) {
    if (val.includes('c')) { s.needAges = t(val); s.step = 'people'; plan.out = [ask(s, 'people')]; return plan; }
    s.draft.people = t(val); plan.out = await proceed(env, s, '', before); return plan;
  }
  if (act === 'tour') {
    const tour = tourById(await catalog(env), val);
    if (tour) pickTour(s, tour);
    plan.out = await proceed(env, s, '', before); return plan;
  }
  if (data) { plan.out = [ask(s, s.step = nextStep(s))]; return plan; } // кнопка из старого сообщения

  if (msg.contact) {
    if (msg.contact.user_id === from.id && phoneOk(msg.contact.phone_number)) s.draft.phone = '+' + phoneKey(msg.contact.phone_number);
    plan.out = await proceed(env, s, s.draft.phone ? '' : t('nophone'), before); return plan;
  }
  if (Object.values(T).some(x => x.tgonly === text)) { s.skip.phone = 1; plan.out = await proceed(env, s, '', before); return plan; }

  const phone = findPhone(text);
  if (phone) s.draft.phone = phone;
  if (phone && text.replace(/[\d\s()+.-]/g, '').length < 3) { plan.out = await proceed(env, s, '', before); return plan; }
  if (before === 'phone' && !phone && /^[\d\s()+-]{5,}$/.test(text)) { plan.out = [ask(s, 'phone', t('nophone'))]; return plan; }
  if (s.needAges) { s.draft.people = cut(`${s.needAges}: ${redact(text)}`, LIMITS.people); s.needAges = false; plan.out = await proceed(env, s, '', before); return plan; }

  const step = STEPS.includes(s.step) ? s.step : 'confirm';
  const names = [from.first_name, from.last_name];
  const r = useAi ? await askAi(env, { text, lang: L(), draft: s.draft, history: s.hist || [], tgId: from.id, names }) : null;
  if (!r) { fillPlain(s, step, text); plan.out = await proceed(env, s, ASKS_PRICE.test(text) || ASKS_ROOMS.test(text) ? t('noprice') : '', before); return plan; }

  // Модель иногда принимает вопрос о визе, цене или местах за просьбу о менеджере. Сама она заявку в таком случае
  // не отправляет: клиент получает ответ и кнопку «Менеджер».
  const soft = r.manager && (/\?/.test(text) || ASKS_PRICE.test(text) || ASKS_ROOMS.test(text) || ASKS_VISA.test(text));
  if (r.manager && !soft) return handoff(env, s, from, text, plan);
  const had = s.draft.dest;
  Object.assign(s.draft, r.fields);
  if (r.country && !r.fields.dest && !s.draft.dest) s.draft.dest = countryName(r.country, L());
  if (!Object.keys(r.fields).length && !r.reply) fillPlain(s, step, text);
  if (had !== s.draft.dest && s.draft.tour && findCountry(had) !== findCountry(s.draft.dest)) { delete s.draft.tour; delete s.draft.tour_id; }
  if (r.fields.people && CHILD.test(r.fields.people) && !/\d\s*(?:год|лет|мес|yosh|year|month|y\.?o)|\(\s*\d/iu.test(r.fields.people) && !s.agesAsked) {
    s.agesAsked = true; s.needAges = r.fields.people; delete s.draft.people;
  }
  const reply = r.reply || (ASKS_PRICE.test(text) || ASKS_ROOMS.test(text) ? t('noprice') : t('ok'));
  s.hist = [...(s.hist || []), { role: 'user', content: r.clean }, { role: 'assistant', content: reply }].slice(-6);
  const out = await proceed(env, s, esc(reply), before);
  if (soft && s.step !== 'confirm') { // у шага с телефоном другая клавиатура, поэтому кнопка идёт отдельным сообщением
    const rows = out[out.length - 1].body.reply_markup.inline_keyboard, human = [btn(t('human'), 'mgr')];
    if (rows) rows.push(human); else out.splice(-1, 0, say(0, t('noprice'), kb([human])));
  }
  plan.out = out;
  return plan;
}

/** Без ИИ ответ клиента записывается дословно в поле текущего вопроса, направление узнаётся по словарю. */
function fillPlain(s, step, text) {
  const d = s.draft, country = findCountry(text);
  if (step === 'dest') {
    d.dest = country ? countryName(country, s.lang) : cut(text, LIMITS.dest);
    if (!d.dates && findMonths(text).length) d.dates = cut(text, LIMITS.dates);
    if (text.length > 25) d.wish = cut([d.wish, text].filter(Boolean).join('\n'), LIMITS.wish);
  } else if (step === 'phone' || step === 'confirm') d.wish = cut([d.wish, text].filter(Boolean).join('\n'), LIMITS.wish);
  else d[step] = cut(text, LIMITS[step]);
}
function pickTour(s, tour) {
  s.draft.tour = cut(tourTitle(tour, 'ru'), LIMITS.tour); s.draft.tour_id = tour.id;
  s.draft.dest = countryName(tour.c, s.lang); s.draft.dates = cut((tour.d[{ ru: 0, uz: 1, en: 2 }[s.lang]] || tour.d[0]).split('·')[0], LIMITS.dates);
}
function submit(s, from, plan, extra) {
  const req = 'draft:' + s.draftId;
  plan.submit = { req, lead: leadFrom(s, from, extra) };
  s.sent = { req }; s.hist = []; s.step = 'sent';
  return plan;
}
function handoff(env, s, from, text, plan) {
  if (s.sent) { plan.append = { req: s.sent.req, text: text || 'Просит менеджера', manager: true }; return plan; }
  const wish = text && !text.startsWith('/') ? cut([s.draft.wish, text].filter(Boolean).join('\n'), LIMITS.wish) : s.draft.wish;
  return submit(s, from, plan, { wants_manager: 1, wish });
}
export { appendQ };
