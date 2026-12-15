# PROJECT_STATUS — 28.11.2026, Asia/Tashkent

## Claude — исправления по аудиту ChatGPT (docs/AUDIT_2026-11-28.md в gpt-dev@b3f8fbd)

Коммиты: b8f1bb0 (api), 4634d19 (тесты + repro GPT без изменений), 66ec4d7 (каталог), 64fd720 (frontend), 5cc8ce0 (analytics, index.html, package.json). Файлы в ветке совпадают с проверенными локально по SHA-256.

| № | Проблема | Исправление | Проверка |
|---|---|---|---|
| A1 | новая заявка во время доставки ждала ~30 мин | flush() больше не планирует по снимку до сетевых await; schedule() читает текущее хранилище и не откладывает уже назначенный более ранний alarm; новая заявка — через ~1 с; при паузе обработки — 60 с, без цикла | 3 регрессии + repro |
| A2 | /start SETUP_CODE требовал отсутствующий KV | единый процесс без KV: список менеджеров = MANAGER_CHAT_IDS (Secret); ответ «Этот чат подключён» — сам тестовая доставка; верный код из чужого чата → бот сообщает ID чата для владельца; /stop объясняет удаление ID из MANAGER_CHAT_IDS; KV необязателен | 5 регрессий + repro |
| A3 | Разрешить → Отклонить → Разрешить не возвращало согласие SDK | при повторном согласии — gtag consent update granted и fbq consent grant | 5 тестов analytics + repro + Playwright |
| A4 | один телефон в разных форматах = 2 заявки | phoneKey: только цифры, для fingerprint и contentHash | 2 регрессии + repro |
| A5 | нет T.ru.send_tg | «Отправить заявку в Telegram» | repro + Playwright RU/UZ/EN |
| A6 | тур без года «оживал» в следующем году | год выводится от даты каталога updated; каталог старше 45 дней или из будущего — ошибка; поле dep "ГГГГ-ММ-ДД" (приоритет, сверка с текстом) | 4 новых теста каталога + repro |

Доп. замечания аудита: --fix сначала проверяет, потом пишет атомарно с .bak и не сдвигает updated (только --touch после сверки цен); цена 0 или отрицательная — ошибка; пустой tours.json: в новом шаблоне честное «туров пока нет», для --live (старый сайт со встроенными турами) — ошибка; события contact_telegram → click_telegram {place:form}, select_tour → tour_id+language. SOURCE_MANIFEST.json описывает только базу GPT 2c888c5, не текущий снимок claude-dev.

Результаты: npm test 58/58 (регрессия 39, analytics 5, каталог 14); node api/test/audit-review.repro.mjs — 0 из 6 воспроизводятся (exit 0); node build.mjs OK. Playwright (локально, внешняя сеть заблокирована): RU/UZ/EN на 390 и 1280 px — без горизонтальной прокрутки и ошибок; повторное согласие; пустой каталог.

Не сделано / ограничения: обработчик в Cloudflare не развёрнут (/api/health = Hello World), SITE.api и SITE.turnstile пустые; интерактивного предпросмотра кандидата в Cloudflare нет; реальная доставка не проверялась. Production не менялся. В истории claude-dev есть коммит faa05a5 «docs: scheduled-run verification report» — не из этой сессии.

### Предлагаемый порядок запуска (после повторного аудита и «да» владельца)
1. Cloudflare → Worker iklimatravel → Settings → Builds → подключить репозиторий, ветку после аудита; deploy command: npx wrangler deploy -c wrangler.api.jsonc (флаги в конфиге false). Секреты уже введены и при деплое сохраняются.
2. Проверить /api/health: ready=false, storage=true, telegram=true, turnstile=true.
3. Временно SETUP_ENABLED=true → POST /api/setup с Authorization: Bearer SETUP_SECRET (вводит владелец) → менеджер пишет боту /start SETUP_CODE → ответ «Этот чат подключён» → SETUP_ENABLED=false.
4. В шаблоне SITE.api = https://iklimatravel.iklimatravel.workers.dev, SITE.turnstile = 0x4AAAAAAGWkMU_-_4_uhBP2; версия сайта без перевода трафика; синтетические заявки (повтор, параллель, CAPTCHA, отказ Telegram, выключение).
5. Только после этого LEADS_ENABLED/DATA_PROCESSING_APPROVED=true по решению владельца. Откат: флаги false + Rollback версии.

## Claude — утро 28.11.2026 (владелец онлайн)

- Доступ к папке «Документы» есть. Папка ChatGPT (Codex/.../iklima-travel) совпадает с gpt-dev (размеры, SHA-256 index.html и worker.js). Полный прогон в песочнице: node build.mjs — OK; node --test api/test/regression.test.mjs — 29/29.
- Файлы опубликованной версии (IklimaSite: index.html, privacy.html, robots.txt, sitemap.xml, tours.json) получены — путь публикации туров готов целиком; tours.json --live: можно публиковать, истёкших нет.
- Search Console: добавлен доменный ресурс iklimatravel.uz (аккаунт Google владельца); TXT google-site-verification=XDHnfRl_U6-qVEeuqQfXHy5iq_lSH7o532Cjmuw1WfM добавлен в DNS Cloudflare (@, DNS only). Подтверждение отложено — нажать «Подтвердить» после активации зоны.
- GA4/Pixel: в шаблон добавлен баннер согласия RU/UZ/EN (Разрешить/Отклонить, выбор в localStorage, ссылка «Настройки cookie» в подвале) и ID G-JTN9W5DG81 / 1951415452504847. До согласия скрипты провайдеров не грузятся (Playwright: до — нет, после «Разрешить» — да, после «Отклонить» — нет; 390 и 1280 px; ошибок нет). Коммиты: 28b378c (index.html) и предыдущий (source/template.html). НЕ опубликовано — ждёт аудита ChatGPT и согласия владельца. Политика конфиденциальности уже упоминает GA/Pixel (раздел 8); правовая проверка баннера — за LEGAL_REVIEW.
- Секреты Worker iklimatravel введены владельцем 28.11 (проверено по списку названий, значения не читались): TG_BOT_TOKEN, TURNSTILE_SECRET, DEDUP_SECRET, TG_WEBHOOK_SECRET, SETUP_SECRET, SETUP_CODE, MANAGER_CHAT_IDS — все тип Secret. Bindings пока нет (LEAD_COORDINATOR появится при развёртывании wrangler.api.jsonc). API код не развёрнут, флаги false. Следующий шаг после аудита ChatGPT и согласия владельца: деплой API на workers.dev, setWebhook через /api/setup (SETUP_SECRET у владельца), /start SETUP_CODE в @iklimatzbot с аккаунта менеджера, синтетическая заявка.
- Замечание для аудита: в шаблоне track('contact_telegram') и track('select_tour',{tour}) не входят в разрешённые события/ключи analytics.js — молча отбрасываются (не ошибка, но события не считаются).

## Claude — ночной этап 28.11.2026 (по Ташкенту)

Работал Claude по поручению владельца (решения 28.11 07:14: публикация туров — вариант Б; бесплатные действия в Cloudflare; остальной production — только после аудита ChatGPT и согласия владельца).

### 1. Синхронизация claude-dev с кодом ChatGPT
- Доступ к папке ноутбука «Документы» не получен (запрос висит в Claude Desktop на компьютере, ночью некому нажать Allow). Поэтому источник кода ChatGPT — ветка gpt-dev@2c888c5 (последний HANDOFF-коммит GPT; в нём исходники d627927). Сверка побайтно по SHA-256 через GitHub. Локальная папка Codex/.../iklima-travel и архив IKLIMA-GPT-HANDOFF-2026-11-28.zip НЕ сверены — сделать при доступе.
- Коммиты: 6149b06 (корень: документы GPT, index.html, privacy.html, tours.json, site-assets.json, analytics.js, build.mjs, package.json, wrangler.api.jsonc, .dev.vars.example), 574c35f (api/src), 5a686f7 (api/test; прежний тест Claude сохранён без изменений как api/test/claude-handoff.test.mjs), 1329ac9 (source/), 213dddb (scripts/check-tours.mjs + тесты), затем этот коммит документации.
- Не скопировано намеренно: GPT-WIP-2026-11-28.zip (GPT пометил как устаревший), docs/HANDOFF_NEXT.md GPT (у каждой ветки своя передача; моя — docs/HANDOFF_NEXT.md в claude-dev).
- После синхронизации claude-dev отличается от gpt-dev только: docs/INTEGRATION_IDS.md, api/test/claude-handoff.test.mjs, scripts/, этими документами и package.json (скрипты check:tours и тесты каталога).

### 2. Тесты и сборка
- Node 22 в песочнице, без установки пакетов. node --test api/test/regression.test.mjs: 28/28 тестов обработчика прошли (внешние сервисы подменены). 29-й тест (inline JS в index.html) в песочнице не мог выполниться: index.html с картинками не переносился (сеть песочницы выключена). Его проверка выполнена эквивалентно в браузере на файле из ветки: 2 inline-скрипта парсятся, плейсхолдеров __X__ нет.
- api/test/test.mjs = обёртка GPT, запускает тот же набор (не отдельный тест).
- Сборка: логика build.mjs (template.html + site-assets.json) выполнена в браузере на реальных файлах ветки — результат байт-в-байт совпал с index.html. Сам node build.mjs в песочнице не запускался (по той же причине).
- api/test/claude-handoff.test.mjs не запускался: он написан для старого KV-обработчика; к новой очереди Durable Object не относится. Оставлен для истории.
- Ошибок в коде GPT не найдено; функциональный код не менялся.
- scripts/check-tours.test.mjs: 10/10.

### 3. Публикация туров (вариант Б)
- scripts/check-tours.mjs: обязательные поля; c/ph/fb только из существующих (новых фото нет); hot 0/1; цена + валюта ($, €, сум); pp|fam; дата вылета из d.ru («1 декабря», «3–4 декабря», «22–29 мая 2027», год подставляется); число ночей; перелёт/GDS (GDS = без перелёта, противоречия — ошибка); питание; дубли (направление+отель+дата); истёкшие (вылет раньше «сегодня+2 дня» по Ташкенту); переводы ru/uz/en у полей-объектов. Ключ --live: опубликованная версия f7d87329 понимает цену p только строкой (в ветке GPT p может быть объектом {ru,uz,en}). Ключ --fix удаляет истёкшие и ставит updated.
- Запуск: node scripts/check-tours.mjs tours.json --live (код 0 — можно публиковать, 1 — нельзя).
- Рабочий каталог https://iklimatravel-site.iklimatravel.workers.dev/tours.json (6 туров, updated 28.11.2026) = tours.json из прежнего claude-dev. Проверка: ошибок 0, истёкших 0 → публиковать было нечего, production НЕ менялся. Цены совпадают с постами t.me/s/iklimatravel от 25–27.11.
- Предупреждения: у Rixos Radamis, Lankaran Springs и Copthorne + MD Hotel в тексте дат не сказано про перелёт — уточнить по посту при следующем обновлении.
- Скоро истекут: Rixos Bab Al Bahr и Arrival Beach (вылет 1.12) — с 30.11 скрипт их удалит; заменить свежими постами канала (кандидаты из канала 27.11: DoubleTree Marjan Island 26.12, Rixos Park Belek 16.05.2027, Swissotel Sharm 6.12 — брать цены только из поста).
- Путь публикации проверен до кнопки (без деплоя): Cloudflare → Workers & Pages → iklimatravel-site → Deployments: активна f7d87329 (100%), предыдущая e22a9b44; кнопка «New deployment» есть. Шаги: 1) взять ВСЕ файлы опубликованной версии (C:/Users/user/Documents/IklimaSite: index.html, privacy.html, robots.txt, sitemap.xml) + новый tours.json; 2) node scripts/check-tours.mjs tours.json --live → код 0; 3) New deployment → загрузить файлы → Deploy; 4) проверить /tours.json и 6 карточек на сайте; 5) коммит tours.json в claude-dev. Ограничение: живой index.html (123 389 байт) не совпадает с index.html ни одной ветки — грузить только файлы из IklimaSite или скачанные с самого сайта, не из Git.
- Не проверено: сам деплой загрузкой (не было изменений) и доступ к C:/Users/user/Documents/IklimaSite.

### Как дополнить задачу «Горящие туры Iklima Travel» (на согласование; задача НЕ изменена)
Задача (09:36, 13:36, 21:36, Asia/Samarkand) сейчас публикует в Telegram/Instagram. Предлагаемый шаг 10 после успешного поста в канал: 1) прочитать текущий /tours.json с сайта; 2) добавить опубликованные в канале туры (цены как в посте канала — это уже цены для клиентов, с наценкой), поля как в каталоге, переводы uz/en, ph/fb только из существующих; 3) node scripts/check-tours.mjs tours.json --live --fix; 4) при коде 0 — New deployment iklimatravel-site со всеми файлами опубликованной версии и новым tours.json, проверить /tours.json и карточки; 5) коммит tours.json в claude-dev; 6) при ошибке — не публиковать, сообщить. Нужен постоянный доступ задачи к папке Документы на ноутбуке.

### 4. Cloudflare
- Turnstile: создан виджет «iklimatravel-site», режим Managed, hostnames: iklimatravel.uz, www.iklimatravel.uz, iklimatravel-site.iklimatravel.workers.dev, pre-clearance выключен. Публичный sitekey: 0x4AAAAAAGWkMU_-_4_uhBP2. Secret никуда не копировался; владелец сам вставит его в Worker iklimatravel → Settings → Variables and Secrets → TURNSTILE_SECRET (тип Secret) перед включением API.
- API в production не включался; LEADS_ENABLED / DATA_PROCESSING_APPROVED = false. KV IKLIMA_LEADS и Worker iklimatravel не трогал.
- Домен iklimatravel.uz: зона pending — «Waiting for your registrar to propagate your new nameservers». Ничего не менял.

### 5. Проверка рабочего сайта (workers.dev, f7d87329)
- RU/UZ/EN: переключатель меняет lang, заголовки и кнопки (UZ «Kashf etishga arziydigan dunyo», EN «A world worth discovering»).
- 6 карточек туров с фото, ценами и «за кого»; 9 карточек направлений; фильтр направлений работает (Круизы → 1).
- Форма заявки (имя, телефон, направление, даты, туристы, бюджет, пожелания → Telegram) — присутствует, НЕ отправлялась.
- Мобильная ширина: окно Chrome не уменьшилось (развёрнуто), проверено в iframe 390 px — горизонтальной прокрутки нет, бургер-меню видно, 6 карточек.
- Не проверено: новый интерфейс ветки (форма GPT с согласием) в браузере, Lighthouse, реальная отправка.

### Откат
- Сайт: Cloudflare → Workers & Pages → iklimatravel-site → Deployments → предыдущая версия (сейчас e22a9b44 до f7d87329) → Rollback.
- tours.json: прежний файл в Git (claude-dev, коммит до изменения) → New deployment с ним.
- Ветка: коммиты claude-dev можно отменить revert-коммитом; force push не использовать.

### Что ждёт владельца
- Разрешить в Claude Desktop на ноутбуке доступ к папке Документы (запрос висит) — без него Claude не видит IklimaSite и папку GPT.
- Telegram-бот @iklimatzbot уже создан, TG_BOT_TOKEN введён; осталось: регистрация чата менеджера и секреты TURNSTILE_SECRET, DEDUP_SECRET, TG_WEBHOOK_SECRET, SETUP_SECRET/SETUP_CODE — вводит владелец в Cloudflare Secrets.
- GA4 / Pixel — только после интерфейса согласия на аналитику.
- Search Console — после активации домена.
- Согласовать дополнение задачи «Горящие туры» публикацией на сайт.
- Независимая проверка ветки claude-dev в ChatGPT.

## Сейчас

Claude продолжает разработку в claude-dev, ChatGPT завершает передачу gpt-dev и затем проверяет результат. main и production — после проверки и одобрения владельца. Отдельные checkout; без force push и перезаписи чужих папок. Chrome, Telegram и Cloudflare во время передачи оставлены Claude.

## Передача GPT

Актуальный черновик передан обычными исходными файлами в gpt-dev последовательными коммитами. Комплектность сверять по SOURCE_MANIFEST.json и финальному коммиту передачи, а не промежуточному состоянию. Старый GPT-WIP ZIP не является последней версией. Текущий код также передан Claude в IKLIMA-GPT-HANDOFF-2026-11-28.zip; сообщение и начало работы подтверждены в основном чате Claude.

Файлы: source/template.html, source/build.py, site-assets.json, build.mjs, api/src/worker.js, api/src/delivery-queue.js, api/test/regression.test.mjs. Обёртка api/test/test.mjs запускает тот же набор, не добавляет независимый тест. Подробности и контракты — GPT_DELIVERY.md, INTEGRATIONS.md. README/CHANGELOG актуализированы.

Последний локальный перезапуск: 29/29 тестов с подменой сервисов, 0 ошибок; переносимая сборка шести файлов также успешна. Два более ранних запуска тоже прошли. Число 30 не подтверждено. Реальные доставки, Turnstile, Cloudflare DO runtime/migration и новый мобильный интерфейс ещё не проверены. Локальный просмотр через встроенный браузер был заблокирован тайм-аутом localhost. Новых функциональных изменений после передачи ZIP не вносилось.

В черновике: переносимая сборка, сохранённые изображения, исправления фильтра и части RU/UZ/EN; consent перед отправкой; разделение click_telegram/generate_lead; серверная hostname/action=lead проверка Turnstile; транзакционная дедупликация DO и состояния доставки по чатам без слепого повтора неоднозначных отправок. API, email, setup и аналитика выключены по умолчанию. Нужен интерфейс opt-in до активации GA4/Pixel.

## Репозиторий и копии

https://github.com/Iklimatravel/iklima-travel — приватный. main — исходный снимок 30774511e62889b0a879c5123ee2965007a8d092. В claude-dev ранее перенесён исходный пакет Claude кроме api/test/test.mjs; дальнейшую синхронизацию своей ветки выполняет Claude.

Исходная Документы/IklimaSite не изменена GPT. Сделаны IklimaSite-backup-2026-11-28.zip и IklimaSite-stage2-backup-2026-11-28.zip, проверены SHA-256 оригиналов. Рабочая папка GPT: C:/Users/user/Documents/Codex/2026-11-28/new-chat-5/iklima-travel . CLI не разрешает github.com; перенос через UI, локальная папка не является подтверждённым свежим git checkout.

## Production и домен

https://iklimatravel-site.iklimatravel.workers.dev не заменён GPT; последняя проверенная версия f7d87329, 100% трафика. iklimatravel-site связан с main; Disable builds включён. Cloudflare GitHub-приложение согласовано только для этого репозитория. Другие Worker/KV не удалялись, платные услуги GPT не подключал.

wrangler.api.jsonc подготовлен для существующего iklimatravel с binding LEAD_COORDINATOR; миграция не запускалась. Реальные данные не принимать до подтверждения архитектуры и правовых условий.

Последняя независимая проверка GPT: iklimatravel.uz не разрешался, Cloudflare pending, NS tadeo.ns.cloudflare.com и tori.ns.cloudflare.com; root/www привязаны к существующему Worker. Регистратор, HTTPS и www-редирект ещё требуют проверки. Дата «не раньше 30.11» сообщена Claude, независимо GPT не подтверждена.

## Новое от Claude, 07:20–07:30

В GitHub проверено наличие claude-dev/docs/INTEGRATION_IDS.md: GA4 G-JTN9W5DG81, Pixel 1951415452504847, бот @iklimatzbot. Claude сообщает о созданном потоке без дубля, выключенном Conversions API, самостоятельном вводе владельцем TG_BOT_TOKEN в iklimatravel, неизменном production и выключенном API. GPT прочитал документ, но состояния в самих сервисах пока не проверял. Токен не читать и не раскрывать.

## Что остаётся

Claude: синхронизировать код, проверить тесты, Turnstile, подготовить публикацию tours.json и scripts/check-tours.mjs. Не выдумывать цены/условия, сохранить дизайн. Полный путь публикации каталога ещё не проверен.

Существующая CRM — https://claude.ai/artifact/S4Aq5pSN74jFsu9s155xhk ; внешнего API по передаче нет. Email → импорт по lead_id пока проект, не рабочая интеграция. Вторую CRM не создавать. Задачи резервирования CRM и «Горящие туры» в Claude видны; успешность бэкапа не проверена, публикации на сайте в старых инструкциях туров нет.

LEGAL_REVIEW.md и политика трёх языков — черновики. Законодательные тексты LexUZ 2026 изучены, допустимость конкретных провайдеров и архитектуры не подтверждена. До этого реальные данные не передавать. Claude сохраняет коммиты, тесты, PR/предпросмотр, ограничения и откат для аудита GPT.

## Новая передача и уточнение согласования
Исходники в gpt-dev сохранены полностью в d62792775135c5cb0575106434d6495b4519c342. Добавлен docs/HANDOFF_NEXT.md и протокол HANDOFF-коммитов; читать передачи обеих веток перед продолжением. На момент проверки файл claude-dev/docs/HANDOFF_NEXT.md ещё отсутствовал.
Уточнение сообщения от 07:41: передано разрешение Рахима на план Telegram-приёма после доводки Claude и технического аудита GPT, сначала workers.dev, затем основной домен, без ожидания окончания правовой проверки. Это уточняет прежние записи о порядке запуска, но не означает завершения юридической проверки. Код и флаги этим этапом не менялись. Реальные данные не передавались. Email/CRM/аналитика не включаются этим разрешением.
Ветка Claude не изменялась GPT. Следующий шаг GPT — аудит конкретного результата Claude.

## Фото для раздела «Страны» (2026-12-15, Claude)
- Добавлены 20 фото (по 1–2 на страну, 15 стран) в assets/countries/<страна>/. Источник: Wikimedia Commons, только лицензии CC BY / CC BY-SA / CC0 / public domain, ширина от 1000 px.
- Авторы, лицензии и ссылки на страницы файлов: assets/countries/credits.json. Их нужно выводить на странице рядом с фото.
- Отбор сделан визуально по контактным листам (кадр, связь со страной). Существующие фото сайта не менялись.
- Ветка: claude-dev. Не публиковалось, в main не сливалось, PR не открывался. Страницы стран в этой ветке ещё не созданы.
- Не проверено: сборка сайта (node build.mjs) не запускалась; ссылки на Commons не проверены повторно после скачивания.
- Ограничения: 25 лишних фото (запасные кадры, включая тестовый egypt_sharm_01.jpg) остались только на ноутбуке в D:\ClaudeWork, в репозиторий не добавлены.
- Следующий шаг: согласовать с владельцем, какие фото оставить, и только потом собирать страницы стран. Публикация отдельно, по явному согласованию.
