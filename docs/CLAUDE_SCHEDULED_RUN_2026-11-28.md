# Запуск по расписанию Claude — 28.11.2026, ~08:20–08:45 Ташкент

Отдельный файл, чтобы не перезаписать PROJECT_STATUS.md / CHANGELOG.md: параллельно в claude-dev работала другая сессия Claude (коммиты 65fb471, 28b378c, 589f3f4 в 08:22–08:23). Этот запуск в ветке менял только этот файл.

## Сверка (задача 1)
- Доступ к ноутбуку есть. SHA-256 всех 30 файлов из SOURCE_MANIFEST.json в папке ChatGPT (Codex/2026-11-28/new-chat-5/iklima-travel) = те же файлы в claude-dev@06fa2ff и в gpt-dev. Отличались только файлы Claude: CHANGELOG.md, package.json, PROJECT_STATUS.md, docs/HANDOFF_NEXT.md (+ scripts/, docs/INTEGRATION_IDS.md, api/test/claude-handoff.test.mjs). Загружать в claude-dev было нечего; позже index.html/template.html изменены коммитами утренней сессии (баннер согласия) — не сверялись этим запуском.
- Живой сайт = папка IklimaSite побайтно (SHA-256): index.html b3e8783d…, tours.json 2df96f5f…, privacy.html 03daf82a…, robots.txt, sitemap.xml. Значит, для деплоя каталога брать файлы из C:/Users/user/Documents/IklimaSite — это точная копия f7d87329.

## Тесты (задача 2), песочница Node 22.23, без установки пакетов
- node --test api/test/regression.test.mjs — 29/29, 0 ошибок.
- node --test api/test/test.mjs (обёртка) — 29/29.
- node build.mjs — 6 файлов в dist/, собранный index.html совпал с исходным побайтно (SHA-256 2339d60d…), dist/tours.json = tours.json.
- Ошибок не найдено, код не менялся.

## Каталог туров (задача 3)
- Логика scripts/check-tours.mjs воспроизведена и прогнана по живому tours.json с --live:
  - 28.11 и 29.11: ошибок 0, истёкших 0 → «можно публиковать». Публиковать нечего, production НЕ менялся (активна f7d87329).
  - 30.11: истекут #1 Rixos Bab Al Bahr и #2 Arrival Beach & Spa (вылет 01.12) → скрипт потребует замены.
  - 3 предупреждения: у Rixos Radamis, Lankaran Springs, Copthorne + MD Hotel не сказано про перелёт.
- tours.json ветки (формат GPT, p — объект у #2 и #5) с --live даёт 2 ошибки: опубликованный index.html выводит цену через e(t.p) → «[object Object]». На рабочий сайт грузить только каталог со строковой ценой.
- Кандидаты на замену с 30.11 (только из постов канала t.me/s/iklimatravel, цены как в посте):
  - пост 139 (26.11): Египет, Шарм-эль-Шейх, Swissotel Sharm El Sheikh 5★, 6 декабря, 7 ночей, Ultra All Inclusive, 3 440 $ за семью 2+2.
  - пост 139 (26.11): ОАЭ, Рас-эль-Хайма, Rixos Al Mairid 5★, 8 декабря, 7 ночей, Ultra All Inclusive, 3 780 $ за семью 2+2.
  - пост 140 (27.11): DoubleTree Marjan Island 5★, 26.12, 6 ночей — 4 450 $ за семью 2+1: в каталоге нет варианта pp для 2+1, без согласования не добавлять.
  - В постах про Египет/ОАЭ перелёт явно не указан — уточнить у менеджера.

## Cloudflare (задача 4)
- Turnstile: один виджет iklimatravel-site, Managed, 3 hostnames, sitekey 0x4AAAAAAGWkMU_-_4_uhBP2 (создан ранее; повторно не создавался, дубля нет). Secret не копировался.
- iklimatravel.uz: зона ещё pending («last step»), ничего не менялось.
- Флаги API не менялись, Worker iklimatravel и KV IKLIMA_LEADS не трогались.

## Проверка рабочего сайта (задача 5), workers.dev f7d87329
- RU/UZ/EN: h1 и карточки переводятся, «[object Object]» и «undefined» нет.
- 6 туров + 9 направлений; фильтр направлений работает (Круизы → 1 карточка).
- Форма: поля dest/from/date/ad/ch, без персональных данных, переход в Telegram; не отправлялась.
- 390 px (iframe): горизонтальной прокрутки нет, бургер-меню, 17 изображений без ошибок.

## Не проверено
- Сам деплой загрузкой (изменений не было).
- scripts/check-tours.test.mjs и api/test/claude-handoff.test.mjs из ветки в песочнице не запускались.
- Изменения утренней сессии (28b378c и т. д.) этим запуском не проверялись.

## Откат
Cloudflare → Workers & Pages → iklimatravel-site → Deployments → предыдущая версия → Rollback. tours.json — прежний файл из Git/IklimaSite → New deployment.
