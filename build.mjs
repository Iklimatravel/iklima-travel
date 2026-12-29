import { mkdir, copyFile, readFile, writeFile, cp, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, 'dist');
const data = JSON.parse(await readFile(path.join(root, 'site-assets.json'), 'utf8'));
const template = await readFile(path.join(root, 'source/template.html'), 'utf8');
const html = template.replaceAll('__MARK__', data.mark).replaceAll('__PH__', JSON.stringify(data.photos))
  .replaceAll('__FB__', JSON.stringify(data.fallbacks)).replaceAll('__HERO__', data.photos.hero).replaceAll('__HEROFB__', data.fallbacks.hero)
  .replaceAll('__HEROSM__', data.photos.herosm).replaceAll('__WHY__', data.photos.why).replaceAll('__CTA__', data.photos.cta);
if (/__[A-Z]+__/.test(html)) throw new Error('Unresolved template placeholder');
await writeFile(path.join(root, 'index.html'), html, 'utf8');
const assets = ['index.html', 'privacy.html', 'robots.txt', 'sitemap.xml', 'tours.json', 'analytics.js'];
JSON.parse(await readFile(path.join(root, 'tours.json'), 'utf8'));
await mkdir(output, { recursive: true });
for (const file of assets) await copyFile(path.join(root, file), path.join(output, file));
await cp(path.join(root, 'fonts'), path.join(output, 'fonts'), { recursive: true });
// Реальные фото отелей (поле imgs в tours.json) — папка img/ целиком.
if (await access(path.join(root, 'img')).then(() => true, () => false)) await cp(path.join(root, 'img'), path.join(output, 'img'), { recursive: true });

// Языковые адреса /uz/ и /en/ для поисковиков. Пишутся ТОЛЬКО в dist/ (в репозитории не появляются,
// поэтому задачи автообновления каталога, которые после сборки делают `git checkout index.html`, не затрагиваются).
const META = {
  uz: { locale: 'uz_UZ', title: 'IKLIMA TRAVEL — O‘zbekistondan turlar · Buxoro',
    desc: "Iklima Travel — Buxorodagi turagentlik. Qaynoq turlar va erta bron: BAA, Misr, Turkiya, Maldiv, Tailand, Vyetnam, Bali. Toshkent va Samarqanddan parvozlar." },
  en: { locale: 'en_US', title: 'IKLIMA TRAVEL — Tours from Uzbekistan · Bukhara',
    desc: 'Iklima Travel — travel agency in Bukhara. Hot deals and early booking: UAE, Egypt, Turkey, Maldives, Thailand, Vietnam, Bali. Flights from Tashkent and Samarkand.' }
};
const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
for (const [lang, m] of Object.entries(META)) {
  const url = `https://iklimatravel.uz/${lang}/`;
  let page = html
    .replace('<html lang="ru">', `<html lang="${lang}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(m.desc)}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(m.title)}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(m.desc)}">`)
    .replace('<link rel="canonical" href="https://iklimatravel.uz/">', `<link rel="canonical" href="${url}">`)
    .replace('<meta property="og:url" content="https://iklimatravel.uz/">', `<meta property="og:url" content="${url}">`)
    .replace('<meta property="og:locale" content="ru_RU">', `<meta property="og:locale" content="${m.locale}">`)
    .replaceAll('href="/hotels/"', `href="/${lang}/hotels/"`);
  if (!page.includes(`<link rel="canonical" href="${url}">`) || !page.includes(`<html lang="${lang}">`)) throw new Error(`lang page ${lang}: head markers not found`);
  await mkdir(path.join(output, lang), { recursive: true });
  await writeFile(path.join(output, lang, 'index.html'), page, 'utf8');
}
// Страницы отелей из hotels.json + индекс для карточек туров (/hotels/index.json).
const { renderHotel, renderHotelsIndex, hotelUrl } = await import('./scripts/hotel-page.mjs');
const hotels = JSON.parse(await readFile(path.join(root, 'hotels.json'), 'utf8')).hotels || {};
const index = {};
for (const [slug, h] of Object.entries(hotels)) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`hotels.json: bad slug ${slug}`);
  for (const l of ['ru', 'uz', 'en']) {
    const dir = path.join(output, ...(l === 'ru' ? [] : [l]), 'hotels', slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), renderHotel(slug, h, l, { mark: data.mark }), 'utf8');
  }
  index[slug] = { name: h.name, match: [...(h.match || []), h.name].map(s => s.toLowerCase()), imgs: (h.imgs || []).slice(0, 3), rating: h.rating || null };
}
await mkdir(path.join(output, 'hotels'), { recursive: true });
await writeFile(path.join(output, 'hotels', 'index.json'), JSON.stringify(index), 'utf8');
for (const l of ['ru', 'uz', 'en']) {
  const dir = path.join(output, ...(l === 'ru' ? [] : [l]), 'hotels');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'index.html'), renderHotelsIndex(hotels, l, { mark: data.mark }), 'utf8');
}
// sitemap в dist/ дополняется страницами отелей (исходный sitemap.xml в репозитории не меняется)
const smAlt = p => ['ru', 'uz', 'en'].map(x => `<xhtml:link rel="alternate" hreflang="${x}" href="https://iklimatravel.uz${x === 'ru' ? '' : '/' + x}${p}"/>`).join('');
const smUrls = ['/hotels/', ...Object.keys(hotels).map(s => `/hotels/${s}/`)].flatMap(p => ['ru', 'uz', 'en'].map(l => `  <url><loc>https://iklimatravel.uz${l === 'ru' ? '' : '/' + l}${p}</loc><changefreq>monthly</changefreq><priority>0.6</priority>${smAlt(p)}</url>`)).join('\n');
const sm = await readFile(path.join(output, 'sitemap.xml'), 'utf8');
await writeFile(path.join(output, 'sitemap.xml'), sm.replace('</urlset>', smUrls + '\n</urlset>'), 'utf8');
console.log(`Built ${assets.length} static files + /uz/ and /en/ pages + ${Object.keys(hotels).length} hotel page(s) in dist/.`);
