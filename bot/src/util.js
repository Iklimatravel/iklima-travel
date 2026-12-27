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
/** Убирает личные данные из текста перед отправкой в модель и в задание на КП. */
export function redact(text, names = []) {
  let s = String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/(^|[^\w])@\w{4,}/g, '$1[ник]')
    .replace(/\b[A-ZА-Я]{2}\s?\d{7}\b/gi, '[документ]')
    .replace(PHONE, m => isDate(m) ? m : '[телефон]')
    .replace(/\d{9,}/g, '[номер]')
    .replace(/((?:меня зовут|мо[её] имя|это пишет|ismim|mening ismim|my name is|i am called)\s+)[\p{L}'’ʻ‘-]+(?:\s+\p{Lu}[\p{L}'’ʻ‘-]+)*/giu, '$1[имя]');
  for (const n of names) if (n && n.length > 2) s = s.replaceAll(n, '[имя]');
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
