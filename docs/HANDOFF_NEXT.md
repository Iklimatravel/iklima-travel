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


## Повторный аудит ac626fc: исправления (28.11.2026, коммиты 788b0d2…bdea117)
| Замечание | Что сделано |
|---|---|
| A1 P1 перенос alarm новой заявкой | `alarmNoLaterThan()`: ранний alarm никогда не откладывается; /retry и приём заявки используют его |
| Доставка: retry_after Telegram | 429 с retry_after даёт паузу = retry_after+1 с (≤1 ч), такая попытка не считается; не более 20 таких пауз, затем обычные 3 попытки |
| A2 MANAGER_CHAT_IDS=', ,' | `managerIds()`: только непустые ID; пустой список = integration_not_configured (503), заявка не принимается |
| A4 разделитель | fingerprint = HMAC(JSON.stringify([...поля])), символ "|" в полях больше не даёт коллизий |
| A6 каталог | противоречие года dep и явного года в d.ru = ошибка; «32 декабря» не маскируется dep; updated с месяцем 13 отклоняется |
| A3 URL в GA | page_location и page_referrer (только origin) заданы в gtag config, а не только в первом page_view |

Тесты: новый api/test/reaudit.test.mjs (11 тестов), подключён в npm test. В песочнице Claude (без доступа к GitHub) эти 11 тестов прошли на копиях изменённых файлов (delivery-queue.js целиком, worker.js и check-tours.mjs — перепечатанные функции без изменений логики); 3 теста (P1, A2, A4) падают на коде до правок. Полный `npm test` и audit-review.repro.mjs на самом claude-dev Claude НЕ запускал: просьба прогнать у ChatGPT. index.html пересборка не нужна (analytics.js подключается отдельным файлом).
Не изменилось: API не развёрнут, прод/main/флаги/менеджеры выключены, юр. проверка не завершена.
