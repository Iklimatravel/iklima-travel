#!/usr/bin/env node
// IKLIMA TRAVEL — проверка каталога tours.json перед публикацией на сайт.
// Без зависимостей. Node 18+.
//
//   node scripts/check-tours.mjs [путь/к/tours.json] [--today=ГГГГ-ММ-ДД] [--live] [--fix] [--out=файл]
//
//   --live  формат опубликованной версии сайта (f7d87329): цена "p" только строкой.
//           Новый шаблон GPT/claude-dev понимает и объект {ru,uz,en}.
//   --fix   удалить истёкшие туры и записать результат (в --out, иначе в исходный файл, копия .bak).
//           Запись только если после удаления нет ошибок. Ничего другого не меняет.
//   --touch вместе с --fix: поставить updated = сегодня (только после сверки цен с постами канала).
//   Поле тура dep: "ГГГГ-ММ-ДД" — точная дата вылета (рекомендуется); без него год выводится от updated.
//
// Код выхода: 0 — можно публиковать; 1 — есть ошибки (публиковать нельзя); 2 — файл не читается.
// Предупреждения (warn) публикацию не блокируют, но их надо прочитать.

import { readFile, writeFile, rename, copyFile, stat } from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const file = args.find(a => !a.startsWith('--')) || 'tours.json';

const LANGS = ['ru', 'uz', 'en'];
const COUNTRIES = ['uae', 'egypt', 'maldives', 'turkey', 'thai', 'vietnam', 'bali', 'azer', 'cruise', 'mauritius', 'qatar', 'china', 'malaysia', 'georgia', 'indonesia', 'armenia', 'srilanka', 'jordan'];
const PHOTOS = ['uae', 'rak', 'egypt', 'maldives', 'turkey', 'thai', 'vietnam', 'bali', 'cruise', 'baku', 'mauritius', 'malaysia', 'georgia', 'indonesia', 'armenia', 'srilanka', 'jordan'];
const FALLBACKS = [...COUNTRIES, 'custom'];
const MONTHS = { 'январ': 0, 'феврал': 1, 'март': 2, 'апрел': 3, 'ма': 4, 'июн': 5, 'июл': 6, 'август': 7, 'сентябр': 8, 'октябр': 9, 'ноябр': 10, 'декабр': 11 };
export const IMG_RE = /^\/img\/(tours|hotels)\/[a-z0-9][a-z0-9-]*\.(jpg|webp)$/;
const MIN_DAYS_AHEAD = 2; // вылет раньше «сегодня + 2 дня» — тур истёк
const MAX_CATALOG_AGE_DAYS = 45; // каталог старше — цены и наличие надо заново сверить с источником

/** Сегодня по Ташкенту (UTC+5), как Date в полночь UTC. */
function todayTashkent() {
  if (opt.today) { const d = new Date(opt.today + 'T00:00:00Z'); if (!isNaN(d)) return d; throw new Error('--today: ожидается ГГГГ-ММ-ДД'); }
  const t = new Date(Date.now() + 5 * 3600e3);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
}
const fmt = d => d.toISOString().slice(0, 10);
const ddmmyyyy = d => `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;

/** Первая дата вылета из русской строки "d.ru": "1 декабря …", "3–4 декабря", "22–29 мая 2027", "29 декабря – 5 января".
 *  Год без явного указания выводится от даты каталога (ref = "updated"), а НЕ от сегодняшнего дня:
 *  иначе устаревший «1 декабря» молча превратился бы в тур следующего года. */
export function parseDeparture(text, ref) {
  const s = String(text || '').toLowerCase();
  const re = /(\d{1,2})(?:\s*[–-]\s*\d{1,2})?\s+([а-яё]+)(?:\s+(\d{4}))?/g;
  let m;
  while ((m = re.exec(s))) {
    const word = m[2];
    const key = Object.keys(MONTHS).sort((a, b) => b.length - a.length).find(k => word.startsWith(k));
    if (key === undefined) continue;
    if (key === 'ма' && !/^ма[яй]/.test(word)) continue; // «май/мая», но не «марта» (уже выше по длине)
    const day = Number(m[1]), month = MONTHS[key];
    let year = m[3] ? Number(m[3]) : null;
    if (!year) {
      // год не указан: ближайшая к дате каталога дата не раньше, чем 31 день до неё (иначе — следующий год)
      year = ref.getUTCFullYear();
      if (Date.UTC(year, month, day) < ref.getTime() - 31 * 864e5) year++;
    }
    const d = new Date(Date.UTC(year, month, day));
    if (d.getUTCDate() !== day) return { error: `несуществующая дата "${m[0]}"` };
    return { date: d, yearGuessed: !m[3] };
  }
  return { error: 'не найдена дата вылета (ожидается «1 декабря», «3–4 декабря», «22–29 мая 2027»)' };
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = v => typeof v === 'string' && v.trim() !== '';

const parseUpdated = s => { const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s || ''); if (!m) return null; const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])); return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 ? d : null; };

export function checkCatalog(data, today = todayTashkent(), { live = false } = {}) {
  const errors = [], warns = [], expired = [];
  if (!isObj(data)) return { errors: ['корень файла должен быть объектом'], warns, expired };
  if (!Array.isArray(data.tours)) errors.push('нет массива "tours"');
  const updated = parseUpdated(data.updated);
  if (!updated) errors.push('"updated" должен быть датой в формате ДД.ММ.ГГГГ');
  else {
    if (updated > new Date(today.getTime() + 864e5)) errors.push(`"updated" ${data.updated} — дата в будущем`);
    const age = Math.round((today - updated) / 864e5);
    if (age > MAX_CATALOG_AGE_DAYS) errors.push(`каталог от ${data.updated} устарел (${age} дн.) — сверить туры и цены с каналом и обновить "updated"`);
  }
  const ref = updated || today;
  const tours = Array.isArray(data.tours) ? data.tours : [];
  // Опубликованная версия (--live) при пустом массиве показывает встроенные СТАРЫЕ туры — это ошибка.
  // Новый шаблон показывает честное «туров пока нет» — допустимо, но с предупреждением.
  if (Array.isArray(data.tours) && tours.length === 0) (live ? errors : warns).push(live ? 'каталог пуст — опубликованная версия покажет встроенные старые туры; добавьте свежие туры из канала' : 'каталог пуст — сайт покажет «туров пока нет»');
  const limit = new Date(today.getTime() + MIN_DAYS_AHEAD * 864e5);
  const seen = new Map();

  tours.forEach((t, i) => {
    const id = `#${i + 1} ${t?.h || '(без отеля)'}`;
    const E = msg => errors.push(`${id}: ${msg}`), W = msg => warns.push(`${id}: ${msg}`);
    if (!isObj(t)) return E('тур должен быть объектом');
    // обязательные поля
    for (const k of ['c', 'ph', 'fb', 'hot', 'r', 'h', 'd', 'm', 'p', 'pp']) if (t[k] === undefined || t[k] === null || t[k] === '') E(`нет поля "${k}"`);
    if (t.c && !/^[a-z][a-z-]*$/.test(t.c)) E(`c="${t.c}" — направление: латиницей в нижнем регистре, без пробелов (например china, malaysia)`);
    else if (t.c && !COUNTRIES.includes(t.c)) W(`c="${t.c}" — нового направления нет в списке фильтра сайта (${COUNTRIES.join('|')}); тур покажется только во вкладке «Все»`);
    if (t.ph && !PHOTOS.includes(t.ph)) E(`ph="${t.ph}" — нет такого фото (${PHOTOS.join('|')}); новые фото не добавлять без согласования`);
    if (t.fb && !FALLBACKS.includes(t.fb)) E(`fb="${t.fb}" — неизвестный резервный рисунок`);
    if (t.hot !== undefined && t.hot !== 0 && t.hot !== 1) E('hot должен быть 1 (горящий) или 0 (раннее бронирование)');
    if (t.h !== undefined && !nonEmpty(t.h)) E('h (отель) должен быть непустой строкой');
    // переводы: поля-объекты обязаны иметь ru/uz/en
    for (const k of ['r', 'd', 'm', 'p']) {
      const v = t[k];
      if (isObj(v)) { for (const l of LANGS) if (!nonEmpty(v[l])) E(`${k}.${l} — нет перевода`); }
      else if (v !== undefined && !nonEmpty(v)) E(`${k} должен быть строкой или объектом {ru,uz,en}`);
    }
    for (const k of ['r', 'd']) if (t[k] !== undefined && !isObj(t[k])) E(`${k} должен быть объектом {ru,uz,en}`);
    if (isObj(t.m) === false && nonEmpty(t.m) && /[а-яё]/i.test(t.m)) W('m (питание) строкой на русском — для uz/en нужен объект {ru,uz,en}');
    // цена + валюта + «за кого»
    const priceRu = isObj(t.p) ? t.p.ru : t.p;
    if (live && isObj(t.p)) E('p — объект; опубликованная версия сайта понимает цену только строкой (--live)');
    if (nonEmpty(priceRu)) {
      if (!/\d/.test(priceRu)) E(`p="${priceRu}" — нет суммы`);
      else if (/[-−–]\s*\d/.test(priceRu.replace(/\d\s*[–-]\s*\d/g, ''))) E(`p="${priceRu}" — отрицательная сумма`);
      else if (Number(priceRu.replace(/[^\d]/g, '')) <= 0) E(`p="${priceRu}" — сумма должна быть больше нуля`);
      if (!/(\$|USD|€|EUR|сум|so['‘’ʻ]?m|UZS)/i.test(priceRu)) E(`p="${priceRu}" — не указана валюта ($, €, сум)`);
      const n = Number(priceRu.replace(/[^\d]/g, ''));
      if (/\$|USD|€|EUR/.test(priceRu) && (n < 100 || n > 50000)) W(`p="${priceRu}" — необычная сумма, сверьте с постом`);
      if (/сум|UZS/i.test(priceRu) && (n < 500000 || n > 700000000)) W(`p="${priceRu}" — необычная сумма в сумах, сверьте с постом`);
    }
    if (t.pp !== undefined && !['pp', 'fam'].includes(t.pp)) E('pp должен быть "pp" (с человека) или "fam" (за семью 2+2)');
    // даты
    if (t.dep !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(t.dep)) E('dep должен быть датой вылета ГГГГ-ММ-ДД');
    if (isObj(t.d) && nonEmpty(t.d.ru)) {
      const iso = /^\d{4}-\d{2}-\d{2}$/.test(t.dep || '') ? new Date(t.dep + 'T00:00:00Z') : null;
      // A validated ISO date supplies the missing display year, including leap-day validation.
      // Explicit display years and impossible days must still be rejected on their own merits.
      let dep = parseDeparture(t.d.ru, iso && !isNaN(iso) && fmt(iso) === t.dep ? iso : ref);
      if (iso) {
        if (isNaN(iso) || fmt(iso) !== t.dep) E(`dep="${t.dep}" — несуществующая дата`);
        else {
          if (!dep.error && (dep.date.getUTCDate() !== iso.getUTCDate() || dep.date.getUTCMonth() !== iso.getUTCMonth())) E(`dep=${t.dep} не совпадает с датой в тексте d.ru`);
          else if (!dep.error && !dep.yearGuessed && dep.date.getUTCFullYear() !== iso.getUTCFullYear()) E(`dep=${t.dep}: год не совпадает с годом в тексте d.ru (${dep.date.getUTCFullYear()})`);
          if (!dep.error) dep = { date: iso, yearGuessed: false };
        }
      } else if (!dep.error && dep.yearGuessed) W(`год вылета выведен из даты каталога (${fmt(dep.date)}) — добавьте поле dep: "ГГГГ-ММ-ДД"`);
      if (dep.error) E(`d.ru: ${dep.error}`);
      else {
        if (dep.date < limit) expired.push({ index: i, id, date: fmt(dep.date) });
        if (dep.date > new Date(today.getTime() + 550 * 864e5)) W(`вылет ${fmt(dep.date)} — дальше 18 месяцев, проверьте год`);
        t.__dep = fmt(dep.date);
      }
      if (!/\d+\s*(ноч|ночей|ночи)/i.test(t.d.ru)) E('d.ru — не указано число ночей');
      if (isObj(t.d) && nonEmpty(t.d.en) && !/\d+\s*night/i.test(t.d.en)) W('d.en — не указано число ночей (nights)');
      // перелёт / GDS
      const all = LANGS.map(l => t.d[l] || '').join(' ').toLowerCase();
      const gds = /\bgds\b|без перел[её]та|parvozsiz|without flight|no flight|land only/.test(all);
      const flight = /перел[её]т|из ташкента|из самарканда|из бухары|toshkentdan|parvoz|flight|from tashkent/.test(all);
      if (gds && flight && /с перел[её]том|flight incl/.test(all)) E('d — одновременно «с перелётом» и GDS/без перелёта');
      if (!gds && !flight) W('d — не указано, есть ли перелёт (с перелётом / из Ташкента / GDS = без перелёта)');
      if (gds && !/без перел[её]та|without flight|parvozsiz/.test(all)) W('GDS: в тексте должно быть явно «без перелёта» на всех языках');
    }
    // питание
    const mealRu = isObj(t.m) ? t.m.ru : t.m;
    if (nonEmpty(mealRu) && mealRu.length < 2) E('m — питание не указано');
    // дубли: направление + отель + дата вылета
    if (t.__dep) {
      const key = [t.c, String(t.h || '').toLowerCase().replace(/\s+|★/g, ''), t.__dep].join('|');
      if (seen.has(key)) E(`дубль тура ${seen.get(key)} (направление+отель+дата)`); else seen.set(key, id);
    }
    // реальные фото отеля: imgs = ["/img/tours/<имя>.jpg", …] (1–4 файла, лежат в репозитории)
    if (t.imgs !== undefined) {
      if (!Array.isArray(t.imgs) || !t.imgs.length || t.imgs.length > 4) E('imgs — массив из 1–4 путей к фото');
      else for (const u of t.imgs) if (typeof u !== 'string' || !IMG_RE.test(u)) E(`imgs: "${u}" — ожидается /img/tours/<латиница-цифры-дефис>.jpg|.webp`);
      if (Array.isArray(t.imgs) && new Set(t.imgs).size !== t.imgs.length) E('imgs — одно и то же фото повторяется');
    }
    // посторонние поля
    for (const k of Object.keys(t)) if (!['c', 'ph', 'fb', 'hot', 'r', 'h', 'd', 'm', 'p', 'pp', 'src', 'dep', '__dep', 'imgs', 'from', 'ao', 'kids', 'bk', 'id'].includes(k)) W(`лишнее поле "${k}"`);
    if (t.src !== undefined && !/^https:\/\/t\.me\/iklimatravel\/\d+$/.test(t.src)) W('src — ожидается ссылка на пост https://t.me/iklimatravel/<номер>');
  });
  tours.forEach(t => { if (t && typeof t === 'object') delete t.__dep; });
  return { errors, warns, expired };
}

async function main() {
  let raw, data;
  try { raw = await readFile(file, 'utf8'); data = JSON.parse(raw); }
  catch (e) { console.error(`✖ ${file}: не читается как JSON — ${e.message}`); process.exit(2); }
  const today = todayTashkent();
  const res = checkCatalog(data, today, { live: !!opt.live });
  console.log(`Каталог ${file}: туров ${data.tours?.length ?? 0}, сегодня ${fmt(today)} (Ташкент), истекает всё с вылетом раньше ${fmt(new Date(today.getTime() + MIN_DAYS_AHEAD * 864e5))}`);
  for (const w of res.warns) console.log('  ⚠ ' + w);
  for (const x of res.expired) console.log(`  ⌛ истёк: ${x.id} (вылет ${x.date})`);
  // файлы фото должны существовать, быть небольшими и не повторяться у разных отелей
  const base = path.dirname(path.resolve(file)), owner = new Map(), imgErr = [];
  for (const [i, t] of (data.tours || []).entries()) for (const u of (Array.isArray(t?.imgs) ? t.imgs : [])) {
    if (typeof u !== 'string' || !IMG_RE.test(u)) continue;
    const id = `#${i + 1} ${t.h}`;
    try { const st = await stat(path.join(base, u)); if (st.size > 450 * 1024) imgErr.push(`${id}: ${u} — ${Math.round(st.size / 1024)} КБ, сожмите до ≤ 450 КБ (ширина 1200 px)`); }
    catch { imgErr.push(`${id}: ${u} — файла нет в репозитории`); }
    const hotel = String(t.h || '').toLowerCase().replace(/\s+|★/g, '');
    if (owner.has(u) && owner.get(u) !== hotel) imgErr.push(`${id}: ${u} — это фото уже стоит у другого отеля; у разных отелей фото должны быть разные`); else owner.set(u, hotel);
  }
  res.errors.push(...imgErr);
  for (const e of res.errors) console.log('  ✖ ' + e);

  if (opt.fix) {
    const drop = new Set(res.expired.map(x => x.index));
    const fixed = structuredClone(data);
    fixed.tours = fixed.tours.filter((_, i) => !drop.has(i));
    // updated = дата сверки цен с источником. --fix её не меняет (иначе старые цены «омолодятся»);
    // --touch ставит сегодняшнюю дату — только когда туры заново сверены с постами канала.
    if (opt.touch) fixed.updated = ddmmyyyy(today);
    const again = checkCatalog(structuredClone(fixed), today, { live: !!opt.live });
    for (const e of again.errors) console.log('  ✖ ' + e);
    // сначала проверка, затем запись: при ошибке исходный файл не трогаем
    again.errors.push(...imgErr);
    if (again.errors.length) { console.log('✖ после удаления истёкших остаются ошибки — файл НЕ изменён, НЕ публиковать'); process.exit(1); }
    const out = typeof opt.out === 'string' ? opt.out : file;
    if (out === file) await copyFile(file, file + '.bak');
    await writeFile(out + '.tmp', JSON.stringify(fixed, null, 1) + '\n', 'utf8');
    await rename(out + '.tmp', out);
    console.log(`→ записано ${out}${out === file ? ' (копия: ' + file + '.bak)' : ''}: удалено истёкших ${drop.size}, осталось ${fixed.tours.length}, updated=${fixed.updated}`);
    console.log('✔ можно публиковать'); return;
  }
  if (res.errors.length) { console.log(`✖ ошибок: ${res.errors.length} — НЕ публиковать`); process.exit(1); }
  if (res.expired.length) { console.log(`✖ истёкших: ${res.expired.length} — запустите с --fix и замените свежими турами из канала`); process.exit(1); }
  console.log('✔ можно публиковать');
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('check-tours.mjs')) main();
