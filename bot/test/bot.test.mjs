// Приёмочные тесты: Worker целиком в workerd, D1 и Durable Object настоящие (локальные), данные вымышленные.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createTestHarness } from 'wrangler';
import { safeReply, groundedField, parseReply } from '../src/ai.js';
import { redact, findPhone, daytime, atHour } from '../src/util.js';
import { exactPrice, findMonths } from '../src/catalog.js';
import { MANAGER } from '../src/client.js';
import { parsePrice, kpTask } from '../src/owner.js';

const TOKEN = '0:unit-test-not-a-real-token', SECRET = createHmac('sha256', TOKEN).update('webhook-secret-v1').digest('hex');
const H = 3600e3, OWNER = 900;
let srv, upd = 1000, user = 5000, shift = 0;
const post = (p, b, h = {}) => srv.fetch(p, { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json', ...h } });
const set = b => post('/__set', b);
const sql = async (q, ...a) => (await (await post('/__sql', { q, a })).json()).results;
const sent = async () => (await srv.fetch('/__sent')).json();
const cron = () => srv.fetch('/__cron');
const clock = async ms => { shift = ms; await set({ shift }); };
// Сдвиг часов так, чтобы в Ташкенте было hh:mm завтрашнего дня + days.
const tashkent = (hh, mm = 0, days = 1) => clock(atHour(Date.now(), hh, days) + mm * 60e3 - Date.now());
const from = (id, x = {}) => ({ id, is_bot: false, first_name: 'Тест', language_code: 'ru', ...x });
const hook = body => post('/tg', body, { 'X-Telegram-Bot-Api-Secret-Token': SECRET });
async function text(id, t, x = {}, m = {}) { const b = { update_id: ++upd, message: { message_id: upd, date: 1, text: t, from: from(id, x), chat: { id, type: 'private' }, ...m } }; const r = await hook(b); return { r, b, out: (await sent()).filter(s => s.body.chat_id === id) }; }
async function tap(id, data, x = {}) { const b = { update_id: ++upd, callback_query: { id: 'c', data, from: from(id, x), message: { message_id: 1, chat: { id, type: 'private' }, text: '' } } }; const r = await hook(b); return { r, b, out: (await sent()).filter(s => s.body.chat_id === id) }; }
const all = o => o.map(s => s.body.text || '').join('\n');
const buttons = o => o.flatMap(s => s.body.reply_markup?.inline_keyboard?.flat() || []);
/** Полный путь клиента кнопками, без ИИ. */
async function viaButtons(id, { start = '/start', lang = 'ru', dest = 'dest:uae' } = {}) {
  await text(id, start); await tap(id, 'lang:' + lang); await tap(id, dest); await tap(id, 'dates:nextm'); await tap(id, 'people:p2'); await tap(id, 'skip:budget');
  const c = await tap(id, 'skip:phone'); assert.ok(buttons(c.out).some(b => b.callback_data === 'send'), 'экран проверки заявки не показан');
  return tap(id, 'send');
}
const form = (n, x = {}) => ({ request_id: `synthetic-request-${n}`, name: 'Тест Тестов', contact: '+998 90 000 ' + String(1000 + n), dest: 'Дубай', consent: true, ...x });

before(async () => {
  srv = createTestHarness({ root: import.meta.dirname, workers: [{ configPath: './wrangler.test.jsonc' }] });
  await srv.listen();
  const tours = JSON.parse(await readFile(new URL('../../tours.json', import.meta.url), 'utf8'));
  await set({ tours }); await tashkent(12);
  await cron();
  await text(OWNER, '/owner', { username: 'iklimatravelvip', first_name: 'Владелец' });
}, { timeout: 60000 });
after(() => srv.close());
beforeEach(async () => { await set({ db: true, buf: true, tg: 'ok', ai: null }); await cron(); await sent(); await srv.fetch('/__ai'); });

// Скрытая ошибка в обработке увела бы событие в резервную очередь: после каждого теста она должна быть пустой.
afterEach(async () => { await set({ db: true, buf: true }); assert.deepEqual(await (await srv.fetch('/__cnt')).json(), { waiting: 0, dead: 0 }); });

test('1. Приём: 50 заявок с формы, бота и вручную сохраняются с верным источником', async () => {
  const base = (await sql('SELECT COUNT(*) n FROM leads'))[0].n;
  const src = ['site', 'instagram', 'facebook', 'whatsapp'];
  for (let i = 0; i < 20; i++) { const r = await (await post('/api/lead', form(i, { source: src[i % 4], lang: ['ru', 'uz', 'en'][i % 3] }))).json(); assert.ok(r.ok && r.no); }
  const start = ['ig_bio', 'fb_page', 'wa_auto', 'site_header', ''], ex = ['instagram', 'facebook', 'whatsapp', 'site', 'telegram'];
  for (let i = 0; i < 20; i++) {
    const id = ++user, { out } = await viaButtons(id, { start: '/start ' + start[i % 5], lang: ['ru', 'uz', 'en'][i % 3] });
    assert.match(all(out), /\d{4}/);
    const [l] = await sql('SELECT source,lang,tg_id FROM leads WHERE tg_id=?', String(id));
    assert.equal(l.source, ex[i % 5]); assert.equal(l.lang, ['ru', 'uz', 'en'][i % 3]);
  }
  for (let i = 0; i < 10; i++) await text(OWNER, `+ Хочет в Турцию, вариант ${i}, +998 91 000 ${2000 + i}`);
  assert.equal((await sql('SELECT COUNT(*) n FROM leads'))[0].n - base, 50);
  assert.equal((await sql(`SELECT COUNT(*) n FROM leads WHERE source='manual' AND phone IS NOT NULL AND dest='Турция'`))[0].n, 10);
  for (const s of src) assert.equal((await sql(`SELECT COUNT(*) n FROM leads WHERE channel='form' AND source=?`, s))[0].n, 5);
});

test('2. Дубли: повторы формы, доставок Telegram и одинаковой заявки; разные запросы не склеиваются', async () => {
  const n0 = (await sql('SELECT COUNT(*) n FROM leads'))[0].n;
  const f = form(100), many = await Promise.all(Array.from({ length: 20 }, () => post('/api/lead', f).then(r => r.json())));
  assert.equal(new Set(many.map(x => x.no)).size, 1);
  const again = await (await post('/api/lead', { ...f, request_id: 'synthetic-request-other-key' })).json();
  assert.equal(again.duplicate, true); assert.equal(again.no, many[0].no);
  assert.equal((await sql('SELECT COUNT(*) n FROM leads'))[0].n - n0, 1);
  const other = await (await post('/api/lead', { ...f, request_id: 'synthetic-request-new-trip', dest: 'Турция' })).json();
  assert.ok(!other.duplicate); assert.notEqual(other.no, many[0].no);
  assert.equal((await sql('SELECT repeat_client r FROM leads WHERE no=?', other.no))[0].r, 1);

  const id = ++user, { b } = await viaButtons(id);
  await Promise.all(Array.from({ length: 20 }, () => hook(b)));
  await tap(id, 'send');
  assert.equal((await sql('SELECT COUNT(*) n FROM leads WHERE tg_id=?', String(id)))[0].n, 1);
  const id2 = ++user; await viaButtons(id2); await tap(id2, 'new'); await viaButtons(id2);
  assert.equal((await sql('SELECT COUNT(*) n FROM leads WHERE tg_id=?', String(id2)))[0].n, 1);
  await tap(id2, 'new'); await viaButtons(id2, { dest: 'dest:egypt' });
  assert.equal((await sql('SELECT COUNT(*) n FROM leads WHERE tg_id=?', String(id2)))[0].n, 2);
});

test('3. Уведомление приходит владельцу сразу и без имени и телефона', async () => {
  await post('/api/lead', form(200, { name: 'Секретов', contact: '+998 93 111 22 33', wish: 'Перезвоните Секретов +998 93 111 22 33' }));
  const s = (await sent()).filter(x => x.body.chat_id == OWNER);
  assert.equal(s.length, 1); assert.match(s[0].body.text, /Новая заявка/);
  assert.doesNotMatch(JSON.stringify(s), /Секретов|111.?22.?33/);
});

test('4. ИИ: поля из диалога, личные данные в модель не попадают', async () => {
  const id = ++user;
  await text(id, '/start ig_bio', { first_name: 'Акмаль' }); await srv.fetch('/__ai');
  await set({ ai: { reply: 'Отлично, Дубай в феврале! Кто поедет?', fields: { dest: 'Дубай', dates: 'февраль, 7 ночей', departure: '', people: '', budget: '', wish: 'отель у моря' }, country: 'uae', manager: false } });
  const { out } = await text(id, 'Меня зовут Акмаль, хочу в Дубай в феврале на 7 ночей, отель у моря. Мой номер +998 90 123 45 67, паспорт AB1234567', { first_name: 'Акмаль' });
  const ai = JSON.stringify(await (await srv.fetch('/__ai')).json());
  assert.doesNotMatch(ai, /Акмаль|123.?45.?67|AB1234567/); assert.match(ai, /Дубай/);
  assert.match(all(out), /Дубай в феврале/);
  const st = JSON.parse((await sql('SELECT state FROM sessions WHERE tg_id=?', String(id)))[0].state);
  assert.equal(st.draft.dest, 'Дубай'); assert.equal(st.draft.phone, '+998901234567'); assert.equal(st.step, 'people');
});

test('5. ИИ не может назвать цену, обещать места или визу, дописать данные за клиента', async () => {
  const bad = ['Тур стоит 900 $ на двоих.', 'Примерно 1200 долларов', 'Narxi 500 dollar', 'Места есть, бронируйте!', 'Вылет в 04:55', 'Виза не нужна', 'It costs about 700 USD', 'Rooms are available', 'Напишите на https://evil.example', '9 млн сум хватит'];
  for (const b of bad) assert.equal(safeReply(b, 'хочу в дубай на двоих'), false, b);
  assert.equal(safeReply('Хорошо, 7 ночей в феврале. Кто поедет?', 'на 7 ночей в феврале'), true);
  assert.equal(groundedField('до 2000 $', 'хочу в дубай'), false);
  const id = ++user; await text(id, '/start');
  await set({ ai: { reply: 'Тур в Дубай стоит 777 $, места есть!', fields: { dest: 'Дубай', budget: '777 $', dates: '15 марта' }, country: 'uae', manager: false } });
  const { out } = await text(id, 'сколько стоит Дубай?');
  assert.doesNotMatch(all(out), /777|места есть/); assert.match(all(out), /подтвердит менеджер/); assert.match(all(out), /Из каталога от \d\d\.\d\d\.\d{4}/);
  const d = JSON.parse((await sql('SELECT state FROM sessions WHERE tg_id=?', String(id)))[0].state).draft;
  assert.equal(d.budget, undefined); assert.equal(d.dates, undefined);
  // Все показанные цены дословно есть в каталоге
  const tours = JSON.parse(await readFile(new URL('../../tours.json', import.meta.url), 'utf8')).tours.map(t => t.p.ru || t.p);
  for (const p of all(out).match(/💵 [^$€]*[$€]/g) || []) assert.ok(tours.some(t => t.startsWith(p.slice(3).trim())), p);
});

test('6. Без ИИ (лимит исчерпан): свободный текст на трёх языках доводит до заявки', async () => {
  const c = [['ru', 'Хочу в Египет', 'в марте на неделю', 'двое взрослых', 'около 2000'], ['uz', 'Misrga bormoqchiman', 'mart oyida 7 kecha', '2 kishi', '2000 atrofida'], ['en', 'We want a trip to Egypt', 'in March for 7 nights', 'two adults', 'around 2000']];
  for (const [lang, ...m] of c) {
    const id = ++user; await text(id, '/start');
    let o; for (const x of m) o = await text(id, x);
    assert.ok(o.out.length); await tap(id, 'skip:phone'); const r = await tap(id, 'send');
    const [l] = await sql('SELECT * FROM leads WHERE tg_id=?', String(id));
    assert.equal(l.lang, lang); assert.match(l.dest, /Египет|Misr|Egypt/); assert.equal(l.dates, m[1]); assert.equal(l.people, m[2]); assert.equal(l.budget, m[3]); assert.match(all(r.out), new RegExp(l.no));
  }
  // После ошибки лимита модель до сброса не вызывается: всего один вызов на всех клиентов
  assert.ok((await (await srv.fetch('/__ai')).json()).length <= 1);
  await sql(`DELETE FROM meta WHERE k='ai_off_until'`);
});

test('6а. Месяц из текста: предложения на другой месяц не показываются', async () => {
  const id = ++user; await text(id, '/start'); const { out } = await text(id, 'Хочу в Египет в июле');
  assert.doesNotMatch(all(out), /💵/); const d = JSON.parse((await sql('SELECT state FROM sessions WHERE tg_id=?', String(id)))[0].state).draft;
  assert.equal(d.dates, 'Хочу в Египет в июле');
});

test('6б. Вопрос о визе или местах не отправляет незаконченную заявку, даже если модель просит менеджера', async () => {
  await sql(`DELETE FROM meta WHERE k='ai_off_until'`);
  const id = ++user; await text(id, '/start');
  await set({ ai: { reply: 'Менеджер уточнит правила. Куда хотите поехать?', fields: { dest: 'Дубай' }, country: 'uae', manager: true } });
  const { out } = await text(id, 'В Дубай виза нужна? И есть ли места?');
  assert.equal((await sql('SELECT COUNT(*) n FROM leads WHERE tg_id=?', String(id)))[0].n, 0);
  assert.match(all(out), /Менеджер уточнит правила/); assert.match(all(out), /Когда планируете/);
  assert.doesNotMatch(all(out), /Куда хотите поехать/); // модель не переспрашивает уже названное
  assert.ok(buttons(out).some(b => b.callback_data === 'mgr'));
  await text(id, 'Вы меня обманули, верните деньги');
  assert.equal((await sql('SELECT wants_manager w FROM leads WHERE tg_id=?', String(id)))[0].w, 1);
});

test('7. Просьба о менеджере сразу создаёт обращение', async () => {
  const id = ++user; await text(id, '/start');
  const { out } = await text(id, 'Позовите менеджера, пожалуйста');
  assert.match(all(out), /@iklimatravelvip/);
  assert.equal((await sql('SELECT wants_manager w FROM leads WHERE tg_id=?', String(id)))[0].w, 1);
});

test('8. Telegram недоступен 2 часа: заявки целы, уведомления доходят после восстановления', async () => {
  const s0 = shift; await set({ tg: 'down' });
  for (let i = 300; i < 305; i++) assert.ok((await (await post('/api/lead', form(i))).json()).ok);
  for (let m = 10; m <= 120; m += 10) { await clock(s0 + m * 60e3); await cron(); }
  await set({ tg: 'ok' }); await sent();
  let got = []; for (let m = 121; m <= 135; m++) { await clock(s0 + m * 60e3); await cron(); got.push(...await sent()); }
  assert.equal(got.filter(x => /Новая заявка/.test(x.body.text)).length, 5);
  assert.equal((await sql(`SELECT COUNT(*) n FROM outbox WHERE kind='new'`))[0].n, 0);
  await tashkent(12);
});

test('9. D1 недоступна 26 часов: форма и бот не теряют и не дублируют данные', async () => {
  const id = ++user; await text(id, '/start'); await tap(id, 'dest:egypt'); await tap(id, 'skip:dates'); await tap(id, 'people:p2'); await tap(id, 'skip:budget'); await tap(id, 'skip:phone');
  await set({ db: false });
  for (let i = 400; i < 410; i++) { const r = await (await post('/api/lead', form(i))).json(); assert.deepEqual(r, { ok: true, queued: true }); await post('/api/lead', form(i)); }
  const { r, out, b } = await tap(id, 'send'); assert.equal(r.status, 200); await hook(b);
  const s0 = shift; await clock(s0 + 26 * H); await srv.fetch('/__kick');
  await set({ db: true }); await srv.fetch('/__kick');
  assert.equal((await sql(`SELECT COUNT(*) n FROM leads WHERE phone LIKE '+99890000140%'`))[0].n, 10);
  assert.equal((await sql('SELECT COUNT(*) n FROM leads WHERE tg_id=?', String(id)))[0].n, 1);
  await tashkent(12);
});

test('10. Полный отказ: клиент не видит «принято», Telegram пришлёт событие повторно', async () => {
  await set({ db: false, buf: false });
  const r = await post('/api/lead', form(500)); assert.equal(r.status, 503); assert.equal((await r.json()).ok, false);
  const t = await text(++user, 'Хочу в Дубай'); assert.equal(t.r.status, 500); assert.equal(t.out.length, 0);
  await set({ db: true, buf: true }); assert.equal((await hook(t.b)).status, 200); assert.ok((await sent()).length);
});

test('11. Статусы и напоминания: сроки, отсрочка, тишина ночью, остановка после отказа', async () => {
  await sql('UPDATE leads SET remind_at=NULL'); await tashkent(12);
  const { no } = await (await post('/api/lead', form(600))).json(); await sent();
  const s0 = shift, rem = async ms => { await clock(ms); await cron(); return (await sent()).filter(x => /⏰/.test(x.body.text) && x.body.text.includes('№' + no) && x.method === 'sendMessage' && !/Новая заявка/.test(x.body.text)); };
  assert.equal((await rem(s0 + 14 * 60e3)).length, 0); assert.equal((await rem(s0 + 16 * 60e3)).length, 1);
  await tap(OWNER, `o:st:${no}:work`); assert.equal((await sql('SELECT status s FROM leads WHERE no=?', no))[0].s, 'work');
  await tap(OWNER, `o:rm:${no}:1h`); assert.equal((await rem(s0 + 75 * 60e3)).length, 0); assert.equal((await rem(s0 + 78 * 60e3)).length, 1);
  await tashkent(20, 30); await tap(OWNER, `o:rm:${no}:1h`); await tashkent(21, 31); await cron(); assert.equal((await sent()).filter(x => /⏰ По/.test(x.body.text)).length, 0);
  await tashkent(9, 1, 2); await cron(); const m = await sent();
  assert.equal(m.filter(x => /⏰ По заявке/.test(x.body.text)).length, 1); assert.equal(m.filter(x => /Сводка/.test(x.body.text)).length, 1);
  await tap(OWNER, `o:st:${no}:refused`); await tashkent(12, 0, 9); await cron();
  assert.equal((await sent()).filter(x => x.body.text.includes('№' + no) && /⏰ (По|Узн|Зая)/.test(x.body.text)).length, 0);
  await sql(`UPDATE leads SET remind_at=NULL`); await tashkent(12);
});

test('12. КП: без цены не создаётся, личных данных и оператора нет', async () => {
  const { no } = await (await post('/api/lead', form(700, { name: 'Каримов', wish: 'Каримов просит вид на море' }))).json(); await sent();
  await tap(OWNER, `o:kp:${no}`);
  assert.match(all((await text(OWNER, 'Rixos Radamis 5*, двое взрослых')).out), /Не вижу цены/);
  assert.match(all((await text(OWNER, 'Rixos 5*, 3504 USD, Fun&Sun')).out), /туроператор/);
  assert.equal((await sql('SELECT COUNT(*) n FROM kp'))[0].n, 0);
  const { out } = await text(OWNER, 'Rixos Radamis 5*, 3 504 USD за двоих');
  assert.match(all(out), /"amount": 3504/); assert.doesNotMatch(all(out), /Каримов|0001700/); assert.match(all(out), /Ввёл Рахим/);
  assert.throws(() => kpTask({ no: 1, lang: 'ru' }, { hotel: 'x' }), /kp_without_price/);
  // Цена из каталога: только после подтверждения, вместе с датой каталога
  const id = ++user; await text(id, '/start'); const o = await tap(id, 'dest:egypt'); const cat = JSON.parse((await sql(`SELECT v FROM meta WHERE k='catalog'`))[0].v), t = buttons(o.out).find(b => b.callback_data?.startsWith('tour:') && exactPrice(cat.tours.find(x => 'tour:' + x.id === b.callback_data)));
  await tap(id, t.callback_data); await tap(id, 'people:p2'); await tap(id, 'skip:budget'); await tap(id, 'skip:phone'); await tap(id, 'send');
  const n2 = (await sql('SELECT no FROM leads WHERE tg_id=?', String(id)))[0].no; await sent();
  assert.match(all((await tap(OWNER, `o:kp:${n2}`)).out), /Подтверждаете/); assert.equal((await sql('SELECT COUNT(*) n FROM kp'))[0].n, 1);
  // Подтвердить можно только увиденную цену: с чужой или старой меткой бот показывает цену заново.
  const old = all((await tap(OWNER, `o:kc:${n2}:1d`)).out); assert.match(old, /Цена в каталоге изменилась/); assert.doesNotMatch(old, /catalog_date/);
  const tag = JSON.stringify((await tap(OWNER, `o:kp:${n2}`)).out).match(/o:kc:\d+:\d+[de]/)[0];
  assert.match(all((await tap(OWNER, tag)).out), /"catalog_date": "\d\d\.\d\d\.\d{4}"/);
  assert.equal(exactPrice({ p: ['от 999 $'] }), ''); assert.equal(exactPrice({ p: ['615 $ + 250 $ на месте'] }), ''); assert.equal(exactPrice({ p: ['1 067 $'] }), '1 067 $');
  assert.deepEqual(parsePrice('$1,250'), { amount: 1250, currency: 'USD' }); assert.deepEqual(parsePrice('12 500 000 сум'), { amount: 12500000, currency: 'UZS' }); assert.equal(parsePrice('5* 2 взр'), null);
});

test('13. Доступ: чужой аккаунт, неверная подпись и чужой webhook не видят заявок', async () => {
  const id = ++user;
  for (const t of ['/owner', '1001', '/menu']) assert.doesNotMatch(all((await text(id, t, { username: 'iklimatravelvip' })).out), /№/);
  assert.doesNotMatch(all((await tap(id, 'o:ls:new')).out), /№/);
  assert.equal((await post('/tg', { update_id: 1 }, {})).status, 403);
  const init = (uid, token = TOKEN, age = 0) => { const p = { auth_date: String(Math.floor((Date.now() + shift) / 1000) - age), user: JSON.stringify({ id: uid }) }; const k = createHmac('sha256', 'WebAppData').update(token).digest(); return new URLSearchParams({ ...p, hash: createHmac('sha256', k).update(Object.entries(p).map(([a, b]) => `${a}=${b}`).sort().join('\n')).digest('hex') }).toString(); };
  const list = h => post('/api/owner/list', {}, { 'X-Init-Data': h });
  assert.equal((await list('')).status, 403); assert.equal((await list(init(id))).status, 403); assert.equal((await list(init(OWNER, 'wrong'))).status, 403); assert.equal((await list(init(OWNER, TOKEN, 90000))).status, 403);
  const ok = await (await list(init(OWNER))).json(); assert.ok(ok.leads.length);
  const link = (await (await post('/api/owner/csv-link', {}, { 'X-Init-Data': init(OWNER) })).json()).url, u = new URL(link);
  const csv = await (await srv.fetch(u.pathname + u.search)).text(), n = (await sql('SELECT COUNT(*) n FROM leads'))[0].n;
  assert.equal(csv.split('\r\n').length - 1, n);
  assert.equal((await srv.fetch(u.pathname + '?e=' + u.searchParams.get('e') + '&s=bad')).status, 403);
});

test('14. Действующий бот и чужой webhook защищены от случайного подключения', async () => {
  const [{ v }] = await sql(`SELECT v FROM meta WHERE k='webhook'`);
  for (const [me, hookUrl, want] of [['iklimatzbot', '', 'forbidden'], ['SomeBot', 'https://other.example/hook', 'webhook_taken']]) {
    await sql(`DELETE FROM meta WHERE k='webhook'`); await set({ me, hook: hookUrl }); await sent(); await cron();
    assert.ok(!(await sent()).some(x => x.method === 'setWebhook')); assert.equal((await sql(`SELECT v FROM meta WHERE k='bot'`))[0].v, want);
  }
  await set({ me: 'IklimaTestBot', hook: '' }); await cron(); assert.equal((await sql(`SELECT v FROM meta WHERE k='webhook'`))[0].v, v);
});

test('15. Пересланные сообщения одного клиента складываются в одну заявку; фото не сохраняются', async () => {
  const fo = { forward_origin: { type: 'user', sender_user: { id: 77, first_name: 'Гость', username: 'guest_test' } } };
  await text(OWNER, 'Здравствуйте, хотим на Мальдивы', {}, fo); await text(OWNER, 'мой номер 90 555 44 33', {}, fo);
  const l = await sql(`SELECT * FROM leads WHERE tg_id='77'`); assert.equal(l.length, 1); assert.equal(l[0].phone, '+998905554433'); assert.match(l[0].wish, /номер/);
  const id = ++user; await text(id, '/start');
  const r = await hook({ update_id: ++upd, message: { message_id: 1, photo: [{ file_id: 'x' }], from: from(id), chat: { id, type: 'private' } } });
  assert.equal(r.status, 200); assert.match(all(await sent()), /только текст/);
});

test('16. После отправки сообщения клиента добавляются к заявке, владелец получает одно уведомление', async () => {
  const id = ++user; await viaButtons(id); await sent();
  await text(id, 'ещё нужна детская кроватка'); await text(id, 'и вид на море'); const s0 = shift; await clock(s0 + 2 * 60e3); await cron();
  assert.equal((await sent()).filter(x => /дополнил/.test(x.body.text)).length, 1);
  assert.equal((await sql(`SELECT COUNT(*) n FROM events e JOIN leads l ON l.id=e.lead_id WHERE l.tg_id=? AND e.kind='client_msg'`, String(id)))[0].n, 2);
});

test('17. Служебные функции: обезличивание, телефоны, даты, разбор ответа модели', () => {
  assert.equal(findPhone('с 10.01.2027 по 17.01.2027'), ''); assert.equal(findPhone('тел 90 123-45-67'), '+998901234567'); assert.equal(findPhone('бюджет 1500'), '');
  assert.doesNotMatch(redact('my name is John Smith, john@x.com @johnny'), /John|x\.com|johnny/);
  assert.match(redact('даты 10.01.2027 - 17.01.2027'), /10\.01\.2027/);
  for (const [x, bad] of [['Это Мадина, нам в Египет', 'Мадина'], ['Я Акмаль, хочу на море', 'Акмаль'], ['Жена Зульфия и сын Али', 'Зульфия|Али'], ['Имя: Сардор', 'Сардор'], ['паспорт АА1234567, 12.03.1985', '1234567|1985'], ['nodira bilan boramiz', 'nodira']]) assert.doesNotMatch(redact(x), new RegExp(bad), x);
  for (const x of ['Это Дубай или Турция', 'я хочу в Стамбул 12.03.2027', 'Rixos Radamis, Шарм, 2 взрослых']) assert.equal(redact(x), x);
  assert.equal(redact('Anna Hotel 5*', [], false), 'Anna Hotel 5*');
  assert.equal(redact('+998 90 12-10-27 11'), '[телефон]');
  for (const x of ['хочу в Дубай на 2 человека', 'нужен тур на 4 человек', '2 odam bilan bormoqchiman', '3 odam uchun kerak', 'a trip for one person']) assert.equal(MANAGER.test(x), false, x);
  for (const x of ['Позовите менеджера', 'нужен живой человек', 'хочу поговорить с человеком', 'menejer kerak', 'operator bilan gaplashmoqchiman', 'can I talk to a human']) assert.equal(MANAGER.test(x), true, x);
  assert.deepEqual([findMonths('Misrga fevralda'), findMonths('в мае или июне'), findMonths('маленький отель'), findMonths('maybe later')], [[2], [5, 6], [], []]);
  assert.equal(new Date(daytime(Date.parse('2027-01-10T18:00:00Z'))).toISOString(), '2027-01-11T04:00:00.000Z');
  assert.equal(parseReply({ choices: [{ message: { content: 'не json' } }] }), null); assert.equal(parseReply({ response: '```json\n{"reply":"ок"}\n```' }).reply, 'ок');
});
