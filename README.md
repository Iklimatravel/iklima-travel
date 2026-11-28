# IKLIMA TRAVEL — черновик GPT

Существующий сайт: https://iklimatravel-site.iklimatravel.workers.dev . Основной домен: https://iklimatravel.uz . Этот черновик не опубликован.

Прочитать AGENTS.md, PROJECT_STATUS.md и GPT_DELIVERY.md. Claude продолжает в claude-dev, ChatGPT проверяет результат; main и production — после проверки и одобрения владельца.

## Сборка и тесты

Node.js 22+; для локальной сборки и тестов зависимости не требуются:

```sh
node build.mjs
node --test api/test/regression.test.mjs
```

source/template.html — исходный шаблон, site-assets.json — сохранённые встроенные изображения и фото. build.mjs формирует index.html и шесть статических файлов в dist/. source/build.py — переносимая обёртка этой же сборки. Каталог tours.json остаётся отдельным файлом. Дизайн и фотографии не переписывались.

api/src/worker.js и delivery-queue.js — неопубликованный серверный черновик. api/test/regression.test.mjs — 29 проверок с подменой внешних сервисов; api/test/test.mjs — обёртка того же набора, а не ещё один независимый тест. Реальные сервисы и мобильная версия нового черновика требуют отдельной проверки.

## Cloudflare

wrangler.jsonc — существующий статический iklimatravel-site. wrangler.api.jsonc — подготовленная конфигурация существующего iklimatravel с Durable Object LEAD_COORDINATOR; миграция не запускалась. Не применять конфигурацию вслепую: сверить текущие bindings/secrets/версии. Приём закрыт LEADS_ENABLED=false и DATA_PROCESSING_APPROVED=false. Email-мост и setup также выключены.

Связь Cloudflare с main уже настроена, Disable builds включён. GitHub-коммит сам по себе не является публикацией. Не включать автопубликацию всего черновика ради обновления tours.json. Сначала проверить механизм каталога, публикацию и откат; получить одобрение владельца.

## Интеграции

INTEGRATIONS.md — контракты и условия включения. LEGAL_REVIEW.md и privacy.html — проект правовой проверки и политики, не доказательство допустимости конкретной архитектуры. Нужен интерфейс согласия на аналитику; IDs и API в клиентском SITE по умолчанию пустые. generate_lead — подтверждённый сервером приём, переход в Telegram — click_telegram.

Реальные секреты вводить только в Cloudflare Secrets. .dev.vars.example содержит только имена и пустые значения. Данные клиентов в Git не хранить. Существующую CRM не заменять. HANDOFF.md — историческое описание исходной работы Claude, его ранние предположения не считать текущей проверкой.