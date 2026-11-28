# IKLIMA TRAVEL — передача работы от Claude (28.11.2026, 06:20 Ташкент)

Эта папка — НЕОПУБЛИКОВАННАЯ работа второго этапа. Опубликованная сейчас версия сайта
лежит в ../ (index.html, privacy.html, tours.json, robots.txt, sitemap.xml) и в Cloudflare Worker `iklimatravel-site`.

## Состояние инфраструктуры (Cloudflare, аккаунт iklimatravel@gmail.com)
- Зона iklimatravel.uz: добавлена (Free), NS в ahost сменены на tadeo/tori.ns.cloudflare.com — статус был pending.
- Worker `iklimatravel-site` (static assets): опубликован сайт этапа 1+SEO. Домены iklimatravel.uz и www.iklimatravel.uz привязаны.
  Временный адрес: https://iklimatravel-site.iklimatravel.workers.dev
- Worker `iklimatravel` (Hello World) — НЕ удалять (решение владельца). План: использовать его как API.
- KV namespace `IKLIMA_LEADS` — создан, пустой, ни к чему не привязан.
- Turnstile — виджет НЕ создан (остановились на форме Add Widget).
- Секреты, переменные, cron, привязки — НЕ настроены.

## Что в этой папке
- site/index.html — новая форма: отправка в API (/api/lead), Turnstile, согласие, honeypot, UTM, источник,
  события view_tour, select_tour, search_tour, click_telegram, click_phone, generate_lead (только после ответа сервера ok).
  Пока API не готов (/api/health), форма работает по-старому через Telegram-ссылку (это НЕ считается заявкой).
  Настройка в <head>: window.SITE={ga4:'',pixel:'',api:'',turnstile:''}.
- site/privacy.html — политика под ЗРУ-547 с изменениями ЗРУ-1125 от 26.03.2026 (RU/UZ/EN). Требует проверки юристом.
- site/template.html + build.py — исходник index.html (build.py подставляет картинки/фото; пути внутри — из песочницы Claude, поправить).
- api/src/worker.js — обработчик заявок: POST /api/lead, GET /api/health, GET /api/setup?code=, POST /api/tg-webhook, cron-повтор.
  Секреты: TG_BOT_TOKEN, TURNSTILE_SECRET. Переменные: ALLOWED_ORIGINS, SETUP_CODE. Привязка KV: LEADS. Cron: */10 * * * *.
  Необязательно (импорт в CRM через почту): SEND_EMAIL (send_email) + LEAD_EMAIL_TO + LEAD_EMAIL_FROM.
- api/test/test.mjs — 20 тестов на моках (node api/test/test.mjs) — все прошли 28.11.2026.

## CRM
Существующая CRM — артефакт Claude «Iklima Travel CRM» (база в Anthropic). Внешнего API для записи нет.
План интеграции: Worker отправляет заявку письмом на iklimatravel@gmail.com (после активации зоны и Email Routing),
задача Claude по расписанию читает Gmail и вносит заявки в CRM (дедупликация по id заявки).

## Не сделано
Turnstile-виджет, деплой API, привязки/секреты/cron, бот @BotFather, Email Routing, GA4/Pixel ID, Search Console,
редирект www→root (Redirect Rule после активации), GitHub-репозиторий, повторная проверка после активации домена.
