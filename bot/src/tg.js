import { hmac, hex } from './util.js';

/** Ответ Telegram: {ok} | {ok:false, code, retryAfter, uncertain}. uncertain = неизвестно, дошло ли сообщение. */
export async function tg(env, method, body, ms = 8000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: c.signal
    });
    const j = await r.json().catch(() => null);
    if (j?.ok) return { ok: true, result: j.result };
    return { ok: false, code: r.status, retryAfter: Number(j?.parameters?.retry_after) || 0, uncertain: r.status >= 500 || !j };
  } catch { return { ok: false, code: 0, retryAfter: 0, uncertain: true }; }
  finally { clearTimeout(t); }
}
export const say = (chat_id, text, extra = {}) => ({ method: 'sendMessage', body: { chat_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra } });
export const kb = rows => ({ reply_markup: { inline_keyboard: rows } });
export const btn = (text, callback_data) => ({ text, callback_data });
export const chunk = (a, n) => a.reduce((r, x, i) => (i % n ? r[r.length - 1].push(x) : r.push([x]), r), []);

/** Секрет webhook выводится из токена, поэтому вводить второй секрет не нужно. */
export const webhookSecret = async env => hex(await hmac(env.TG_BOT_TOKEN, 'webhook-secret-v1'));
