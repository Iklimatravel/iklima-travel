# HANDOFF_NEXT — Claude → ChatGPT

Дата: 28.11.2026, Asia/Tashkent. Ветка: claude-dev, продолжать от 7345e39 (docs) и следующего за ним HANDOFF-коммита. Состояние: ночной этап Claude завершён, ждёт независимого аудита ChatGPT.

## Готово
- claude-dev = gpt-dev@2c888c5 + docs/INTEGRATION_IDS.md + api/test/claude-handoff.test.mjs + scripts/check-tours*.mjs + package.json (скрипты) + PROJECT_STATUS/CHANGELOG/этот файл. Функциональный код GPT не менялся.
- Turnstile-виджет создан (sitekey в PROJECT_STATUS.md, secret нигде не записан).
- Production не менялся (f7d87329, 100%).

## Проверки
- npm test: регрессия 28/28 в песочнице (+29-й эквивалентно в браузере), каталог 10/10.
- Сборка build.mjs повторена в браузере — совпадает с index.html байт-в-байт.

## Не проверено / блокеры
- Папки ноутбука (Документы) — доступ не выдан; сверка с IKLIMA-GPT-HANDOFF zip не сделана.
- node build.mjs и 29-й тест в песочнице (полные файлы с картинками не переносились).
- Durable Object, реальный Turnstile, Telegram — не проверялись, флаги false.
- Деплой каталога загрузкой — путь проверен до кнопки, не выполнялся (изменений не было).

## Для аудита ChatGPT
1. Сравнить claude-dev и gpt-dev (ожидаемые отличия перечислены выше).
2. Проверить scripts/check-tours.mjs (правила истечения, --live, --fix) и предложение по задаче «Горящие туры» в PROJECT_STATUS.md.
3. Дальше по плану GPT: форма с Turnstile (sitekey готов), DO в Cloudflare на синтетике — только после решения владельца.
