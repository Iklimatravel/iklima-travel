import { now, localDay, HOUR } from './util.js';
import { getMeta, setMetaQ } from './store.js';

/** Страны каталога: название на трёх языках и корни слов, по которым направление узнаётся в тексте без ИИ. */
export const COUNTRIES = {
  uae: ['ОАЭ, Дубай', 'BAA, Dubay', 'UAE, Dubai', 'оаэ|эмират|дуба[йяе]|абу.?даби|шардж|рас.?(?:аль|эль).?хайм|\\bbaa\\b|amirlik|dubay|dubai|\\buae\\b|emirates|sharja'],
  egypt: ['Египет', 'Misr', 'Egypt', 'егип|шарм|хургад|misr|sharm|hurgad|egypt'],
  turkey: ['Турция', 'Turkiya', 'Turkey', 'турци|анталь|алань|стамбул|кемер|белек|бодрум|turkiya|antal[iy]|istanbul|turkey|alany|bodrum'],
  maldives: ['Мальдивы', 'Maldiv', 'Maldives', 'мальдив|maldiv'],
  thai: ['Таиланд', 'Tailand', 'Thailand', 'та[ий]ланд|тайланд|пхукет|паттай|tailand|thailand|phuket|pxuket|puket|patta[iy]'],
  vietnam: ['Вьетнам', 'Vyetnam', 'Vietnam', 'вьетнам|фукуок|нячанг|vyetnam|vietnam|phu ?quoc|fukuok|nha ?trang'],
  qatar: ['Катар', 'Qatar', 'Qatar', 'катар|доха|дох[уе]|qatar|\\bdoha'],
  bali: ['Бали', 'Bali', 'Bali', '(?:^|[^\\p{L}])бали(?![\\p{L}])|индонез|\\bbali|indonez|indones'],
  azer: ['Азербайджан', 'Ozarbayjon', 'Azerbaijan', 'азербайдж|баку|ozarbayjon|azerba|\\bbaku|\\bboku'],
  georgia: ['Грузия', 'Gruziya', 'Georgia', 'грузи|тбилис|батуми|gruziya|tbilis|batumi|georgia'],
  mauritius: ['Маврикий', 'Mavrikiy', 'Mauritius', 'маврики|mavriki|mauriti'],
  china: ['Китай', 'Xitoy', 'China', 'кита[йея]|хайнан|сань[яю]|xitoy|xaynan|china|hainan|sanya'],
  malaysia: ['Малайзия', 'Malayziya', 'Malaysia', 'малайзи|куала|malayziya|malaysia|kuala'],
  srilanka: ['Шри-Ланка', 'Shri-Lanka', 'Sri Lanka', 'шри.?ланк|shri.?lanka|sri.?lanka']
};
const LI = { ru: 0, uz: 1, en: 2 };
const RX = Object.fromEntries(Object.entries(COUNTRIES).map(([k, v]) => [k, new RegExp(v[3], 'iu')]));
export const countryName = (c, lang) => COUNTRIES[c]?.[LI[lang] ?? 0] || '';
export const findCountry = text => Object.keys(COUNTRIES).find(c => RX[c].test(String(text ?? ''))) || '';

// Цена в каталоге бывает строкой («876 $») или текстом на трёх языках («от 999 $», «615 $ + 250 $ на месте»).
const price = p => p && typeof p === 'object' ? [p.ru, p.uz, p.en] : [p, p, p];
const tourId = t => {
  let h = 5381; for (const ch of [t.h, t.dep, t.r?.ru, price(t.p)[0]].join('|')) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
  return 't' + h.toString(36);
};
/** Краткая форма каталога. Цена переносится строкой из файла как есть и нигде не пересчитывается. */
export function compact(raw) {
  if (!Array.isArray(raw?.tours) || !/^\d\d\.\d\d\.\d{4}$/.test(raw.updated || '')) throw new Error('bad_catalog');
  return {
    updated: raw.updated,
    tours: raw.tours.filter(t => t.c && t.h && /\d/.test(price(t.p)[0]) && t.dep).map(t => ({
      id: tourId(t), c: t.c, h: t.h, p: price(t.p), pp: t.pp, dep: t.dep,
      r: [t.r?.ru, t.r?.uz, t.r?.en], d: [t.d?.ru, t.d?.uz, t.d?.en], m: [t.m?.ru, t.m?.uz, t.m?.en]
    }))
  };
}
let cache = null, cacheAt = 0;
export async function refreshCatalog(env) {
  const r = await fetch(env.TOURS_URL, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('catalog_http');
  const c = compact(await r.json());
  await setMetaQ(env, 'catalog', JSON.stringify(c)).run();
  cache = c; cacheAt = now();
}
export async function catalog(env) {
  if (cache && now() - cacheAt < HOUR) return cache;
  const v = await getMeta(env, 'catalog');
  cache = v ? JSON.parse(v) : { updated: '', tours: [] }; cacheAt = v ? now() : 0;
  return cache;
}
const MONTHS = ['январ|yanvar|january', 'феврал|fevral|february', 'март|\\bmart|\\bmarch', 'апрел|aprel|april', '(?:^|[^\\p{L}])ма[йяе](?![\\p{L}])|\\bmay(?:da|ning)?\\b', 'июн|iyun|june', 'июл|iyul|july', 'август|avgust|august', 'сентябр|sentabr|september', 'октябр|oktabr|october', 'ноябр|noyabr|november', 'декабр|dekabr|december'].map(x => new RegExp(x, 'iu'));
/** Месяцы (1–12), которые клиент назвал словом. */
export const findMonths = text => MONTHS.flatMap((r, i) => r.test(String(text ?? '')) ? [i + 1] : []);
export const active = c => { const d = localDay(now()); return c.tours.filter(t => t.dep > d); };
export const toursFor = (c, country, months = [], n = 3) => active(c).filter(t => t.c === country && (!months.length || months.includes(Number(t.dep.slice(5, 7))))).sort((a, b) => a.dep < b.dep ? -1 : 1).slice(0, n);
export const tourById = (c, id) => c.tours.find(t => t.id === id);
export const tourTitle = (t, lang = 'ru') => `${t.r[LI[lang]] || t.r[0]}, ${t.h}`;
const PER = { pp: ['за человека', 'bir kishi uchun', 'per person'], fam: ['за семью 2+2', '2+2 oila uchun', 'per family 2+2'] };
export const tourPrice = (t, lang = 'ru') => `${t.p[LI[lang]] || t.p[0]} ${PER[t.pp]?.[LI[lang]] || ''}`.trim();
export const tourLine = (t, lang) => [t.d[LI[lang]] || t.d[0], t.m[LI[lang]] || t.m[0]].filter(Boolean).join(' · ');
/** Только точная цена одной суммой. «От» и «плюс на месте» в КП сами не попадают: сумму называет Рахим. */
export const exactPrice = t => /^\s*\d[\d\s]*\s?[$€]\s*$/.test(t.p[0]) ? t.p[0] : '';
