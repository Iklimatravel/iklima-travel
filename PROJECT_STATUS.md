# Новый визуал — 29.12.2026 (Claude), публикация согласована владельцем

Ветка claude/premium-design от gpt-dev@b268432. Владелец подтвердил публикацию 29.12.2026, влито в gpt-dev. Откат: git revert -m 1 этого merge либо возврат к версии 8749039 (кроме tours.json). Проверено: сборка, 82 теста из 83 (тест 55 про закрытый приём заявок падал и до изменений), RU/UZ/EN, 1440 и 390 px, поиск, фильтры, выбор тура, проверка формы. Не проверено: реальная отправка заявки, Safari. Следующий шаг: проверить живой сайт и контрольную заявку; фото отелей.

# Страницы отелей — 09.12.2026 (Claude)

Ветка claude/site-v2. Нужны от владельца: секрет GEMINI_API_KEY в GitHub, merge PR #3 (расписание в main), согласие на выкладку страниц отелей в gpt-dev. После первого ночного запуска проверить коммит «hotels: автозаполнение» в gpt-dev и 2–3 страницы против источников (поле src).

# Сайт v2 — 09.12.2026 (Claude) — ОПУБЛИКОВАНО в gpt-dev 01:17 (4fe7351), живой сайт проверен

Ветка claude/site-v2 от gpt-dev@7218b12. Изменены source/template.html, index.html (сборка), build.mjs, sitemap.xml. tours.json и его схема не тронуты. В gpt-dev (= production, автодеплой ~3 мин) НЕ влито — ждёт согласования владельца. Влить: fast-forward/merge claude/site-v2 → gpt-dev без force. Подробности — CHANGELOG.md.

## Подтверждено после сохранения в GitHub

Код gpt-dev@0e9bd1ee08f8a2c49036cf80a09a7fde4fe3cab2 скачан обратно: все runtime/тесты/шаблон/каталог/конфигурации совпали с локальной проверенной версией. На скачанном снимке: 81/81 тест, исходные воспроизведения 0/6, сборка OK. [Результаты проверки](https://github.com/Iklimatravel/iklima-travel/blob/8001836cda9f11b6d18e18976e5ab94f7980e91a/docs/GPT_VERIFICATION_2026-11-28.md); [хеши исходников](https://github.com/Iklimatravel/iklima-travel/blob/9994fe9e3ab9599089a911c007119b49b49232bd/docs/GPT_SOURCE_HASHES.json). Включение production/заявок этим не разрешается.

# Продолжение GPT после лимита Claude — 28.11.2026

База: claude-dev@ad91ee1b95ddae098fee953bf8e85371f3bfa590. Перед началом в GitHub проверены обе ветки: claude-dev — ad91ee1, gpt-dev — b3f8fbdf457de6ec72fb2635d50ba434e374645d. Передачи обеих веток прочитаны. В терминале GitHub недоступен (Could not resolve host); локальная история начинается со снимка проверенного архива и не выдаётся за историю origin. Чужая старая папка с незавершёнными изменениями сохранена.

## Исправлено

- R1/P2: Telegram retry_after не сокращается до часа; record.next рассчитывается после сетевого ожидания. При ответе с задержкой 5 секунд и retry_after=120 фактический повтор — через 121 секунду после ответа; при 7200 — через 7201 секунду. Если ожидание длиннее TTL, запись удаляется по сроку хранения без преждевременной повторной отправки.
- R2/P2: readiness, приём и отправка используют эффективный список managerChats. Пустой список/ошибка необязательного KV отклоняет новый приём (503). Если получатели стали недоступны после приёма, запись остаётся ожидающей, не расходует бюджет отправок и возобновляется после восстановления, в пределах прежнего TTL. Статус awaiting_recipients сохраняется. Неоднозначные сетевые отправки по-прежнему не повторяются вслепую.
- R3/P2: корректный ISO dep задаёт контекст года для текста без года, включая 29 февраля. Невозможные дни и явные противоречия годов по-прежнему отклоняются.
- В общий сценарий добавлен api/test/third-review.test.mjs: 12 независимых проверок, включая 30 циклов отсутствия получателей с пересозданием объекта, восстановление и истечение TTL. Дизайн, фотографии, цены, tours.json, флаги и конфигурации развёртывания не менялись.

## Проверки

- node --run test — 81/81, exit 0 (тот же scripts.test, что npm test; npm отсутствует в среде).
- node api/test/audit-review.repro.mjs — 0/6 дефектов, exit 0.
- Новый внешний adversarial.repro.mjs из предыдущего аудита — 9/9 PASS.
- Прежний внешний набор с двумя исправленными моделями времени — 14/14 PASS.
- node build.mjs — OK, шесть статических файлов. index.html и site-assets.json не изменены относительно ad91ee1.
- Реальные сервисы не вызывались; все API-тесты используют синтетические данные и подменённую сеть.
- Попытка браузерной проверки локального HTTP-предпросмотра на ноутбуке и во встроенном браузере завершилась ERR_CONNECTION_TIMED_OUT. RU/UZ/EN и мобильная вёрстка в этом проходе НЕ подтверждены; сообщения Claude о прежних проверках не считаются новой независимой проверкой.

## Следующее

Передача в gpt-dev выполняется через GitHub UI с сохранением изменений Claude и истории gpt-dev, без force push. После записи нужен обратный архив конкретного SHA и сверка с локальным проверенным источником. На момент создания этого отчёта обратная сверка ещё не выполнена; её результат фиксируется отдельно.

API/DO/Turnstile/реальная доставка и новая мобильная версия остаются отдельными непроведёнными проверками. Продвижение в main и production, включение флагов, заявок, менеджеров, email/CRM/аналитики не выполнялись. Платные услуги не подключались. Правовая проверка не завершена.

Следующий разработчик начинает с финального коммита gpt-dev и этой передачи; не использует исторические WIP ZIP как свежий код. Исторические передачи обеих веток сохранены ниже в docs/HANDOFF_NEXT.md.

## History

Previous full Claude/GPT project status is preserved in [docs/CLAUDE_STATUS_ad91ee1.md](docs/CLAUDE_STATUS_ad91ee1.md). Earlier GPT audit remains in docs/AUDIT_2026-11-28.md. SOURCE_MANIFEST.json retains the historical gpt-dev b3f8fbd record; current checked file hashes are in docs/GPT_SOURCE_HASHES.json.

## Фото отелей: 7 отелей без фото (2026-12-23, claude/hotels-photos)
- Добавлены фото (2–4 на отель) для: Desert Rose Hurghada, LTI Akassia, Liberty Hotels Lara, Calista Luxury, Port River Hotel & Spa, Royal Dragon, Ali Pasha El Gouna. Источник: официальные сайты отелей. Отбор визуальный.
- Ali Pasha: только 2 фото (больше не найдено). Calista: кадр с текстом «Yenilenen...» исключён.
- Не исправлено: 7 отелей всё ещё без фото (Novotel Dubai Al Barsha, Movenpick Sharm el-Sheikh, Movenpick Spa El Gouna, Saturn Palace, Spice Hotel & Spa, Ali Bey Resort Sorgun, Rixos Premium Belek). Официальные сайты для Movenpick/Accor отдают фото через JavaScript, Ali Bey и Rixos Premium дают смешанные фото других отелей сети.
- Не исправлено: 32 группы одинаковых фото у разных отелей (сети The Three Corners, Rixos Sungate/Park Belek, Papillon, Cleopatra, Kamelya и др.) и подозрительные фото по направлению (Rixos Park Belek, Sugar Beach, La Pirogue).
- Не проверено: сборка страниц /hotels/, визуальный вид на сайте.

## Фото отелей — статус (23.12.2026, Claude)
- Готово: Spice Hotel & Spa — 4 фото с официального сайта spice.com.tr (PR #12, слит в gpt-dev).
- Осталось без фото: Novotel Dubai Al Barsha, Movenpick Sharm el-Sheikh, Movenpick Spa El Gouna (Accor CDN не отдаёт галерею), Saturn Palace (прямая загрузка отдаёт HTML вместо изображений), Ali Bey Resort Sorgun, Rixos Premium Belek.
- Осталось исправить: 32 группы одинаковых фото у разных отелей; подозрительные фото не того направления: rixos-park-belek (4-е фото), sugar-beach-mauritius, la-pirogue-mauritius, stella-di-mare-dubai (1-е фото).
- Следующий шаг: получать фото через Chrome, сверять визуально по контактному листу, затем PR в gpt-dev.
