# IKLIMA TRAVEL

Приватный репозиторий существующего сайта. Дизайн и фотографии исходного снимка сохранены.

- Основной адрес: https://iklimatravel.uz
- Опубликованный временный адрес: https://iklimatravel-site.iklimatravel.workers.dev
- Существующий Worker: iklimatravel-site
- Менеджер: https://t.me/iklimatravelvip

Начинать с [PROJECT_STATUS.md](PROJECT_STATUS.md), [AGENTS.md](AGENTS.md) и [ROADMAP.md](ROADMAP.md). Claude также читает [CLAUDE.md](CLAUDE.md).

## Ветки

main — исходный проверенный снимок действующего сайта; claude-dev — Claude; gpt-dev — ChatGPT. Функциональные изменения не публикуются автоматически. Перед работой git fetch origin, git status и сравнение веток. Изменения в main через проверку и согласование.

## Файлы и сборка

Корневой index.html — переданный готовый сайт. privacy.html, robots.txt, sitemap.xml, tours.json — его ресурсы. source/ содержит переданный шаблон и старый Python-сборщик; старый build.py использует недоступные пути Claude и в текущем виде не работает.

Для упаковки существующей стабильной страницы без её изменения:

```sh
node build.mjs
```

Результат — dist/. Установка зависимостей для этой сборки не нужна. wrangler.jsonc описывает существующий Worker со статическими ресурсами dist/. Настройки облачного Worker ещё нужно сравнить до подключения: не заменять неизвестный серверный код.

## Cloudflare GitHub Builds — подготовка

После авторизации открыть именно существующий iklimatravel-site → Settings → Builds. Сначала проверить его текущие bindings, routes, код, secrets, тариф и deployment history. Подключить только этот приватный репозиторий и ветку main. Build command: `node build.mjs`. Для первой проверки использовать загрузку версии `npx wrangler versions upload`, без перевода production-трафика. Не включать production-автопубликацию и не выполнять `wrangler deploy` без согласования.

После проверки версии, домена, всех языков и отката владелец согласовывает публикацию. Не создавать второй сайт вместо существующего.

## Данные и секреты

Никаких данных клиентов и ключей в Git. .env/.dev.vars исключены. Реальные токены вводить в Cloudflare Secrets. Переход в Telegram не означает полученную заявку. Новая серверная обработка должна оставаться выключенной до юридической проверки и готовности существующей CRM.
