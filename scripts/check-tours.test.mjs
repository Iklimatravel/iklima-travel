// node --test scripts/check-tours.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCatalog, parseDeparture } from './check-tours.mjs';

const today = new Date(Date.UTC(2026, 10, 28)); // 28.11.2026
const tour = (o = {}) => ({ c: 'egypt', ph: 'egypt', fb: 'egypt', hot: 1, r: { ru: 'Шарм-эль-Шейх', uz: 'Sharm al-Shayx', en: 'Sharm El Sheikh' }, h: 'Test Hotel 5★',
  d: { ru: '6 декабря из Ташкента · 7 ночей', uz: '6-dekabr Toshkentdan · 7 kecha', en: '6 Dec from Tashkent · 7 nights' }, m: 'Ultra All Inclusive', p: '3 668 $', pp: 'fam', ...o });
const cat = tours => ({ updated: '28.11.2026', tours });

test('dates: day, range, explicit year, year rollover', () => {
  assert.equal(parseDeparture('1 декабря из Ташкента', today).date.toISOString().slice(0, 10), '2026-12-01');
  assert.equal(parseDeparture('3–4 декабря · 8 ночей', today).date.toISOString().slice(0, 10), '2026-12-03');
  assert.equal(parseDeparture('22–29 мая 2027 · 7 ночей', today).date.toISOString().slice(0, 10), '2027-05-22');
  assert.equal(parseDeparture('5 января · 7 ночей', today).date.toISOString().slice(0, 10), '2027-01-05');
  assert.equal(parseDeparture('10 марта', today).date.toISOString().slice(0, 10), '2027-03-10');
  assert.ok(parseDeparture('скоро', today).error);
  assert.ok(parseDeparture('31 ноября', today).error);
});
test('valid tour passes', () => { const r = checkCatalog(cat([tour()]), today); assert.deepEqual(r.errors, []); assert.equal(r.expired.length, 0); });
test('expired: departure earlier than today+2', () => {
  assert.equal(checkCatalog(cat([tour({ d: { ru: '29 ноября · 7 ночей', uz: 'x', en: '7 nights' } })]), today).expired.length, 1);
  assert.equal(checkCatalog(cat([tour({ d: { ru: '30 ноября · 7 ночей', uz: 'x', en: '7 nights' } })]), today).expired.length, 0);
});
test('missing fields, currency, pp, translations', () => {
  const r = checkCatalog(cat([tour({ p: '3668', pp: 'x', r: { ru: 'Шарм', uz: '', en: 'Sharm' }, h: undefined })]), today);
  const s = r.errors.join('\n');
  assert.match(s, /валюта/); assert.match(s, /pp должен/); assert.match(s, /r\.uz/); assert.match(s, /нет поля "h"/);
});
test('duplicate direction+hotel+date', () => { assert.match(checkCatalog(cat([tour(), tour({ h: 'test hotel 5 ★' })]), today).errors.join(), /дубль/); });
test('same hotel on another date is not a duplicate', () => { assert.equal(checkCatalog(cat([tour(), tour({ d: { ru: '13 декабря · 7 ночей', uz: 'x', en: '7 nights' } })]), today).errors.length, 0); });
test('--live rejects object price; new template accepts it', () => {
  const t = tour({ p: { ru: 'от 12 500 000 сум', uz: '12 500 000 so‘mdan', en: 'from 12 500 000 UZS' }, pp: 'pp' });
  assert.equal(checkCatalog(cat([t]), today).errors.length, 0);
  assert.match(checkCatalog(cat([structuredClone(t)]), today, { live: true }).errors.join(), /--live/);
});
test('GDS without flight is accepted, contradiction rejected', () => {
  const gds = { ru: '6 декабря · 7 ночей, GDS (без перелёта)', uz: '6-dekabr · 7 kecha, parvozsiz', en: '6 Dec · 7 nights, without flight' };
  assert.equal(checkCatalog(cat([tour({ d: gds })]), today).errors.length, 0);
  assert.match(checkCatalog(cat([tour({ d: { ...gds, ru: '6 декабря · 7 ночей, с перелётом, GDS' } })]), today).errors.join(), /GDS/);
});
test('unknown photo key is an error (no new photos without approval)', () => { assert.match(checkCatalog(cat([tour({ ph: 'paris' })]), today).errors.join(), /фото/); });
test('empty catalog: error for live site (old fallback tours), warning for new template', () => {
  assert.ok(checkCatalog(cat([]), today, { live: true }).errors.length > 0);
  assert.equal(checkCatalog(cat([]), today).errors.length, 0);
});
// Аудит A6: год без указания выводится от даты каталога, не от сегодняшнего дня
test('A6: stale yearless December tour is not revived next January', () => {
  const jan = new Date(Date.UTC(2027, 0, 5));
  const r = checkCatalog(cat([tour({ d: { ru: '1 декабря из Ташкента · 7 ночей', uz: 'x', en: '7 nights from Tashkent' } })]), jan);
  assert.equal(r.expired.length, 1); assert.equal(r.expired[0].date, '2026-12-01');
});
test('catalogue older than 45 days is an error; future updated is an error', () => {
  assert.match(checkCatalog(cat([tour()]), new Date(Date.UTC(2027, 0, 20))).errors.join(), /устарел/);
  assert.match(checkCatalog({ updated: '01.01.2027', tours: [tour()] }, today).errors.join(), /будущем/);
});
test('dep ISO field wins and must match the text', () => {
  assert.equal(checkCatalog(cat([tour({ dep: '2026-12-06' })]), today).errors.length, 0);
  assert.match(checkCatalog(cat([tour({ dep: '2026-12-07' })]), today).errors.join(), /не совпадает/);
  assert.match(checkCatalog(cat([tour({ dep: '06.12.2026' })]), today).errors.join(), /dep/);
  assert.match(checkCatalog(cat([tour()]), today).warns.join(), /dep/);
});
test('price must be a positive amount', () => {
  assert.match(checkCatalog(cat([tour({ p: '0 $' })]), today).errors.join(), /больше нуля/);
  assert.match(checkCatalog(cat([tour({ p: '-500 $' })]), today).errors.join(), /отрицательная/);
  assert.equal(checkCatalog(cat([tour({ p: '3 668 $' })]), today).errors.length, 0);
});
