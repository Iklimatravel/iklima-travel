import { DeliveryQueue } from './delivery-queue.js';
// IKLIMA TRAVEL — обработчик заявок (Cloudflare Worker)
// Секреты (Cloudflare → Worker → Settings → Variables and Secrets, тип Secret):
//   TG_BOT_TOKEN      — токен Telegram-бота от @BotFather
//   TURNSTILE_SECRET  — секретный ключ Cloudflare Turnstile
// Переменные (тип Text):
//   ALLOWED_ORIGINS   — сайты, которым можно отправлять заявки, через запятую
//   SETUP_CODE        — код привязки менеджеров: в боте написать /start <код>
// Привязки: LEAD_COORDINATOR (Durable Object). Список менеджеров = MANAGER_CHAT_IDS (Secret), KV не нужен;
// LEADS (KV) — необязательно, только для /stop без правки секрета. Необязательно: SEND_EMAIL (send_email) + LEAD_EMAIL_TO.
// Cron: каждые 10 минут — повторная отправка заявок, не дошедших до Telegram.

const MAX = { name: 80, phone: 32, handle: 64, dest: 80, dates: 80, people: 120, budget: 60, wish: 1000, tour: 300, source: 60, utm: 120, page: 300, referrer:300, departure:80 };
// Queue retention and deduplication windows live in delivery-queue.js.

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      if (url.pathname === '/api/lead' && request.method === 'POST') return await handleLead(request, env, ctx, cors);
      if (url.pathname === '/api/health' && request.method === 'GET') return json(await health(env), 200, cors);
      if (url.pathname === '/api/setup') return request.method === 'POST' ? json(await setup(url, env, request), 200, cors) : json({ok:false,error:'method_not_allowed'},405,cors);
      if (url.pathname === '/api/tg-webhook' && request.method === 'POST') return await tgWebhook(request, env);
      return json({ ok: false, error: 'not_found' }, 404, cors);
    } catch (e) {
      console.error('api_failure');
      return json({ ok: false, error: 'server_error' }, 500, cors);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(retryPending(env));
  }
};

/* ---------- заявка ---------- */
async function handleLead(request, env, ctx, cors) {
  if (env.LEADS_ENABLED !== 'true' || env.DATA_PROCESSING_APPROVED !== 'true') return json({ok:false,error:'intake_disabled'},503,cors);
  if (!env.LEAD_COORDINATOR || !env.DEDUP_SECRET) return json({ok:false,error:'storage_not_configured'},503,cors);
  if (!env.TG_BOT_TOKEN || !env.TURNSTILE_SECRET || !(await managerChats(env)).length) return json({ok:false,error:'integration_not_configured'},503,cors);
  const origin = request.headers.get('Origin') || '';
  if (!originAllowed(origin, env)) return json({ ok: false, error: 'origin_not_allowed' }, 403, cors);
  if ((request.headers.get('Content-Type') || '').indexOf('application/json') !== 0) return json({ ok: false, error: 'bad_content_type' }, 415, cors);
  let raw; try { raw = await boundedBody(request, 16000); } catch { return json({ok:false,error:'too_large'},413,cors); }
  let body; try { body = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad_json' }, 400, cors); }

  // ловушка для ботов: скрытое поле должно быть пустым
  if (!body || typeof body !== 'object' || Array.isArray(body) || !/^[A-Za-z0-9_-]{16,64}$/.test(body.request_id || '')) return json({ok:false,error:'request_id_invalid'},422,cors);
  if (body.website) return json({ ok: false, error: 'spam_rejected' }, 400, cors);
  for (const key of ['name','phone','handle','dest','dates','people','budget','wish','tour','source','page','referrer','departure']) {
    if (body[key] != null && typeof body[key] !== 'string') return json({ok:false,error:'field_invalid'},422,cors);
    if (typeof body[key] === 'string' && body[key].length > MAX[key]) return json({ok:false,error:'field_too_long'},422,cors);
  }
  if (body.policy_version !== '2026-11-28-draft') return json({ok:false,error:'policy_version_required'},422,cors);

  const lead = clean(body);
  const err = validate(lead);
  if (err) return json({ ok: false, error: err }, 422, cors);

  if (!env.TURNSTILE_SECRET) return json({ ok: false, error: 'turnstile_not_configured' }, 503, cors);
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const ts = await verifyTurnstile(String(body.turnstile || ''), ip, lead.request_id, env, new URL(origin).hostname);
  if (!ts.success) return json({ ok: false, error: 'captcha_failed' }, 403, cors);

  const canonical={...lead,phone:phoneKey(lead.phone)}; delete canonical.request_id;
  const contentHash=await keyedHash(env.DEDUP_SECRET,JSON.stringify(canonical));
  const fingerprint=await keyedHash(env.DEDUP_SECRET,JSON.stringify([phoneKey(lead.phone),norm(lead.dest),norm(lead.dates),norm(lead.tour),norm(lead.people),norm(lead.budget),norm(lead.wish),norm(lead.departure)]));
  const stub=env.LEAD_COORDINATOR.get(env.LEAD_COORDINATOR.idFromName('iklima-leads-v1'));
  const response=await stub.fetch(new Request('https://internal/accept',{method:'POST',body:JSON.stringify({lead,fingerprint,contentHash})}));
  return new Response(response.body,{status:response.status,headers:{...cors,'Content-Type':'application/json; charset=utf-8'}});
}

function clean(b) {
  const s = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
  const utm = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) { const v = s(b.utm && b.utm[k], MAX.utm); if (v) utm[k] = v; }
  return {
    request_id: s(b.request_id, 64).replace(/[^A-Za-z0-9_-]/g, '') || newId(),
    name: s(b.name, MAX.name), phone: s(b.phone, MAX.phone), handle: s(b.handle, MAX.handle),
    dest: s(b.dest, MAX.dest), dates: s(b.dates, MAX.dates), people: s(b.people, MAX.people),
    budget: s(b.budget, MAX.budget), wish: s(b.wish, MAX.wish), tour: s(b.tour, MAX.tour), departure:s(b.departure,MAX.departure),
    source: s(b.source, MAX.source) || 'Сайт', utm, page: safePage(b.page), lang: ['ru','uz','en'].includes(b.lang) ? b.lang : 'ru',
    referrer: safePage(b.referrer), consent: b.consent === true, policy_version: '2026-11-28-draft'
  };
}
function validate(l) {
  if (!l.name) return 'name_required';
  const digits = l.phone.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return 'phone_invalid';
  if (!l.consent) return 'consent_required';
  return '';
}

/* ---------- Turnstile (обязательная серверная проверка) ---------- */
async function verifyTurnstile(token, ip, idem, env, hostname) {
  if (!token || token.length>2048) return { success: false };
  try {
    const fd = new FormData();
    fd.append('secret', env.TURNSTILE_SECRET);
    fd.append('response', token);
    // remoteip is optional; avoid sending an extra identifier.
    fd.append('idempotency_key', crypto.randomUUID());
    const r = await fetchT('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd }, 8000);
    const j = await r.json();
    return { success: r.ok && j.success === true && j.hostname === hostname && j.action === 'lead', codes: j['error-codes'] };
  } catch (e) { console.error('turnstile_unavailable'); return { success: false }; }
}

/* ---------- Telegram ---------- */
// Non-empty trimmed IDs only: MANAGER_CHAT_IDS=', ,' means no recipients, not "configured".
function managerIds(env) { return [...new Set(String(env.MANAGER_CHAT_IDS||'').split(',').map(x=>x.trim()).filter(Boolean))]; }
async function managerChats(env) {
  let fromKv = null;
  if (env.LEADS) { try { fromKv=await env.LEADS.get('cfg:chats'); } catch { return []; } }
  const allowed=managerIds(env);
  return [...new Set((fromKv === null ? allowed : fromKv.split(',').map(x=>x.trim())).filter(id=>allowed.includes(id)))];
}
async function notifyTelegram(lead, env, persist=async()=>{}) {
  if (!env.TG_BOT_TOKEN) return {ok:false,deferred:true};
  const chats=await managerChats(env); const states=lead.status.chats ||= {}; let retry=false,retryAfter=0;
  // No request was sent: keep a previously accepted lead pending until recipients recover or TTL expires.
  if (!chats.length) return {ok:false,deferred:true};
  for(const chat of chats){
    const prior=states[chat];
    if(prior?.state==='sending'){states[chat]={...prior,state:'uncertain'};await persist();continue;}
    if(prior && !['retry','pending'].includes(prior.state))continue;
    states[chat]={state:'sending'};await persist();
    try{
      const r=await fetchT('https://api.telegram.org/bot'+env.TG_BOT_TOKEN+'/sendMessage',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id:chat,text:leadText(lead),parse_mode:'HTML',disable_web_page_preview:true})},8000);
      const j=await r.json().catch(()=>null);
      if(r.ok&&j?.ok)states[chat]={state:'sent'};
      else if(r.status===429&&j?.ok===false){
        states[chat]={state:'retry'};retry=true;
        const seconds=Number(j?.parameters?.retry_after);
        if(Number.isFinite(seconds)&&seconds>0)retryAfter=Math.max(retryAfter,seconds);
      }
      else states[chat]={state:r.status>=500||!j?'uncertain':'failed'};
    }catch{states[chat]={state:'uncertain'};}
    await persist();
  }
  return {ok:chats.length>0&&chats.every(id=>states[id]?.state==='sent'),retry,retryAfter};
}

function leadText(l) {
  const e = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const tel = l.phone.replace(/[^\d+]/g, '');
  const rows = [
    `🆕 <b>Заявка с сайта</b> · ${e(l.id)}`,
    `👤 ${e(l.name)}`,
    `📞 <a href="tel:${e(tel)}">${e(l.phone)}</a>`,
    l.handle && `💬 ${e(l.handle)}`,
    l.tour && `🏝 Тур: ${e(l.tour)}`,
    l.dest && `📍 Направление: ${e(l.dest)}`,
    l.dates && `📅 Даты: ${e(l.dates)}`,
    l.departure && `🛫 Город вылета: ${e(l.departure)}`,
    l.people && `👨‍👩‍👧 Туристы: ${e(l.people)}`,
    l.budget && `💰 Бюджет: ${e(l.budget)}`,
    l.wish && `📝 ${e(l.wish)}`,
    `🔗 Источник: ${e(l.source)}${Object.keys(l.utm).length ? ' · ' + e(Object.entries(l.utm).map(([k, v]) => k.replace('utm_', '') + '=' + v).join(', ')) : ''}`,
    l.referrer && `↩️ ${e(l.referrer)}`,
    `🕒 ${e(new Date(l.created_at).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' }))} · ${e(l.lang || 'ru')}`
  ];
  return rows.filter(Boolean).join('\n');
}

/* ---------- email (для импорта в CRM; включается после настройки Email Routing) ---------- */
async function notifyEmail(lead, env) {
  if (env.EMAIL_BRIDGE_APPROVED !== 'true' || !env.SEND_EMAIL || !env.LEAD_EMAIL_TO || !env.LEAD_EMAIL_FROM) return { ok: false, error: 'email_not_configured' };
  if (env.LEAD_EMAIL_TO !== 'iklimatravel@gmail.com' || !/^[A-Za-z0-9._+-]+@iklimatravel\.uz$/.test(env.LEAD_EMAIL_FROM)) return {ok:false,error:'email_destination_invalid'};
  try {
    const body = 'IKLIMA_LEAD_JSON\n' + JSON.stringify(lead, null, 1);
    const raw = [
      `From: IKLIMA site <${env.LEAD_EMAIL_FROM}>`, `To: ${env.LEAD_EMAIL_TO}`,
      `Subject: [IKLIMA LEAD] ${lead.id}`.replace(/[\r\n]/g, ' '),
      `Message-ID: <${lead.id}@iklimatravel.uz>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', body
    ].join('\r\n');
    const { EmailMessage } = await import('cloudflare:email');
    await env.SEND_EMAIL.send(new EmailMessage(env.LEAD_EMAIL_FROM, env.LEAD_EMAIL_TO, raw));
    return { ok: true };
  } catch (e) { console.error('email_ack_unknown'); return { ok: false }; }
}

/* ---------- повтор при недоступности Telegram (cron) ---------- */
async function retryPending(env) {
  if(!env.LEAD_COORDINATOR||env.LEADS_ENABLED!=='true'||env.DATA_PROCESSING_APPROVED!=='true')return;
  const stub=env.LEAD_COORDINATOR.get(env.LEAD_COORDINATOR.idFromName('iklima-leads-v1'));
  await stub.fetch(new Request('https://internal/retry',{method:'POST'}));
}

/* ---------- привязка менеджеров к боту ---------- */
async function webhookSecret(env) { return env.TG_WEBHOOK_SECRET || ''; }
async function setup(url, env, request) {
  if (env.SETUP_ENABLED !== 'true' || !env.SETUP_SECRET || !env.TG_WEBHOOK_SECRET || request.headers.get('Authorization') !== 'Bearer ' + env.SETUP_SECRET) return { ok: false, error: 'bad_code' };
  if (!env.TG_BOT_TOKEN) return { ok: false, error: 'tg_not_configured' };
  const hook = `${url.origin}/api/tg-webhook`;
  const r = await fetchT(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/setWebhook`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: hook, secret_token: await webhookSecret(env), allowed_updates: ['message'] })
  }, 8000);
  const j = await r.json().catch(() => ({}));
  return { ok: !!j.ok, webhook: hook, telegram: j.description || '' };
}
async function tgWebhook(request, env) {
  if (!env.TG_BOT_TOKEN || !env.TG_WEBHOOK_SECRET || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await webhookSecret(env)) return new Response('forbidden', { status: 403 });
  const upd = await request.json().catch(() => ({}));
  const m = upd.message; if (!m || !m.chat) return new Response('ok');
  const text = String(m.text || '').trim();
  const chat = String(m.chat.id);
  let reply = '';
  const allowed = managerIds(env);
  const isSetup = env.SETUP_ENABLED === 'true' && env.SETUP_CODE && text === '/start ' + env.SETUP_CODE;
  if (isSetup && allowed.includes(chat)) {
    // Единый процесс без KV: источник правды — MANAGER_CHAT_IDS. Этот ответ сам является
    // проверочной доставкой ботом в чат менеджера. KV (если привязан) лишь снимает прежний /stop.
    if (env.LEADS) { const chats = new Set(await managerChats(env)); chats.add(chat); await env.LEADS.put('cfg:chats', [...chats].join(',')); }
    reply = '✅ Этот чат подключён. Сюда будут приходить заявки с сайта iklimatravel.uz.';
  } else if (isSetup) {
    reply = 'Код верный, но этого чата нет в списке менеджеров. Передайте владельцу ID чата: ' + chat;
  } else if (text === '/stop' && allowed.includes(chat)) {
    if (env.LEADS) { const chats = (await managerChats(env)).filter(c => c !== chat); await env.LEADS.put('cfg:chats', chats.join(',')); reply = 'Чат отключён от заявок.'; }
    else reply = 'Чтобы отключить этот чат от заявок, владелец удаляет его ID из MANAGER_CHAT_IDS в Cloudflare.';
  } else if (text.startsWith('/start')) {
    reply = 'Здравствуйте! Это служебный бот IKLIMA TRAVEL. Чтобы подобрать тур, напишите менеджеру: @iklimatravelvip';
  }
  if (reply) await fetchT(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: reply })
  }, 8000).catch(() => {});
  return new Response('ok');
}

/* ---------- служебное ---------- */
async function health(env) {
  const chats=(await managerChats(env)).length;
  const ready=env.LEADS_ENABLED==='true'&&env.DATA_PROCESSING_APPROVED==='true'&&!!(env.LEAD_COORDINATOR&&env.DEDUP_SECRET&&env.TURNSTILE_SECRET&&env.TG_BOT_TOKEN&&chats);
  return {ok:true,ready,storage:!!env.LEAD_COORDINATOR,telegram:!!env.TG_BOT_TOKEN,manager_chats:chats,turnstile:!!env.TURNSTILE_SECRET,email:env.EMAIL_BRIDGE_APPROVED==='true'&&!!(env.SEND_EMAIL&&env.LEAD_EMAIL_TO)};
}

function originAllowed(origin, env) {
  const list = String(env.ALLOWED_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
  return list.includes(origin);
}
function corsHeaders(origin, env) {
  const h = { 'Vary': 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (originAllowed(origin, env)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}
function json(obj, status, headers) { return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } }); }
async function fetchT(u, opt, ms) { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { return await fetch(u, { ...opt, signal: c.signal }); } finally { clearTimeout(t); } }
async function sha256(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
function phoneKey(s) { return String(s || '').replace(/\D/g, ''); } // +1 (202) 555-0100 == +1 202 555 0100
function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }
function newId() { const d = new Date(); const p = n => String(n).padStart(2, '0'); return `L${d.getUTCFullYear() % 100}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${crypto.randomUUID().slice(0, 8)}`; }
async function safeGet(kv, k) { try { return await kv.get(k); } catch (e) { console.error('kv_read_failed'); return null; } }
async function safePut(kv, k, v, ttl) { try { await kv.put(k, v, { expirationTtl: ttl }); } catch (e) { console.error('kv_write_failed'); } }

async function boundedBody(request,max){
 if(Number(request.headers.get('content-length'))>max)throw new Error('too_large');
 const reader=request.body?.getReader();if(!reader)return '';
 let length=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){await reader.cancel();throw new Error('too_large');}chunks.push(value);}
 const data=new Uint8Array(length);let offset=0;for(const c of chunks){data.set(c,offset);offset+=c.byteLength;}return new TextDecoder().decode(data);
}
function safePage(value){try{const u=new URL(String(value));return /^https?:$/.test(u.protocol)?u.origin+u.pathname.slice(0,200):'';}catch{return '';}}
async function keyedHash(secret,value){const enc=new TextEncoder();const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export class LeadCoordinator extends DeliveryQueue{
 constructor(ctx,env){super(ctx,env,async(lead,persist)=>{
   const tg=await notifyTelegram(lead,env,persist);lead.status.telegram=tg.ok;
   if(lead.status.emailState==='sending')lead.status.emailState='uncertain';
   if(lead.status.emailState==='pending'){
     if(env.EMAIL_BRIDGE_APPROVED!=='true'){lead.status.emailState='disabled';}
     else{lead.status.emailState='sending';await persist();const em=await notifyEmail(lead,env);lead.status.email=em.ok;lead.status.emailState=em.ok?'awaiting_crm_import':'uncertain';}
   }
   if(tg.deferred)lead.status.delivery='awaiting_recipients';
   else if(lead.status.delivery==='awaiting_recipients')delete lead.status.delivery;
   lead.status.crm=false;await persist();return tg.deferred?{defer:true}:tg.retry?(tg.retryAfter||true):false;
 });}
}
