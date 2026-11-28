# Интеграции — подготовлено, не опубликовано

## Существующие ресурсы

Сайт: Worker iklimatravel-site, только static assets. API планируется на существующем Worker iklimatravel. Не создавать дубликаты и не удалять существующие проекты.

main — стабильный сайт, build `node build.mjs`, конфигурация wrangler.jsonc. API draft — `wrangler.api.jsonc`, экспорт LeadCoordinator использует SQLite Durable Objects. На Free этот тип поддерживается; перед активацией проверить действующий тариф/лимиты. Не переводить аккаунт на платный тариф.

## Безопасный порядок включения

1. Подтвердить активацию зоны, DNS и сертификаты. Root/www уже привязаны к site Worker; на проверке зона pending.
2. GitHub Builds подключать к существующему site Worker и main. Сначала загрузка версии без production-трафика. Не выбирать gpt-dev как production и не публиковать WIP-архив.
3. Перед API-публикацией проверить diff, 29 регрессионных тестов, настоящий Workers runtime и rollback. Конфигурация API содержит миграцию; её нельзя считать проведённой локальными тестами.
4. Создать служебного Telegram-бота, получить его имя, разрешённые manager chat IDs и ключ. Реальные секреты вводить только в Cloudflare Secrets: TG_BOT_TOKEN, TURNSTILE_SECRET, DEDUP_SECRET, MANAGER_CHAT_IDS. Для необязательного webhook setup также TG_WEBHOOK_SECRET, SETUP_SECRET, SETUP_CODE; setup выключен по умолчанию и выполняется POST с Authorization, а не URL с секретом.
5. Создать бесплатный Turnstile widget для разрешённых доменов. Публичный sitekey — в SITE.turnstile. Secret — в API Worker. action='lead'; сервер сверяет success, hostname и action. SITE.api — проверенный адрес API, без догадок.
6. Закончить LEGAL_REVIEW.md. Только после подтверждения архитектуры и согласования включать LEADS_ENABLED/DATA_PROCESSING_APPROVED. Проверить вымышленную заявку, уведомление, дубли и отказ одного сервиса.

## CRM Claude — внешний API отсутствует

Адрес из передачи: https://claude.ai/artifact/S4Aq5pSN74jFsu9s155xhk . Существующая база не заменяется. Публичный API не придумывается.

Код email-моста сохранён из работы Claude и ограничен получателем iklimatravel@gmail.com. SEND_EMAIL и адрес отправителя @iklimatravel.uz пока не настроены. EMAIL_BRIDGE_APPROVED=false. До включения проверить доступность отправки в бесплатном плане, подтверждение адреса и SPF/DKIM. Оплачиваемую почтовую услугу не активировать.

Формат письма: тема [IKLIMA LEAD] <id>; тело начинается IKLIMA_LEAD_JSON, затем JSON. Содержит id, created_at, name, phone, handle, dest, dates, departure, people, budget, wish, tour, source, utm, lang, consent/policy_version. Query-параметры и fragment страницы/referrer исключены.

Для будущей задачи Claude: искать только эти письма; проверять id в существующей CRM; новый id вносить один раз; повтор игнорировать; после сохранения прочитать запись и сверить id/поля; только затем отмечать письмо как импортированное. Ошибки и неоднозначный результат оставлять на сверку. Не создавать новую CRM. Эта задача сейчас НЕ создана и НЕ проверена. Статус awaiting_crm_import означает только принятие письма почтовым сервисом.

Еженедельный бэкап CRM в Google Drive не подтверждён. До настройки проверить существующее расписание Claude, чтобы не создать дубликат.

## Аналитика и Search Console

В SITE.ga4 и SITE.pixel нет значений. analytics.js допускает только нужные события и ограниченный набор параметров; контакты/свободные поля не передаются. По умолчанию согласие=false. Включение ID без интерфейса opt-in недостаточно: перед запуском добавить и согласовать его. Просмотреть фактические сетевые запросы, включая автоматически добавленные поставщиком URL.

generate_lead — только серверный receipt, один раз на receipt в сессии. click_telegram/click_phone — клики, а не заявки. search_tour не утверждает наличие мест или соответствие опубликованной цены конкретной семье.

Google Search Console: после активации домена создать Domain property и внести выданный Google TXT-токен в DNS; не придумывать значение. Проверить https, www→root, canonical, sitemap и robots. Отдельная серверная SEO-разметка языковых URL пока не реализована.
