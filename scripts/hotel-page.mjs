// IKLIMA TRAVEL — статическая страница отеля (/hotels/<slug>/, /uz/hotels/<slug>/, /en/hotels/<slug>/).
// Данные — hotels.json. Туры в этот отель подставляются в браузере из /tours.json (всегда свежие, без истёкших).
const SITE = 'https://iklimatravel.uz';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (v, l) => v == null ? '' : typeof v === 'string' ? v : (v[l] || v.ru || '');
const C = { uae: { ru: 'ОАЭ', uz: 'BAA', en: 'UAE' }, egypt: { ru: 'Египет', uz: 'Misr', en: 'Egypt' }, maldives: { ru: 'Мальдивы', uz: 'Maldiv', en: 'Maldives' }, turkey: { ru: 'Турция', uz: 'Turkiya', en: 'Turkey' }, thai: { ru: 'Таиланд', uz: 'Tailand', en: 'Thailand' }, vietnam: { ru: 'Вьетнам', uz: 'Vyetnam', en: 'Vietnam' }, bali: { ru: 'Бали', uz: 'Bali', en: 'Bali' }, azer: { ru: 'Азербайджан', uz: 'Ozarbayjon', en: 'Azerbaijan' }, cruise: { ru: 'Круизы', uz: 'Kruizlar', en: 'Cruises' }, mauritius: { ru: 'Маврикий', uz: 'Mavrikiy', en: 'Mauritius' } };
const UI = {
  back: { ru: '← Все туры', uz: '← Barcha turlar', en: '← All tours' },
  key: { ru: 'Главное об отеле', uz: 'Mehmonxona haqida asosiysi', en: 'Key facts' },
  notes: { ru: 'Важно знать', uz: 'Bilish muhim', en: 'Good to know' },
  about: { ru: 'Об отеле', uz: 'Mehmonxona haqida', en: 'About the hotel' },
  rooms: { ru: 'Типы номеров', uz: 'Xona turlari', en: 'Room types' },
  m2: { ru: 'м²', uz: 'm²', en: 'm²' }, max: { ru: 'макс.', uz: 'maks.', en: 'max' },
  paid: { ru: 'платно', uz: 'pullik', en: 'paid' },
  tours: { ru: 'Туры в этот отель', uz: 'Ushbu mehmonxonaga turlar', en: 'Tours to this hotel' },
  noTours: { ru: 'Сейчас опубликованных туров в этот отель нет. Оставьте заявку — менеджер подберёт цену на ваши даты у 20+ туроператоров.', uz: 'Hozircha bu mehmonxonaga e’lon qilingan turlar yo‘q. Ariza qoldiring — menejer 20+ turoperatordan sanalaringizga narx topadi.', en: 'No published tours to this hotel right now. Leave a request and a manager will check prices for your dates with 20+ tour operators.' },
  want: { ru: 'Хочу в этот отель', uz: 'Shu mehmonxonani xohlayman', en: 'I want this hotel' },
  call: { ru: 'Позвонить', uz: 'Qo‘ng‘iroq qilish', en: 'Call' },
  rating: { ru: 'Оценка на Booking', uz: 'Booking bahosi', en: 'Booking rating' },
  reviews: { ru: 'отзывов', uz: 'sharh', en: 'reviews' },
  addr: { ru: 'Адрес', uz: 'Manzil', en: 'Address' }, map: { ru: 'Открыть на карте', uz: 'Xaritada ochish', en: 'Open map' },
  site: { ru: 'Официальный сайт отеля', uz: 'Mehmonxonaning rasmiy sayti', en: 'Official hotel website' },
  note: { ru: 'Описание составлено Iklima Travel по данным официального сайта отеля и туроператоров. Отель может менять концепцию и платные услуги — точные условия на ваши даты подтвердит менеджер.', uz: 'Tavsif Iklima Travel tomonidan mehmonxonaning rasmiy sayti va turoperatorlar ma’lumotlari asosida tuzilgan. Mehmonxona konsepsiya va pullik xizmatlarni o‘zgartirishi mumkin — sanalaringiz uchun aniq shartlarni menejer tasdiqlaydi.', en: 'Description by Iklima Travel based on the hotel’s official website and tour operator data. The hotel may change its concept and paid services — a manager will confirm exact terms for your dates.' },
  photos: { ru: 'Фото: официальный сайт отеля', uz: 'Suratlar: mehmonxonaning rasmiy sayti', en: 'Photos: official hotel website' },
  from: { ru: 'с человека', uz: 'kishi boshiga', en: 'per person' },
};
const base = l => (l === 'ru' ? '' : '/' + l);
export const hotelUrl = (slug, l) => `${base(l)}/hotels/${slug}/`;

export function renderHotel(slug, h, l, { mark }) {
  const name = h.name, stars = '★'.repeat(h.stars || 0);
  const title = `${name} ${h.stars ? h.stars + '★' : ''} — ${t(h.city, l)} | IKLIMA TRAVEL`;
  const desc = t(h.desc, l).slice(0, 155);
  const url = SITE + hotelUrl(slug, l);
  const imgs = (h.imgs || []);
  const r = h.rating?.booking;
  const ld = { '@context': 'https://schema.org', '@type': 'Hotel', name, address: h.addr, starRating: h.stars ? { '@type': 'Rating', ratingValue: h.stars } : undefined, image: imgs.map(u => SITE + u), url };
  const gal = imgs.length ? `<div class="gal g${Math.min(imgs.length, 5)}">${imgs.slice(0, 5).map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${esc(name)} — ${i + 1}" ${i ? 'loading="lazy"' : ''}></a>`).join('')}</div>` : '';
  const sec = (h.sections || []).map(s => `<section class="box"><h3>${esc(t(s.t, l))}</h3><ul>${s.items.map(it => `<li>${esc(t(it, l))}${it.paid ? ` <span class="paid" title="${esc(t(UI.paid, l))}">$</span>` : ''}</li>`).join('')}</ul></section>`).join('');
  const rooms = (h.rooms || []).map(x => `<div class="room"><b>${esc(x.n)}</b><span>${x.m2 ? x.m2 + ' ' + t(UI.m2, l) : ''}${x.max ? ' · ' + t(UI.max, l) + ' ' + esc(x.max) : ''}</span><small>${esc(t(x.x, l))}</small></div>`).join('');
  const langs = ['ru', 'uz', 'en'].map(x => `<a href="${hotelUrl(slug, x)}" class="${x === l ? 'on' : ''}" hreflang="${x}">${x.toUpperCase()}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="${l}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
${['ru', 'uz', 'en'].map(x => `<link rel="alternate" hreflang="${x}" href="${SITE + hotelUrl(slug, x)}">`).join('\n')}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
${imgs[0] ? `<meta property="og:image" content="${SITE + imgs[0]}">` : ''}
<meta property="og:type" content="website"><meta name="theme-color" content="#24483e">
<link rel="icon" href="data:image/jpeg;base64,${mark}">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<link rel="stylesheet" href="/fonts/fonts.css">
<style>
:root{--ink:#1f332e;--muted:#5b6b64;--gold:#8f6a2e;--paper:#fbf8f1;--line:#e3dccd;--green:#24483e;--shadow:0 24px 60px -18px #1f332e33;--serif:"Cormorant Garamond",Georgia,"Times New Roman",serif}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.65 "Montserrat",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:inherit}.wrap{max-width:1280px;margin:0 auto;padding:0 20px}
header{position:sticky;top:0;z-index:20;background:#fbf8f1ee;backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;gap:16px;min-height:72px}.brand{display:flex;align-items:center;gap:10px;text-decoration:none}.brand img{width:44px;height:44px;border-radius:50%}
.brand strong{font:600 22px var(--serif);letter-spacing:.14em;display:block;line-height:1.1}.brand small{font-size:10px;letter-spacing:5px;color:var(--gold)}
.nav .sp{flex:1}.langs a{font-size:13px;font-weight:600;padding:6px 8px;text-decoration:none;color:var(--muted)}.langs a.on{color:var(--green);border-bottom:2px solid var(--gold)}
.back{font-size:14px;text-decoration:none;color:var(--green);font-weight:600}
h1{font:500 clamp(40px,5.4vw,68px)/1.02 var(--serif);letter-spacing:-.015em;font-variant-numeric:lining-nums;margin:44px 0 10px;text-wrap:balance}.stars{color:var(--gold);letter-spacing:2px;font:500 18px system-ui;vertical-align:.5em;white-space:nowrap}
.loc{color:var(--muted);margin:0 0 14px}.tags{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 18px}.tags span{background:#fff;border:1px solid var(--line);border-radius:30px;padding:5px 12px;font-size:13px}
.gal{display:grid;gap:6px;border-radius:4px;overflow:hidden;height:560px}.gal a{display:block;min-height:0}.gal img{width:100%;height:100%;object-fit:cover;display:block}
.gal.g1{grid-template-columns:1fr}.gal.g2{grid-template-columns:1fr 1fr}.gal.g3{grid-template-columns:2fr 1fr;grid-template-rows:1fr 1fr}.gal.g3 a:first-child{grid-row:1/3}
.gal.g4,.gal.g5{grid-template-columns:2fr 1fr 1fr;grid-template-rows:1fr 1fr}.gal.g4 a:first-child,.gal.g5 a:first-child{grid-row:1/3}.gal.g4 a:nth-child(4){grid-column:2/4}
.cols{display:grid;grid-template-columns:1fr 340px;gap:56px;margin:48px 0}
.keys{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:0 0 26px}.keys div{background:#fff;border:1px solid var(--line);border-radius:4px;padding:12px 14px;font-size:14px;font-weight:600}.keys i{font-style:normal;margin-right:6px}
h2{font:500 38px/1.1 var(--serif);letter-spacing:-.01em;margin:48px 0 18px}.desc{font-size:16px;line-height:1.7}
.notes{list-style:none;padding:0;margin:0 0 8px;display:grid;grid-template-columns:1fr 1fr;gap:8px}.notes li{background:#eef4ef;border-radius:3px;padding:9px 12px;font-size:14px}.notes li.w{background:#fbf0e0;color:#7a4a10;font-weight:600}.notes i{font-style:normal;margin-right:7px}
.facts{padding-left:18px;color:var(--muted)}.boxes{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.box{background:#fff;border:1px solid var(--line);border-radius:4px;padding:16px 18px}.box h3{margin:0 0 8px;font-size:16px}.box ul{margin:0;padding-left:18px}.box li{margin:3px 0}
.paid{display:inline-block;background:#f3ead9;color:#8a5414;border-radius:3px;font-size:11px;font-weight:700;padding:0 5px;margin-left:4px}
.rooms{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.room{background:#fff;border:1px solid var(--line);border-radius:4px;padding:12px 14px;display:flex;flex-direction:column}.room span{color:var(--gold);font-weight:600;font-size:13px}.room small{color:var(--muted)}
.inroom{color:var(--muted);font-size:14px;margin-top:10px}
aside .card{position:sticky;top:92px;background:#fff;border:1px solid var(--line);border-radius:4px;padding:20px;box-shadow:var(--shadow)}
.rate{display:flex;align-items:center;gap:12px;margin:0 0 16px}.rate b{background:var(--green);color:#fff;border-radius:3px;padding:6px 9px;font-size:18px}.rate span{font-size:13px;color:var(--muted);line-height:1.35}
.btn{display:flex;align-items:center;justify-content:center;gap:8px;border-radius:3px;background:var(--green);color:#fff;text-decoration:none;font-weight:600;min-height:46px;padding:10px 16px;margin:8px 0 0}.btn.light{background:#fff;color:var(--ink);border:1px solid var(--line)}.btn.tg{background:#d9b678;color:#1f332e}
.addr{font-size:13px;color:var(--muted);margin:14px 0 0}.addr a{color:var(--green)}
#tours .t{display:flex;justify-content:space-between;gap:14px;align-items:center;background:#fff;border:1px solid var(--line);border-radius:4px;padding:12px 16px;margin:8px 0}
#tours .t b{font-size:18px;white-space:nowrap}#tours .t small{display:block;color:var(--muted)}#tours .t a{white-space:nowrap}
.note{font-size:12.5px;color:var(--muted);margin:26px 0}footer{border-top:1px solid var(--line);padding:22px 0 90px;font-size:13px;color:var(--muted)}
@media (max-width:600px){.back{display:none}.nav{gap:8px}.langs a{padding:6px 5px}}
@media (max-width:900px){.notes{grid-template-columns:1fr}.cols{grid-template-columns:1fr}.gal{height:300px}.keys{grid-template-columns:1fr 1fr}.boxes,.rooms{grid-template-columns:1fr}
 .gal.g3,.gal.g4,.gal.g5{grid-template-columns:1fr 1fr}.gal a:nth-child(n+4){display:none}
 aside .card{position:static}.mbar{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:8px 10px;background:#fbf8f1f2;border-top:1px solid var(--line);z-index:30}.mbar .btn{flex:1;margin:0}}
@media (min-width:901px){.mbar{display:none}}
</style>
</head>
<body>
<header><div class="wrap nav"><a class="brand" href="${base(l) || '/'}${l === 'ru' ? '' : '/'}"><img src="data:image/jpeg;base64,${mark}" alt="Iklima Travel"><span><strong>IKLIMA</strong><small>TRAVEL</small></span></a><span class="sp"></span><a class="back" href="${base(l)}/#tours">${t(UI.back, l)}</a><span class="langs">${langs}</span></div></header>
<main class="wrap">
<h1>${esc(name)} <span class="stars">${stars}</span></h1>
<p class="loc">${esc(t(C[h.c], l))} · ${esc(t(h.city, l))}</p>
<div class="tags">${(h.tags || []).map(x => `<span>${esc(t(x, l))}</span>`).join('')}</div>
${gal}
<div class="cols"><div>
<h2 style="margin-top:0">${t(UI.key, l)}</h2>
<div class="keys">${(h.key || []).map(k => `<div><i>${esc(k.i || '•')}</i>${esc(t(k, l))}</div>`).join('')}</div>
${(h.notes || []).length ? `<h2>${t(UI.notes, l)}</h2><ul class="notes">${h.notes.map(x => `<li class="${x.w ? 'w' : ''}"><i>${esc(x.i || (x.w ? '⚠️' : '✓'))}</i>${esc(t(x, l))}</li>`).join('')}</ul>` : ''}
<h2>${t(UI.about, l)}</h2><p class="desc">${esc(t(h.desc, l))}</p>
<ul class="facts">${(h.facts || []).map(f => `<li>${esc(t(f, l))}</li>`).join('')}</ul>
<div class="boxes">${sec}</div>
${rooms ? `<h2>${t(UI.rooms, l)}</h2><div class="rooms">${rooms}</div>${h.inroom ? `<p class="inroom">${esc(t(h.inroom, l))}</p>` : ''}` : ''}
<h2 id="tours-h">${t(UI.tours, l)}</h2><div id="tours"><p class="note" style="margin:0">…</p></div>
<p class="note">${t(UI.note, l)} ${imgs.length ? t(UI.photos, l) + '.' : ''}</p>
</div>
<aside><div class="card">
${r ? `<div class="rate"><b>${r.toFixed(1).replace('.', l === 'en' ? '.' : ',')}</b><span>${t(UI.rating, l)} · ${h.rating.year}${h.rating.booking_reviews ? `<br>${h.rating.booking_reviews.toLocaleString('ru-RU')} ${t(UI.reviews, l)}` : ''}</span></div>` : ''}
<a class="btn" href="${base(l)}/?hotel=${encodeURIComponent(name)}#request">${t(UI.want, l)}</a>
<a class="btn tg" href="https://t.me/iklimatravelvip?text=${encodeURIComponent((l === 'ru' ? 'Здравствуйте! Интересует отель ' : l === 'uz' ? 'Assalomu alaykum! Mehmonxona qiziqtiradi: ' : 'Hello! I am interested in the hotel ') + name)}" target="_blank" rel="noopener">Telegram</a>
<a class="btn light" href="tel:+998919777717">${t(UI.call, l)} · +998 91 977 77 17</a>
<p class="addr">${t(UI.addr, l)}: ${esc(h.addr)}<br><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name + ', ' + h.addr)}" target="_blank" rel="noopener">${t(UI.map, l)}</a>${h.site ? ` · <a href="${esc(h.site)}" target="_blank" rel="noopener nofollow">${t(UI.site, l)}</a>` : ''}</p>
</div></aside></div>
</main>
<footer><div class="wrap">IKLIMA TRAVEL · ООО «IKLIMA» · Бухара · <a href="${base(l)}/">iklimatravel.uz</a></div></footer>
<div class="mbar"><a class="btn" href="tel:+998919777717">${t(UI.call, l)}</a><a class="btn tg" href="https://t.me/iklimatravelvip" target="_blank" rel="noopener">Telegram</a></div>
<script>
(function(){var L=${JSON.stringify(l)},M=${JSON.stringify((h.match || []).concat([name]).map(s => s.toLowerCase()))};
var nz=function(s){return String(s||'').toLowerCase().replace(/\\s*\\d?\\s*★/g,'').replace(/\\s+/g,' ').trim()};
var tx=function(v){return typeof v==='string'?v:(v&&(v[L]||v.ru))||''};
var PP={pp:${JSON.stringify(UI.from)}};
var FAM={ru:'за семью 2+2',uz:'oila uchun 2+2',en:'family of 2+2'};
var td=(function(){var t=new Date(Date.now()+5*36e5);return Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate())})();
var ru=function(v){return typeof v==='string'?v:(v&&v.ru)||''};
var hid=function(x){if(x.id)return String(x.id);var s=x.c+'|'+x.h+'|'+(x.dep||'')+'|'+ru(x.p),h=2166136261;for(var ch of s){h^=ch.codePointAt(0);h=Math.imul(h,16777619)}return (h>>>0).toString(36)};
var e=function(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
fetch('/tours.json',{cache:'no-cache'}).then(function(r){return r.json()}).then(function(j){
 var list=(j.tours||[]).filter(function(x){var parts=String(x.h).split(/\\s*\\+\\s*|\\s*\\/\\s*/).map(nz);return parts.some(function(p){return M.indexOf(p)>=0})&&(!x.dep||Date.parse(x.dep+'T00:00:00Z')>td)});
 var box=document.getElementById('tours');
 if(!list.length){box.innerHTML='<p class="note" style="margin:0">'+e(${JSON.stringify(t(UI.noTours, l))})+'</p>';return}
 box.innerHTML=list.map(function(x){return '<div class="t"><div><b>'+e(tx(x.p))+'</b><small>'+e(x.pp==='fam'?tx(FAM):tx(PP.pp))+'</small><div>📅 '+e(tx(x.d))+'</div><div>🍽 '+e(tx(x.m))+'</div></div><a class="btn" href="${base(l)}/?tour='+hid(x)+'#tours">'+e(${JSON.stringify(t(UI.want, l))})+'</a></div>'}).join('');
}).catch(function(){});
})();
</script>
</body>
</html>`;
}

const IDX = {
  title: { ru: 'Отели — каталог Iklima Travel', uz: 'Mehmonxonalar — Iklima Travel katalogi', en: 'Hotels — Iklima Travel catalogue' },
  h1: { ru: 'Каталог отелей', uz: 'Mehmonxonalar katalogi', en: 'Hotel catalogue' },
  p: { ru: 'Фото, номера, пляж, питание и условия для детей — по отелям, куда мы отправляем туристов из Узбекистана. Цены на ваши даты подберёт менеджер.', uz: 'O‘zbekistondan sayyohlarni yuboradigan mehmonxonalar bo‘yicha suratlar, xonalar, plyaj, ovqatlanish va bolalar uchun sharoitlar. Sanalaringizga narxni menejer topadi.', en: 'Photos, rooms, beach, food and kids facilities for the hotels we send travellers from Uzbekistan to. A manager will find prices for your dates.' },
  all: { ru: 'Все', uz: 'Barchasi', en: 'All' },
};
export function renderHotelsIndex(hotels, l, { mark }) {
  const list = Object.entries(hotels).sort((a, b) => !a[1].imgs?.length - !b[1].imgs?.length || (a[1].c || '').localeCompare(b[1].c || '') || a[1].name.localeCompare(b[1].name));
  const cs = [...new Set(list.map(([, h]) => h.c))];
  const url = SITE + base(l) + '/hotels/';
  const cards = list.map(([slug, h]) => `<a class="hc" data-c="${esc(h.c)}" href="${hotelUrl(slug, l)}">${h.imgs?.[0] ? `<img loading="lazy" src="${esc(h.imgs[0])}" alt="${esc(h.name)}">` : '<span class="noimg"></span>'}<span class="b"><small>${esc(t(C[h.c], l))} · ${esc(t(h.city, l))}</small><b>${esc(h.name)} ${h.stars ? '<i>' + '★'.repeat(h.stars) + '</i>' : ''}</b>${h.rating?.booking ? `<em>Booking ${h.rating.booking.toFixed(1)} · ${h.rating.year}</em>` : ''}</span></a>`).join('');
  return `<!DOCTYPE html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t(IDX.title, l))}</title><meta name="description" content="${esc(t(IDX.p, l))}"><link rel="canonical" href="${url}">
${['ru', 'uz', 'en'].map(x => `<link rel="alternate" hreflang="${x}" href="${SITE + base(x)}/hotels/">`).join('')}
<link rel="icon" href="data:image/jpeg;base64,${mark}"><meta name="theme-color" content="#24483e">
<link rel="stylesheet" href="/fonts/fonts.css">
<style>:root{--ink:#1f332e;--muted:#5b6b64;--gold:#8f6a2e;--paper:#fbf8f1;--line:#e3dccd;--green:#24483e;--serif:"Cormorant Garamond",Georgia,serif}*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.65 "Montserrat",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1280px;margin:0 auto;padding:0 20px}header{border-bottom:1px solid var(--line);background:#fbf8f1}.nav{display:flex;align-items:center;gap:14px;min-height:70px}.brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:inherit}.brand img{width:44px;height:44px;border-radius:50%}.brand strong{font:600 22px var(--serif);letter-spacing:.14em;display:block;line-height:1.1}.brand small{font-size:10px;letter-spacing:5px;color:var(--gold)}.sp{flex:1}.langs a{font-size:13px;font-weight:600;padding:6px;text-decoration:none;color:var(--muted)}.langs a.on{color:var(--green)}
h1{font:500 clamp(42px,5.4vw,68px)/1.02 var(--serif);letter-spacing:-.015em;margin:56px 0 14px}.lead{color:var(--muted);max-width:760px}.chips{display:flex;gap:8px;flex-wrap:wrap;margin:18px 0}.chip{font:500 13.5px "Montserrat",system-ui;color:inherit;border:1px solid var(--line);background:#fff;border-radius:3px;min-height:44px;padding:7px 16px;cursor:pointer;font-size:13px}.chip.on{background:var(--green);color:#fff;border-color:var(--green)}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:48px 30px;margin:34px 0 90px}.hc{display:flex;flex-direction:column;text-decoration:none;color:inherit}.hc img,.noimg{aspect-ratio:4/3;border-radius:4px;width:100%;object-fit:cover;background:#cfdcd4;display:block}.hc .b{padding:16px 0 0;display:flex;flex-direction:column;gap:3px}.hc small{color:var(--gold);font-size:11px;font-size:13.5px;font-weight:500;order:1}.hc b{font:600 26px/1.12 var(--serif);font-variant-numeric:lining-nums}.hc b:hover{text-decoration:underline;text-decoration-thickness:1px}.hc i{font:500 12px system-ui;color:var(--gold);white-space:nowrap}.hc em{order:2;font-style:normal;font-size:12px;color:var(--green);font-weight:600}
@media(max-width:900px){.grid{grid-template-columns:1fr 1fr}}@media(max-width:560px){.grid{grid-template-columns:1fr}}</style></head><body>
<header><div class="wrap nav"><a class="brand" href="${base(l)}/"><img src="data:image/jpeg;base64,${mark}" alt="Iklima Travel"><span><strong>IKLIMA</strong><small>TRAVEL</small></span></a><span class="sp"></span><span class="langs">${['ru', 'uz', 'en'].map(x => `<a href="${base(x)}/hotels/" class="${x === l ? 'on' : ''}">${x.toUpperCase()}</a>`).join('')}</span></div></header>
<main class="wrap"><h1>${t(IDX.h1, l)}</h1><p class="lead">${t(IDX.p, l)}</p>
<div class="chips"><button class="chip on" data-f="all">${t(IDX.all, l)} ${list.length}</button>${cs.map(c => `<button class="chip" data-f="${esc(c)}">${esc(t(C[c], l))} ${list.filter(([, h]) => h.c === c).length}</button>`).join('')}</div>
<div class="grid">${cards}</div></main>
<script>document.querySelector('.chips').onclick=function(e){var b=e.target.closest('[data-f]');if(!b)return;document.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('on',x===b)});document.querySelectorAll('.hc').forEach(function(a){a.style.display=b.dataset.f==='all'||a.dataset.c===b.dataset.f?'':'none'})}</script>
</body></html>`;
}
