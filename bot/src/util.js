export const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const TZ = 5 * HOUR; // Ташкент, UTC+5, без перехода на летнее время

export const now = () => Date.now();
export const local = t => new Date(t + TZ); // читать только getUTC*
export const localDay = t => local(t).toISOString().slice(0, 10);
export const fmtTime = t => { const s = local(t).toISOString(); return `${s.slice(8, 10)}.${s.slice(5, 7)} ${s.slice(11, 16)}`; };
/** Ближайшие 9:00 по Ташкенту строго после t (или через days дней в заданный час). */
export function atHour(t, hour, days = 0) {
  const start = Date.parse(localDay(t) + 'T00:00:00Z') - TZ;
  return start + days * DAY + hour * HOUR;
}
/** Напоминания не приходят с 21:00 до 9:00. */
export function daytime(t) {
  const h = local(t).getUTCHours();
  return h < 9 ? atHour(t, 9) : h >= 21 ? atHour(t, 9, 1) : t;
}
export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
export const norm = s => String(s ?? '').toLowerCase().replace(/[\s.,;:!?\-–—]+/g, '');
export const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

export function phoneKey(s) {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length === 9 ? '998' + d : d; // местный номер без кода страны
}
export const phoneOk = s => { const n = phoneKey(s).length; return n >= 10 && n <= 15; };
const DATE = /(?<!\d)(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:20\d\d|\d\d)(?!\d)|(?<!\d)20\d\d-\d\d-\d\d(?!\d)/;
// Номер с + или кодом 998 всегда телефон, даже если внутри есть похожее на дату.
const isDate = m => !/^\s*(?:\+|998)/.test(m) && DATE.test(m);
const PHONE = /(?:\+|\b)\d[\d\s().-]{7,18}\d\b/g;
export function findPhone(text) {
  for (const m of String(text ?? '').match(PHONE) || []) {
    const d = m.replace(/\D/g, '');
    // «10.01.2027 - 17.01.2027» похоже на номер, но это даты
    if (isDate(m)) continue;
    if (m.trim().startsWith('+') || d.length === 9 || d.startsWith('998')) if (phoneOk(m)) return '+' + phoneKey(m);
  }
  return '';
}
// Имя после слов, которыми представляют себя или родных. Имя должно быть с большой буквы: «я хочу» и «это море» не трогаем.
const INTRO = /((?<!\p{L})(?:[Яя]|[Ээ]то|[Ии]мя|ИМЯ|ФИО|[Фф]амилия|[Жж]ен[аыу]|[Мм]уж[ауем]*|[Сс]ын[ауом]*|[Дд]оч(?:ь|ка|ери)|[Мм]ам[аыу]|[Пп]ап[аыу]|[Бб]рат[ау]?|[Сс]естр[аыу]|[Мм]ен|[Ii]sm|[Xx]otinim|[Tt]urmush o[‘'ʻ’`]rtog[‘'ʻ’`]im|[Oo][‘'ʻ’`]g[‘'ʻ’`]lim|[Qq]izim|[Ii] am|I'm|[Nn]ame|[Tt]his is|[Ww]ife|[Hh]usband|[Ss]on|[Dd]aughter)\s*[:—-]?\s+)(\p{Lu}[\p{L}'’ʻ‘-]+(?:\s+\p{Lu}[\p{L}'’ʻ‘-]+){0,2})/gu;
const PLACE = /^(?:Дуба|Егип|Турц|Мальдив|Таил|Тайл|Вьетн|Катар|Бали|Груз|Кита|Малайз|Шри|Азерб|Маврик|Бухар|Ташкент|Самарк|Dubai|Dubay|Egypt|Misr|Turk|Maldiv|Thai|Tail|Vyet|Viet|Qatar|Bali|Georgia|Gruz|China|Xitoy|Buxoro|Bukhara|Tashkent|Toshkent)/u;
// Частые имена в Узбекистане: ловит имя и без вводных слов. Полной гарантии список не даёт.
const NAMES = new RegExp(`(?<!\\p{L})(?:${'акмал[ьяюе]|азиз[ауе]?|алишер|анвар|бахтиёр|баходир|бобур|бекзод|гулнор[ауе]?|дилшод|дилноз[ауе]?|дилором|дильфуз[ауе]?|жасур|жамшид|зафар|зарин[ауе]?|зухр[ауе]?|илхом|камол|лола|лазиз|малик[ауе]|мадин[ауе]?|музаффар|нигор[ауе]?|нодир[ауе]?|ойбек|отабек|рустам|рахим|сардор|санжар|севар[ауе]?|тимур|улугбек|умид[ауе]?|фаррух|феруз[ауе]?|хуршид|шахзод[ауе]?|шерзод|элдор|юлдуз|алексе[йяю]|александр[ауы]?|анастаси[яию]|андре[йяю]|анн[ауы]|дмитри[йяю]|екатерин[ауы]|елен[ауы]|иван[ау]?|ирин[ауы]|мари[яию]|михаил|наталь[яию]|ольг[ауие]|серге[йяю]|татьян[ауы]|юли[яию]|akmal|aziza?|alisher|anvar|baxtiyor|bahodir|bobur|bekzod|gulnora|dilshod|dilnoza|dilfuza|jasur|jamshid|zafar|zarina|ilhom|laziz|malika|madina|muzaffar|nigora|nodira?|oybek|otabek|rustam|rahim|raxim|sardor|sanjar|sevara|timur|ulug.?bek|umida?|farrux|feruza?|xurshid|shahzoda?|sherzod|eldor|john|james|michael|david|anna|elena|ivan|maria|olga'})(?:dan|ga|ni|ning|bilan)?(?!\\p{L})`, 'giu');
/** Полная дата прошлых лет в разговоре о поездке почти всегда дата рождения. */
const pastDate = m => { const y = m.match(/20\d\d|19\d\d|\d\d$/)?.[0]; return Number(y.length === 2 ? (Number(y) > 40 ? '19' : '20') + y : y) < local(now()).getUTCFullYear(); };
const FULLDATE = /(?<!\d)(?:(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:19\d\d|20\d\d|\d\d)|(?:19|20)\d\d-\d\d-\d\d)(?!\d)/g;
/** Убирает личные данные из текста перед отправкой в модель и в задание на КП. guess=false: не искать имена по списку, чтобы не испортить название отеля. */
export function redact(text, names = [], guess = true) {
  let s = String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/(^|[^\w])@\w{4,}/g, '$1[ник]')
    .replace(/(?<![\p{L}\d])[A-ZА-Я]{2}\s?\d{7}(?!\d)/giu, '[документ]')
    .replace(FULLDATE, m => pastDate(m) ? '[документ]' : m)
    .replace(PHONE, m => isDate(m) ? m : '[телефон]')
    .replace(/\d{9,}/g, '[номер]')
    .replace(/((?:меня зовут|мо[её] имя|это пишет|ismim|mening ismim|my name is|i am called)\s+)[\p{L}'’ʻ‘-]+(?:\s+\p{Lu}[\p{L}'’ʻ‘-]+)*/giu, '$1[имя]');
  if (guess) s = s.replace(INTRO, (m, a, n) => PLACE.test(n) ? m : a + '[имя]')
    .replace(NAMES, '[имя]');
  for (const n of names) if (n && n.length > 2) s = s.replace(new RegExp(`(?<!\\p{L})${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'giu'), '[имя]');
  return s;
}
export async function hmac(secret, value) {
  const e = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', typeof secret === 'string' ? e.encode(secret) : secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, e.encode(value)));
}
export const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
export function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
