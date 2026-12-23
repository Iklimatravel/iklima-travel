#!/usr/bin/env python3
"""IKLIMA TRAVEL — ночное заполнение справочника отелей (hotels.json) бесплатным Gemini.

Запускается GitHub Actions (.github/workflows/hotels-fill.yml). Для отелей из tours.json, у которых ещё нет
страницы, собирает факты (Gemini + Google Search), фото с официального сайта отеля, пишет карточку на RU/UZ/EN
своими словами и проверяет её. Ничего не публикует сам: коммит и push делает workflow.

Переменные окружения: GEMINI_API_KEY (секрет репозитория), HOTELS_PER_RUN (по умолчанию 12), HOTELS_WORKERS (параллельно, по умолчанию 3).
Только бесплатный тариф Gemini: если лимит исчерпан (429) — скрипт останавливается и продолжит в следующую ночь.
"""
import base64, io, json, os, re, sys, threading, time, unicodedata
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse

import requests
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = os.environ.get('GEMINI_API_KEY', '').strip()
PER_RUN = int(os.environ.get('HOTELS_PER_RUN', '28'))
WORKERS = int(os.environ.get('HOTELS_WORKERS', '3'))  # параллельных отелей внутри одного запуска
# лимит времени на запуск: бесплатные минуты GitHub Actions (≈2000/мес) при 6 запусках в день
MAX_MINUTES = float(os.environ.get('HOTELS_MAX_MINUTES', '9'))
STARTED = time.time()
API = 'https://generativelanguage.googleapis.com/v1beta'
UA = {'User-Agent': 'Mozilla/5.0 (IklimaTravel hotel catalog; +https://iklimatravel.uz)'}
COUNTRIES = {'uae', 'egypt', 'maldives', 'turkey', 'thai', 'vietnam', 'bali', 'azer', 'cruise', 'mauritius'}
PAUSE = 5  # секунд между запросами (бесплатный тариф: несколько запросов в минуту)
MAX_PHOTOS = 4
QUEUE_FILE = os.path.join(ROOT, 'hotels_queue.json')
# Курорты для очереди популярных отелей (после отелей из туров). c — код направления сайта.
RESORTS = [
 ('egypt','Шарм-эль-Шейх'),('egypt','Хургада'),('egypt','Макади-Бей'),('egypt','Сома-Бей и Сахл-Хашиш'),('egypt','Эль-Гуна'),('egypt','Марса-Алам'),
 ('turkey','Анталья (Лара и Кунду)'),('turkey','Белек'),('turkey','Сиде'),('turkey','Аланья'),('turkey','Кемер'),('turkey','Бодрум'),('turkey','Стамбул'),
 ('uae','Дубай'),('uae','Абу-Даби'),('uae','Рас-эль-Хайма'),('uae','Фуджейра'),('uae','Шарджа'),
 ('maldives','Мальдивы'),('thai','Пхукет'),('thai','Паттайя'),('thai','Самуи'),('vietnam','Нячанг'),('vietnam','Фукуок'),('bali','Бали'),
 ('azer','Баку'),('azer','Габала'),('mauritius','Маврикий'),
]
REPORT = []
LAST_ERR = []


class QuotaExhausted(Exception):
    pass


def log(*a):
    print(*a, flush=True)


def nz(s):
    s = re.sub(r'\s*\d?\s*★', '', str(s or '').lower())
    return re.sub(r'\s+', ' ', s).strip()


def slugify(s):
    s = unicodedata.normalize('NFKD', nz(s)).encode('ascii', 'ignore').decode()
    return re.sub(r'-+', '-', re.sub(r'[^a-z0-9]+', '-', s)).strip('-')[:60]


# ---------- Gemini ----------
# Бесплатный тариф даёт разные лимиты разным моделям (у части — 0). Берём модели с большим дневным лимитом
# (Flash Lite: 500 запросов/день), при 429 переходим к следующей модели из списка.
PREFER = [r'gemini-3\.5-flash-lite', r'gemini-3\.1-flash-lite', r'gemini-[\d.]+-flash-lite', r'gemini-3\.8-flash', r'gemini-3\.6-flash', r'gemini-3-flash', r'gemini-[\d.]+-flash']
_CANDS = None
_MODEL = None
DEAD = set()


def candidates():
    global _CANDS
    if _CANDS is not None:
        return _CANDS
    r = requests.get(f'{API}/models', params={'pageSize': 300}, headers={'x-goog-api-key': KEY}, timeout=30)
    if r.status_code != 200:
        raise RuntimeError(f'Gemini models: HTTP {r.status_code} {r.text[:300]}')
    names = [m['name'].split('/', 1)[1] for m in r.json().get('models', [])
             if 'generateContent' in m.get('supportedGenerationMethods', [])]
    out = []
    for pat in PREFER:
        found = [n for n in names if re.fullmatch(pat, n) and n not in out]
        found.sort(key=lambda n: [int(x) for x in re.findall(r'\d+', n)], reverse=True)
        out += found
    _CANDS = out or ['gemini-3.5-flash-lite']
    log('модели по порядку:', _CANDS[:6])
    return _CANDS


def model():
    global _MODEL
    for m in candidates():
        if m not in DEAD:
            _MODEL = m
            return m
    raise QuotaExhausted('у всех бесплатных моделей исчерпан лимит')


_THR = threading.Lock()
_NEXT = [0.0]


def throttle_gemini():
    """Общий интервал между запросами к Gemini для всех параллельных потоков (лимит бесплатного тарифа)."""
    with _THR:
        now = time.time()
        slot = max(now, _NEXT[0])
        _NEXT[0] = slot + PAUSE
    if slot > now:
        time.sleep(slot - now)


STATE = threading.RLock()
STOP = threading.Event()


def gemini(parts, *, search=False, json_out=False, temperature=0.3):
    body = {'contents': [{'role': 'user', 'parts': parts}], 'generationConfig': {'temperature': temperature}}
    if search:
        body['tools'] = [{'google_search': {}}]
    if json_out:
        body['generationConfig']['responseMimeType'] = 'application/json'
    tries = 0
    while tries < 8:
        tries += 1
        m = model()
        throttle_gemini()
        r = requests.post(f'{API}/models/{m}:generateContent', headers={'x-goog-api-key': KEY}, json=body, timeout=180)
        if r.status_code == 429:
            msg = r.text[:600]
            LAST_ERR.append(f'429 {m} search={search}: {msg}')
            if 'PerMinute' in msg or 'per minute' in msg.lower():
                time.sleep(65)
                continue
            DEAD.add(m)  # дневной лимит этой модели исчерпан (или 0) — следующая модель
            continue
        if r.status_code == 400 and search and 'google_search' in json.dumps(body) and ('tool' in r.text.lower() or 'search' in r.text.lower()):
            LAST_ERR.append(f'400 {m} search не поддерживается: {r.text[:300]}')
            body.pop('tools', None)
            search = False
            continue
        if r.status_code in (404, 400) and ('not found' in r.text.lower() or 'not supported' in r.text.lower() or 'no longer available' in r.text.lower()):
            LAST_ERR.append(f'{r.status_code} {m}: {r.text[:300]}')
            DEAD.add(m)
            continue
        if r.status_code >= 500:
            time.sleep(30)
            continue
        if r.status_code != 200:
            LAST_ERR.append(f'HTTP {r.status_code} {m} search={search}: {r.text[:600]}')
            raise RuntimeError(f'Gemini HTTP {r.status_code}: {r.text[:200]}')
        cands = r.json().get('candidates') or []
        if not cands:
            return ''
        return ''.join(p.get('text', '') for p in cands[0].get('content', {}).get('parts', []))
    raise RuntimeError('Gemini: нет ответа')


def parse_json(text):
    m = re.search(r'```(?:json)?\s*(\{.*\})\s*```', text, re.S) or re.search(r'(\{.*\})', text, re.S)
    if not m:
        raise ValueError('нет JSON в ответе')
    return json.loads(m.group(1))


# ---------- шаг 1: официальный сайт отеля и факты с него ----------
# Бесплатный Gemini не даёт поиск Google, поэтому: Gemini подсказывает адрес официального сайта,
# программа сама открывает сайт и нужные страницы, а Gemini раскладывает ПРОЧИТАННЫЙ текст по полям.
import html as _html

SITE_PROMPT = """Отель «{name}» ({country}, {resort}). Назови адрес его ОФИЦИАЛЬНОГО сайта (сайт самого отеля или страница отеля на сайте его сети,
например rixos.com/…, hilton.com/…, marriott.com/…). Не Booking, не TripAdvisor, не туроператоры. Если не уверен — дай до 3 вариантов.
Ответь JSON: {{"official_name": "точное название", "sites": ["https://...", "..."]}}"""

GOOD_LINK = re.compile(r'room|suite|accommodat|villa|dining|restaurant|bar|food|all-?inclusive|facilit|amenit|beach|pool|aqua|slide|kids|child|family|spa|wellness|activit|entertain|overview|about|faq|polic|info|transfer|location|gallery|номер|ресторан|пляж|дет', re.I)


def page_text(html_s):
    html_s = re.sub(r'(?is)<(script|style|noscript|svg|header|footer|nav)[^>]*>.*?</\1>', ' ', html_s)
    t = _html.unescape(re.sub(r'(?s)<[^>]+>', ' ', html_s))
    return re.sub(r'\s+', ' ', t).strip()


def get(url):
    try:
        r = requests.get(url, headers=UA, timeout=30)
        if r.status_code == 200 and 'html' in r.headers.get('content-type', ''):
            return r.text, r.url
    except requests.RequestException:
        pass
    return None, None


def name_tokens(name):
    stop = {'hotel', 'resort', 'spa', 'and', 'the', 'beach', 'by', 'de', 'la', 'le', 'club', 'suites', 'collection', 'adults', 'only', 'aqua', 'park'}
    return [w for w in re.findall(r'[a-z0-9]{3,}', nz(name)) if w not in stop] or re.findall(r'[a-z0-9]{3,}', nz(name))


def ddg_sites(q):
    """Запасной поиск адреса сайта через DuckDuckGo (HTML-версия), без OTA и агрегаторов."""
    try:
        r = requests.get('https://html.duckduckgo.com/html/', params={'q': q}, headers=UA, timeout=30)
        if r.status_code != 200:
            return []
    except requests.RequestException:
        return []
    out = []
    for m in re.finditer(r'class="result__a"[^>]*href="([^"]+)"', r.text):
        u = _html.unescape(m.group(1))
        if 'uddg=' in u:
            from urllib.parse import parse_qs
            u = parse_qs(urlparse(u).query).get('uddg', [u])[0]
        if re.search(r'booking\.|tripadvisor|expedia|hotels\.com|agoda|trip\.com|kayak|trivago|wikipedia|facebook|instagram|youtube|tez-tour|anextour|pegast|coral|kompas|level\.travel|travelata|tophotels|holidaycheck|google\.', u):
            continue
        if u not in out:
            out.append(u)
    return out[:4]


def grounded_urls(q):
    """Ссылки из поиска Google через Gemini (google_search). DuckDuckGo с серверов GitHub отдаёт заглушку (HTTP 202), поэтому используем его как основной источник."""
    try:
        txt = gemini([{'text': f'Найди в интернете страницы по запросу: {q}. Ответь только полными адресами https://... по одному в строке, без пояснений.'}], search=True, temperature=0)
    except Exception as e:
        LAST_ERR.append(f'grounded_urls: {str(e)[:200]}')
        return []
    out = []
    for u in re.findall(r'https?://[^\s)\]"\'<>]+', txt or ''):
        u = u.rstrip('.,;')
        if u not in out:
            out.append(u)
    return out[:8]


def find_site(name, country, resort):
    ans = parse_json(gemini([{'text': SITE_PROMPT.format(name=name, country=country, resort=resort)}], json_out=True, temperature=0))
    toks = name_tokens(ans.get('official_name') or name)
    sites = [u for u in (ans.get('sites') or [])[:3] if isinstance(u, str)]
    q_site = f'{ans.get("official_name") or name} {resort} official site'
    sites += grounded_urls(q_site)
    sites += ddg_sites(q_site)
    for u in sites[:7]:
        if not isinstance(u, str) or urlparse(u).scheme not in ('http', 'https'):
            continue
        if re.search(r'booking\.|tripadvisor|expedia|hotels\.com|agoda|trip\.com', u):
            continue
        h, final = get(u)
        if not h:
            continue
        txt = page_text(h).lower()
        if sum(1 for w in toks if w in txt) >= max(1, (len(toks) + 1) // 2):
            return ans.get('official_name') or name, final, h
    return None, None, None


OTA_DOMAINS = re.compile(r'kompastour|pegast|tez-tour|anextour|coral\.ru|level\.travel|travelata|poisk\.travel|sunmar|pegas', re.I)


def ddg_all(q):
    """Все ссылки из выдачи DuckDuckGo (без фильтра), для поиска страниц туроператоров и Booking."""
    try:
        r = requests.get('https://html.duckduckgo.com/html/', params={'q': q}, headers=UA, timeout=30)
        if r.status_code != 200:
            return []
    except requests.RequestException:
        return []
    out = []
    for m in re.finditer(r'class="result__a"[^>]*href="([^"]+)"', r.text):
        u = _html.unescape(m.group(1))
        if 'uddg=' in u:
            from urllib.parse import parse_qs
            u = parse_qs(urlparse(u).query).get('uddg', [u])[0]
        if u not in out:
            out.append(u)
    return out[:8]


def find_ota(name, resort):
    """Запасной источник, когда у отеля нет доступного официального сайта: страница отеля у туроператора
    (Kompas, Pegas и др.). Берём только факты и фото с этой страницы, цены не используем."""
    toks = name_tokens(name)
    for q in (f'{name} {resort} kompastour', f'{name} {resort} pegas tour', f'{name} {resort} tez tour anex'):
        for u in grounded_urls(q) + ddg_all(q):
            if not OTA_DOMAINS.search(urlparse(u).netloc):
                continue
            h, final = get(u)
            time.sleep(2)
            if not h:
                continue
            txt = page_text(h).lower()
            if sum(1 for w in toks if w in txt) >= max(1, (len(toks) + 1) // 2):
                return final, h
    return None, None


BOOKING_RE = [r'Review score,?\s*(\d{1,2}[.,]\d)', r'Scored\s*(\d{1,2}[.,]\d)', r'Review score\s*(\d{1,2}[.,]\d)']


def find_booking_rating(name, resort):
    """Оценка на Booking из публичной страницы отеля на booking.com (обновляется раз в год)."""
    toks = name_tokens(name)
    for q in (f'{name} {resort} booking.com', f'{name} booking.com'):
        for u in ddg_all(q):
            if 'booking.com/hotel/' not in u:
                continue
            h, final = get(u)
            time.sleep(2)
            if not h:
                continue
            txt = page_text(h)
            if sum(1 for w in toks if w in txt.lower()) < max(1, (len(toks) + 1) // 2):
                continue
            for pat in BOOKING_RE:
                m = re.search(pat, txt)
                if m:
                    score = float(m.group(1).replace(',', '.'))
                    if 1 <= score <= 10:
                        cnt = re.search(r'Based on ([\d,]+)', txt)
                        out = {'booking': score, 'year': int(time.strftime('%Y')), 'src': final}
                        if cnt:
                            out['booking_reviews'] = int(cnt.group(1).replace(',', ''))
                        return out
    return None


def crawl(home_url, home_html, limit=7):
    """Главная + до limit внутренних страниц про номера, питание, пляж, детей, правила."""
    pages = [(home_url, home_html)]
    host = urlparse(home_url).netloc
    base_path = urlparse(home_url).path.rstrip('/')
    links = []
    for m in re.finditer(r'href=["\']([^"\'#]+)["\']', home_html, re.I):
        u = urljoin(home_url, m.group(1))
        pu = urlparse(u)
        if pu.netloc != host or not GOOD_LINK.search(pu.path) or re.search(r'\.(pdf|jpg|png|webp|zip)$', pu.path, re.I):
            continue
        if base_path and len(base_path) > 1 and not pu.path.startswith(base_path):  # сайт сети: только страницы этого отеля
            continue
        if u not in links and u.rstrip('/') != home_url.rstrip('/'):
            links.append(u)
    for u in links[:limit]:
        h, final = get(u)
        if h:
            pages.append((final, h))
    return pages


FACTS_PROMPT = """Ниже текст с официального сайта отеля «{name}» ({country}, {resort}). Выпиши ТОЛЬКО факты, которые прямо есть в этом тексте. Не добавляй ничего от себя.
Ответь одним JSON-объектом (неизвестное — null или пустой список):
{{"stars": 5, "address": "...", "opened": "год или null", "renovated": "год или null", "rooms_total": число или null, "area_m2": число или null,
 "beach": ["факты о пляже"], "distances": ["аэропорт — N км", ...], "food": ["концепции питания", "рестораны и кухни", "бары"],
 "kids": ["детский клуб и возраст", "детские бассейны, горки"], "pools": ["бассейны, подогрев, аквапарк"], "leisure": ["спорт, SPA, анимация — (платно), если платно"],
 "services": ["Wi-Fi, трансфер, шаттлы, парковка — (платно), если платно"],
 "rooms": [{{"name": "...", "m2": число|null, "max": "2+1"|null, "note": "вид/корпус/особенности"}}],
 "for_whom": ["для пар", "для семей", "только для взрослых 16+"],
 "policies": {{"beach": "собственный | общественный | общий | нет", "line": "1 | 2 | 3 | город", "sea_m": число|null, "sea_entry": "...", "pools_heated": "...",
   "aquapark": "...", "kids_club": "...", "shuttle_beach": "...", "shuttle_mall": "...", "airport_transfer": "...", "metro": "...",
   "family": true|false|null, "adults_only": 16|18|null, "single_men": "правило о заселении одиноких мужчин/мужских компаний, только если ЯВНО написано",
   "halal": "...", "alcohol": "...", "russian": "...", "women": "...", "prayer": "...", "fees": "...", "checkin": "...", "wifi": "...", "pets": "...", "other": ["..."]}}}}
ТЕКСТ САЙТА:
{text}"""


def collect_facts(name, country, resort):
    official, url, home = find_site(name, country, resort)
    ota = False
    if not url:
        url, home = find_ota(name, resort)
        if not url:
            raise ValueError('ни официального сайта, ни страницы туроператора не найдено')
        ota = True
        official = name
        log(f'  источник: страница туроператора {url}')
    pages = crawl(url, home)
    text = ''
    for u, h in pages:
        text += f'\n[{u}]\n' + page_text(h)[:9000]
    facts = parse_json(gemini([{'text': FACTS_PROMPT.format(name=official, country=country, resort=resort, text=text[:45000])}], json_out=True, temperature=0.1))
    facts['official_name'] = official or name
    facts['official_site'] = '' if ota else url
    facts['ota_source'] = url if ota else ''
    facts['sources'] = [u for u, _ in pages][:8]
    facts['_pages'] = pages
    return facts


# ---------- шаг 2: фото с официального сайта ----------
BAD_IMG = re.compile(r'logo|icon|favicon|sprite|award|badge|tripadvisor|booking|certificate|flag|map|qr|avatar|placeholder', re.I)


def page_images(url):
    h, final = get(url)
    return page_images_html(final or url, h) if h else []


def page_images_html(url, html):
    out = []
    for m in re.finditer(r'(?:src|data-src|data-lazy-src|href|content)=["\']([^"\']+\.(?:jpe?g|webp)(?:\?[^"\']*)?)["\']', html, re.I):
        u = urljoin(url, m.group(1))
        if BAD_IMG.search(u):
            continue
        u2 = re.sub(r'-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|webp))', '', u)  # WordPress: берём оригинал вместо миниатюры
        for cand in (u2, u):
            if cand not in out:
                out.append(cand)
    for m in re.finditer(r'srcset=["\']([^"\']+)["\']', html, re.I):
        best = m.group(1).split(',')[-1].strip().split(' ')[0]
        if re.search(r'\.(jpe?g|webp)', best, re.I) and not BAD_IMG.search(best):
            u = urljoin(url, best)
            if u not in out:
                out.append(u)
    return out


def fetch_image(u):
    try:
        r = requests.get(u, headers=UA, timeout=30)
        if r.status_code != 200 or len(r.content) < 30_000:
            return None
        im = Image.open(io.BytesIO(r.content)).convert('RGB')
        if im.width < 700 or im.height < 450 or im.width / im.height > 2.4 or im.height / im.width > 1.3:
            return None
        return im
    except Exception:
        return None


def thumb_b64(im):
    t = im.copy()
    t.thumbnail((384, 384))
    b = io.BytesIO()
    t.save(b, 'JPEG', quality=70)
    return base64.b64encode(b.getvalue()).decode()


PICK_PROMPT = """Это фото с официального сайта отеля «{name}». Выбери от 3 до 6 лучших для карточки отеля в турагентстве:
светлые, чёткие, реальные фото ЭТОГО отеля (общий вид/территория, пляж, бассейн, номер, ресторан), разные по содержанию.
Исключи: логотипы, текст и надписи поверх фото, коллажи, тёмные/ночные, людей крупным планом, еду крупным планом, чужие места.
Первым поставь лучший общий вид отеля или пляжа. Ответь JSON: {{"pick": [номера фото по порядку]}}. Если подходящих меньше 2 — {{"pick": []}}."""


def choose_photos(name, urls, slug):
    imgs = []
    for u in urls:
        if len(imgs) >= 14:
            break
        im = fetch_image(u)
        if im is None:
            continue
        sig = im.resize((8, 8)).convert('L').tobytes()
        if any(s == sig for s, _, _ in imgs):
            continue
        imgs.append((sig, u, im))
    if len(imgs) < 2:
        return [], []
    if os.environ.get('HOTELS_AI_PICK') == '1':  # выбор фото моделью: качественнее, но +1 запрос на отель
        parts = [{'text': PICK_PROMPT.format(name=name)}]
        for i, (_, _, im) in enumerate(imgs, 1):
            parts += [{'text': f'Фото {i}:'}, {'inline_data': {'mime_type': 'image/jpeg', 'data': thumb_b64(im)}}]
        pick = parse_json(gemini(parts, json_out=True, temperature=0)).get('pick') or []
        pick = [p for p in pick if isinstance(p, int) and 1 <= p <= len(imgs)][:6]
    else:  # по умолчанию: первые крупные фото с официального сайта (логотипы и дубли уже отсеяны)
        pick = list(range(1, len(imgs) + 1))
    pick = pick[:MAX_PHOTOS]
    if len(pick) < 2:
        return [], []
    saved, src = [], []
    os.makedirs(os.path.join(ROOT, 'img', 'hotels'), exist_ok=True)
    for k, p in enumerate(pick, 1):
        im = imgs[p - 1][2]
        if im.width > 1000:
            im = im.resize((1000, round(im.height * 1000 / im.width)))
        rel = f'/img/hotels/{slug}-{k}.jpg'
        path = os.path.join(ROOT, rel.lstrip('/'))
        for q in (76, 68, 60):
            im.save(path, 'JPEG', quality=q, optimize=True, progressive=True)
            if os.path.getsize(path) <= 200 * 1024:
                break
        saved.append(rel)
        src.append(imgs[p - 1][1])
    return saved, src


# ---------- шаг 3: карточка на трёх языках ----------
CARD_PROMPT = """Ты пишешь карточку отеля для сайта турагентства Iklima Travel (Бухара, Узбекистан). Клиенты — семьи и пары из Узбекистана.
Используй ТОЛЬКО факты из JSON ниже. Ничего не добавляй от себя. Не копируй чужие тексты — пиши своими словами, коротко и по делу.
Платные услуги помечай "paid": true. Узбекский — латиница (o‘zbek lotin), естественный, не дословный перевод.
Факты: {facts}

Верни JSON строго такой структуры (все тексты — объекты {{"ru","uz","en"}}):
{{"city": {{...курорт/район}},
 "tags": [2–4 метки: "1-я линия", "Для семей", "Для пар", "Аквапарк", "Только 16+" ...],
 "key": [{{"i": "эмодзи", "ru","uz","en"}} — 4–6 главных фактов: пляж и вход в море, до аэропорта, питание, дети],
 "desc": {{...}} — 3–5 предложений: кому подходит и чем отель хорош, честно упомяни ограничения (например, вход с понтона),
 "facts": [{{...}} — год открытия/реновации, территория, корпуса, число номеров, если есть],
 "sections": [{{"t": {{...название раздела}}, "items": [{{"ru","uz","en","paid": true|false}}]}}] — разделы из: Пляж, Питание, Для детей, Бассейны и отдых, Услуги (только те, где есть факты),
 "rooms": [{{"n": "название номера как у отеля", "m2": число|null, "max": "2+1"|null, "x": {{...коротко: корпус/вид/особенность}}}}],
 "notes": [{{"i": "эмодзи", "w": true|false, "ru","uz","en"}}] — блок «Важно знать» ТОЛЬКО из policies: собственный/общественный пляж, какая береговая линия и сколько до моря, вход в море, подогрев бассейнов, аквапарк и горки, детский клуб (возраст), бесплатный шаттл на пляж и в ТЦ, бесплатная встреча в аэропорту, метро рядом, семейный отель или только для взрослых (с какого возраста), правило о заселении одиноких мужчин и мужских компаний, халяльный ресторан, алкоголь, русскоязычный персонал, женский пляж/бассейн, молельная комната, обязательные сборы и депозит, заезд/выезд, Wi-Fi, животные, прочие правила. Сначала самое важное для семьи из Узбекистана, 5–12 пунктов. "w": true — ограничение, о котором клиенту важно знать заранее (только взрослые, не селят мужские компании, 2-я линия, вход с понтона, бассейн без подогрева зимой, курортный сбор, депозит). Пункты с null не пиши.
 "inroom": {{...что есть во всех номерах}} или null}}"""


def write_card(facts):
    return parse_json(gemini([{'text': CARD_PROMPT.format(facts=json.dumps(facts, ensure_ascii=False))}], json_out=True, temperature=0.4))


# ---------- проверка и починка ----------
CYR = re.compile(r'[А-Яа-яЁё]')


def tri(v):
    return isinstance(v, dict) and all(isinstance(v.get(k), str) and v[k].strip() for k in ('ru', 'uz', 'en'))


def ok_tri(v):
    return tri(v) and not CYR.search(v['uz']) and not CYR.search(v['en'])


TR_PROMPT = """Переведи каждую строку с русского на узбекский (латиница, естественно) и английский. Ничего не добавляй.
Ответь JSON: {{"items": [{{"uz": "...", "en": "..."}}, ...]}} — ровно {n} элементов в том же порядке.
Строки: {items}"""


def fix_translations(card):
    """Находит все тексты, где нет uz/en или там осталась кириллица, и переводит их одним запросом."""
    bad = []

    def walk(o):
        if isinstance(o, dict):
            if isinstance(o.get('ru'), str) and o['ru'].strip() and not ok_tri(o):
                bad.append(o)
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(card)
    for i in range(0, len(bad), 40):
        chunk = bad[i:i + 40]
        res = parse_json(gemini([{'text': TR_PROMPT.format(n=len(chunk), items=json.dumps([x['ru'] for x in chunk], ensure_ascii=False))}], json_out=True, temperature=0)).get('items') or []
        for x, t in zip(chunk, res):
            if isinstance(t, dict):
                x['uz'], x['en'] = str(t.get('uz') or '').strip(), str(t.get('en') or '').strip()


def clean(card):
    """Отбрасывает неверные пункты, а не всю карточку."""
    card['tags'] = [x for x in (card.get('tags') or []) if ok_tri(x)][:5]
    card['key'] = [x for x in (card.get('key') or []) if ok_tri(x)][:8]
    card['notes'] = [x for x in (card.get('notes') or []) if ok_tri(x)][:14]
    card['facts'] = [x for x in (card.get('facts') or []) if ok_tri(x)][:8]
    secs = []
    for sct in card.get('sections') or []:
        if isinstance(sct, dict) and ok_tri(sct.get('t')):
            items = [i for i in (sct.get('items') or []) if ok_tri(i)]
            if items:
                secs.append({'t': sct['t'], 'items': items})
    card['sections'] = secs
    card['rooms'] = [r for r in (card.get('rooms') or []) if isinstance(r, dict) and isinstance(r.get('n'), str) and (r.get('x') is None or ok_tri(r.get('x')))][:12]
    if card.get('inroom') is not None and not ok_tri(card['inroom']):
        card['inroom'] = None
    return card


def validate(h):
    errs = []
    if not ok_tri(h.get('city')): errs.append('city')
    if not ok_tri(h.get('desc')) or len(h['desc']['ru']) < 120: errs.append('desc')
    if len(h.get('key') or []) < 3: errs.append('key')
    if not h.get('sections'): errs.append('sections')
    return errs


# ---------- очередь популярных отелей ----------
DISCOVER_PROMPT = """Назови 25 самых популярных у туристов из Узбекистана, Казахстана и России отелей 4–5★ на курорте «{resort}».
Бери отели, которые продают туроператоры (Pegas, Anex, Coral, Kompas, Fun&Sun). Ответь JSON: {{"hotels": ["точное официальное название отеля", ...]}}."""


def load_queue():
    try:
        q = json.load(open(QUEUE_FILE, encoding='utf-8'))
    except Exception:
        q = {}
    q.setdefault('queue', [])
    q.setdefault('resorts_done', [])
    return q


def refill_queue(q, known):
    for c, resort in RESORTS:
        tag = f'{c}|{resort}'
        if tag in q['resorts_done']:
            continue
        try:
            names = parse_json(gemini([{'text': DISCOVER_PROMPT.format(resort=resort)}], json_out=True, temperature=0.1)).get('hotels') or []
        except QuotaExhausted:
            raise
        except Exception as e:  # битый JSON от модели: пропускаем курорт, он попадёт в следующий запуск не будет
            REPORT.append(f'ℹ️ курорт {resort}: список не разобран ({str(e)[:80]})')
            q['resorts_done'].append(tag)
            return True
        have = known | {nz(x['raw']) for x in q['queue']}
        for n in names:
            if isinstance(n, str) and 3 < len(n) < 90 and nz(n) not in have:
                q['queue'].append({'raw': n.strip(), 'c': c, 'resort': resort})
                have.add(nz(n))
        q['resorts_done'].append(tag)
        log(f'очередь: +{len(names)} отелей курорта {resort}')
        return True
    return False


# ---------- главный цикл ----------
def wanted_hotels(tours, hotels):
    known = {nz(m) for h in hotels.values() for m in (h.get('match') or []) + [h.get('name', '')]}
    out, seen = [], set()
    for t in tours:
        if t.get('c') not in COUNTRIES:
            continue
        for part in re.split(r'\s*\+\s*|\s*/\s*', str(t.get('h', ''))):
            if '★' not in part:
                continue
            k = nz(part)
            if k and k not in known and k not in seen:
                seen.add(k)
                r = t.get('r')
                out.append({'raw': part.strip(), 'key': k, 'c': t['c'], 'resort': r.get('ru') if isinstance(r, dict) else str(r or '')})
    return out


def refresh_ratings(hotels, limit=3):
    """Оценка Booking обновляется раз в год: у отелей без оценки или со старым годом."""
    year = int(time.strftime('%Y'))
    todo = [(k, h) for k, h in hotels.items() if not (h.get('rating') or {}).get('booking') or (h.get('rating') or {}).get('year', 0) < year]
    changed = 0
    for slug, h in todo[:limit]:
        if (time.time() - STARTED) / 60 > MAX_MINUTES:
            break
        r = find_booking_rating(h.get('name', slug), '')
        if r:
            h['rating'] = r
            changed += 1
            REPORT.append(f'⭐ Booking {r["booking"]} — {h.get("name", slug)}')
    return changed


def main():
    if not KEY:
        log('GEMINI_API_KEY не задан — пропуск.')
        return 0
    tours = json.load(open(os.path.join(ROOT, 'tours.json'), encoding='utf-8')).get('tours', [])
    hpath = os.path.join(ROOT, 'hotels.json')
    data = json.load(open(hpath, encoding='utf-8'))
    hotels = data.setdefault('hotels', {})
    # отели, которые не удалось заполнить: повторная попытка не раньше чем через 7 дней
    skip = data.get('skip') if isinstance(data.get('skip'), dict) else {}
    data['skip'] = skip
    today = time.strftime('%Y-%m-%d')
    recent = {k for k, d in skip.items() if (time.mktime(time.strptime(today, '%Y-%m-%d')) - time.mktime(time.strptime(d, '%Y-%m-%d'))) < 7 * 86400}
    todo = [w for w in wanted_hotels(tours, hotels) if w['key'] not in recent][:PER_RUN]
    # после отелей из туров — очередь популярных отелей по курортам
    q = load_queue()
    known = {nz(m) for h in hotels.values() for m in (h.get('match') or []) + [h.get('name', '')]}
    q['queue'] = [x for x in q['queue'] if nz(x['raw']) not in known]
    refills = 0
    try:
        while len(todo) < PER_RUN and refills < 2:  # не больше 2 запросов на пополнение очереди за запуск
            for x in list(q['queue']):
                k = nz(x['raw'])
                if len(todo) >= PER_RUN:
                    break
                if k in recent or any(w['key'] == k for w in todo):
                    continue
                todo.append({'raw': x['raw'], 'key': k, 'c': x['c'], 'resort': x['resort']})
            if len(todo) >= PER_RUN or not refill_queue(q, known):
                break
            refills += 1
    except QuotaExhausted as e:
        REPORT.append(f'⏸ лимит Gemini исчерпан при пополнении очереди ({str(e)[:100]})')
    json.dump(q, open(QUEUE_FILE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    log(f'отелей без страницы: {len(todo)} (за запуск до {PER_RUN})')
    refresh_ratings(hotels)

    def process(w):
        done = [0]
        if STOP.is_set() or (time.time() - STARTED) / 60 > MAX_MINUTES:
            return 0
        name = re.sub(r'\s*\d?\s*★', '', w['raw']).strip()
        log(f'\n=== {name} ({w["c"]}, {w["resort"]})')
        try:
            facts = collect_facts(name, w['c'], w['resort'])
            if facts.get('not_found'):
                raise ValueError('отель не найден однозначно')
            slug = slugify(facts.get('official_name') or name)
            if slug in hotels:
                slug = slugify(f'{slug}-{w["resort"]}') or f'{slug}-2'
            urls = []
            for pu, ph in facts.pop('_pages', []):
                for u in page_images_html(pu, ph):
                    if u not in urls:
                        urls.append(u)
            imgs, img_src = choose_photos(name, urls, slug)
            rating = find_booking_rating(name, w['resort'])
            if not rating:
                REPORT.append(f'ℹ️ {name}: оценка Booking не найдена — будет проверена позже')
            card = write_card(facts)
            fix_translations(card)
            card = clean(card)
            errs = validate(card)
            if errs:
                raise ValueError('проверка не пройдена: ' + ', '.join(errs))
            stars = facts.get('stars') if isinstance(facts.get('stars'), int) and 1 <= facts['stars'] <= 5 else None
            h = {'name': facts.get('official_name') or name, 'stars': stars, 'c': w['c'], 'city': card['city'],
                 'addr': facts.get('address') or '', 'site': facts.get('official_site') or '',
                 'match': sorted({w['key'], nz(facts.get('official_name') or name)}),
                 'imgs': imgs, 'rating': rating, 'ota': facts.get('ota_source') or '', 'tags': card.get('tags') or [], 'key': card['key'], 'desc': card['desc'],
                 'facts': card.get('facts') or [], 'notes': card.get('notes') or [], 'sections': card['sections'], 'rooms': card.get('rooms') or [],
                 'inroom': card.get('inroom'), 'auto': time.strftime('%Y-%m-%d'),
                 'src': (facts.get('sources') or [])[:6] + img_src[:6]}
            with STATE:
                hotels[slug] = h
                skip.pop(w['key'], None)
                q['queue'] = [x for x in q['queue'] if nz(x['raw']) != w['key']]
                json.dump(q, open(QUEUE_FILE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
                done[0] = 1
                REPORT.append(f'✅ {h["name"]} → /hotels/{slug}/ (фото: {len(imgs)})')
                json.dump(data, open(hpath, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        except QuotaExhausted as e:
            REPORT.append(f'⏸ лимит Gemini на сегодня исчерпан — продолжу завтра ({str(e)[:120]})')
            STOP.set()
        except Exception as e:
            REPORT.append(f'⚠️ {name}: {str(e)[:200]}'.replace(KEY, '***') if KEY else f'⚠️ {name}: {str(e)[:200]}')
            with STATE:
                skip[w['key']] = today
                json.dump(data, open(hpath, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        return done[0]

    added = 0
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        for got in ex.map(process, todo):
            added += got
    if (time.time() - STARTED) / 60 > MAX_MINUTES:
        REPORT.append(f'⏱ лимит времени запуска ({MAX_MINUTES:g} мин) — остальные в следующий раз')
    json.dump(q, open(QUEUE_FILE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump(data, open(hpath, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    summary = f'Добавлено отелей: {added}\n' + '\n'.join(REPORT)
    # безопасный отчёт о запуске (без ключа) — его видно в репозитории
    rep = {'time': time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime()), 'model': _MODEL, 'todo': [w['raw'] for w in todo], 'added': added,
           'report': REPORT, 'errors': [e.replace(KEY, '***') for e in LAST_ERR][-10:]}
    json.dump(rep, open(os.path.join(ROOT, 'hotels_fill_report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    log('\n' + summary)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8').write(summary + '\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
