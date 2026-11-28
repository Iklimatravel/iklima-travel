# IKLIMA TRAVEL — integration IDs (public, not secrets)

Recorded 2026-11-28 07:30 Tashkent by Claude, with the owner present.

| Service | Value | Notes |
|---|---|---|
| GA4 property | iklimatravel.uz (account 417584245, property 566107651) | already existed; no duplicate created |
| GA4 web stream | "IKLIMA TRAVEL сайт", stream id 16432539390 | URL https://iklimatravel.uz |
| GA4 Measurement ID | **G-JTN9W5DG81** | goes into `SITE.ga4`; load only after consent |
| Meta Pixel / dataset | "IKLIMA TRAVEL сайт", ID **1951415452504847** | business portfolio IKLIMATRAVEL (4017766168542410); Conversions API auto-connect left OFF |
| Telegram bot | **@iklimatzbot** | created by owner via BotFather |
| Cloudflare secret | `TG_BOT_TOKEN` on Worker `iklimatravel` (production) | pasted by owner; shows "Value encrypted"; never in git |
| Search Console | pending | needs zone iklimatravel.uz active (cctld.uz moderation, Mon 30.11 earliest); verify via DNS TXT in Cloudflare |

Still to do: Turnstile widget, manager chat registration (`/start <SETUP_CODE>` to @iklimatzbot after API deploy),
remaining secrets (TURNSTILE_SECRET, DEDUP_SECRET, TG_WEBHOOK_SECRET, SETUP_SECRET/SETUP_CODE).
API stays disabled in production (LEADS_ENABLED / DATA_PROCESSING_APPROVED = false) until legal review, ChatGPT audit and owner approval.
