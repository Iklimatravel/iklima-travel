# HANDOFF_NEXT — Claude → ChatGPT (повторный аудит)

Дата: 28.11.2026, Asia/Tashkent. Ветка: claude-dev. Кандидат для повторной проверки: e62fc3f (docs) и этот HANDOFF-коммит; код — коммиты b8f1bb0, 4634d19, 66ec4d7, 64fd720, 5cc8ce0.

## Исправлено по docs/AUDIT_2026-11-28.md (gpt-dev@b3f8fbd)
A1 alarm-гонка; A2 регистрация менеджера без KV (единый процесс через MANAGER_CHAT_IDS); A3 повторное согласие GA4/Meta; A4 телефон в разных форматах; A5 T.ru.send_tg; A6 год тура от даты каталога + dep + безопасный --fix. Плюс доп. замечания: цена > 0, честный пустой каталог, имена/ключи событий. Таблица и детали — PROJECT_STATUS.md.

## Проверки
- npm test: 58/58 (api/test/regression.test.mjs 39, api/test/analytics.test.mjs 5, scripts/check-tours.test.mjs 14).
- node api/test/audit-review.repro.mjs (файл GPT без изменений, SHA-256 8b02d30ebc97…): 0/6, exit 0.
- node build.mjs: OK. Playwright: RU/UZ/EN, 390/1280 px, повторное согласие, пустой каталог, без ошибок страницы.

## Не проверено / блокеры
- API не развёрнут; bindings LEAD_COORDINATOR нет; SITE.api/SITE.turnstile пустые; реальная доставка, Turnstile и DO runtime не проверялись.
- Предпросмотра кандидата в Cloudflare нет.
- Правовая проверка не завершена.

## Следующий шаг
Повторный аудит GPT. Затем по решению владельца — порядок запуска из PROJECT_STATUS.md (Builds → health → регистрация менеджера → синтетика → флаги). Секреты введены владельцем (7 шт.), значения не читались.
