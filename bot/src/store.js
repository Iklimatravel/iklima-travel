import { now, DAY, MIN, HOUR, norm, phoneKey, daytime, hmac, hex } from './util.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY, no INTEGER NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'new',
    source TEXT NOT NULL, channel TEXT NOT NULL, lang TEXT NOT NULL,
    name TEXT, phone TEXT, phone_key TEXT, tg_id TEXT, tg_username TEXT,
    dest TEXT, dates TEXT, departure TEXT, people TEXT, budget TEXT, wish TEXT, tour TEXT, tour_id TEXT,
    note TEXT, wants_manager INTEGER NOT NULL DEFAULT 0, repeat_client INTEGER NOT NULL DEFAULT 0,
    consent_at INTEGER, policy TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, remind_at INTEGER, remind_kind TEXT)`,
  `CREATE INDEX IF NOT EXISTS leads_remind ON leads(remind_at) WHERE remind_at IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS leads_status ON leads(status, created_at)`,
  `CREATE INDEX IF NOT EXISTS leads_tg ON leads(tg_id) WHERE tg_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS leads_phone ON leads(phone_key) WHERE phone_key IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS idem (key TEXT PRIMARY KEY, lead_id TEXT NOT NULL, hash TEXT, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, lead_id TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT)`,
  `CREATE INDEX IF NOT EXISTS events_lead ON events(lead_id, at)`,
  `CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY, dedup TEXT UNIQUE, lead_id TEXT, kind TEXT NOT NULL, data TEXT,
    next_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, uncertain INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS outbox_due ON outbox(next_at)`,
  `CREATE TABLE IF NOT EXISTS sessions (tg_id TEXT PRIMARY KEY, ver INTEGER NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS usage (key TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kp (lead_id TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`
];
let ready = false;
export async function ensureSchema(env) {
  if (ready) return;
  await env.DB.batch(SCHEMA.map(q => env.DB.prepare(q)));
  ready = true;
}
export const getMeta = async (env, k) => (await env.DB.prepare('SELECT v FROM meta WHERE k=?').bind(k).first())?.v ?? null;
export const setMetaQ = (env, k, v) => env.DB.prepare('INSERT INTO meta(k,v) VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2').bind(k, String(v));
export const eventQ = (env, lead, kind, data = '', at = now()) => env.DB.prepare('INSERT INTO events(lead_id,at,kind,data) VALUES(?,?,?,?)').bind(lead, at, kind, data);

export const FIELDS = ['dest', 'dates', 'departure', 'people', 'budget', 'wish', 'tour', 'tour_id'];
export const LIMITS = { dest: 80, dates: 80, departure: 80, people: 120, budget: 60, wish: 1000, tour: 300, tour_id: 40 };

/** Срок автоматического напоминания для статуса. */
export function autoRemind(status, t) {
  if (status === 'new') return t + 15 * MIN;
  if (status === 'work') return daytime(t + DAY);
  if (status === 'kp') return daytime(t + 2 * DAY);
  return null;
}
/** Следующее напоминание после того, как текущее отправлено. */
export const repeatRemind = (status, t) => status === 'new' ? daytime(t + HOUR) : autoRemind(status, t);

/**
 * Запросы, которые создают заявку. Всё идёт одной транзакцией D1: заявка, история и уведомление
 * появляются вместе или не появляются вовсе.
 *  req  — ключ конкретной отправки (повтор той же отправки не создаёт вторую запись);
 *  dup  — та же заявка с того же контакта за 24 часа.
 */
export async function createLeadQ(env, lead, req, extra = []) {
  const t = lead.created_at ?? now(), id = lead.id;
  const pk = lead.phone ? phoneKey(lead.phone) : null, who = lead.tg_id ? 'tg' + lead.tg_id : pk || norm(lead.tg_username || '') || id;
  const body = JSON.stringify([who, ...FIELDS.map(f => norm(lead[f])), lead.wants_manager ? 1 : 0]);
  const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)).then(b => new Uint8Array(b)));
  const R = 'req:' + req, D = 'dup:' + hash, db = env.DB;
  const mine = `(SELECT lead_id FROM idem WHERE key=?1)=?2 AND (SELECT lead_id FROM idem WHERE key=?3)=?2 AND NOT EXISTS(SELECT 1 FROM leads WHERE id=?2)`;
  return [
    db.prepare('INSERT INTO idem(key,lead_id,hash,at) VALUES(?1,?2,?3,?4) ON CONFLICT(key) DO NOTHING').bind(R, id, hash, t),
    db.prepare(`INSERT INTO idem(key,lead_id,hash,at) SELECT ?1,?2,?3,?4 WHERE (SELECT lead_id FROM idem WHERE key=?5)=?2
      ON CONFLICT(key) DO UPDATE SET lead_id=?2, at=?4 WHERE idem.at<=?6 AND idem.lead_id<>?2`).bind(D, id, hash, t, R, t - DAY),
    // Повторная отправка с новым ключом: запоминаем, к какой заявке она относится, и пишем в историю.
    db.prepare(`INSERT INTO events(lead_id,at,kind,data) SELECT lead_id,?3,'repeat','' FROM idem WHERE key=?1 AND lead_id<>?2
      AND (SELECT lead_id FROM idem WHERE key=?4)=?2`).bind(D, id, t, R),
    db.prepare(`UPDATE idem SET lead_id=(SELECT lead_id FROM idem WHERE key=?1) WHERE key=?2 AND lead_id=?3`).bind(D, R, id),
    db.prepare(`INSERT INTO leads(id,no,status,source,channel,lang,name,phone,phone_key,tg_id,tg_username,dest,dates,departure,people,budget,wish,tour,tour_id,
        wants_manager,repeat_client,consent_at,policy,created_at,updated_at,remind_at,remind_kind)
      SELECT ?2,(SELECT COALESCE(MAX(no),1000)+1 FROM leads),'new',?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,
        EXISTS(SELECT 1 FROM leads WHERE (?10 IS NOT NULL AND tg_id=?10) OR (?9 IS NOT NULL AND phone_key=?9)),?21,?22,?23,?23,?24,'auto'
      WHERE ${mine}`).bind(R, id, D, lead.source || 'other', lead.channel, lead.lang || 'ru', lead.name || null, lead.phone || null, pk,
      lead.tg_id || null, lead.tg_username || null, ...FIELDS.map(f => lead[f] || null), lead.wants_manager ? 1 : 0,
      lead.consent_at || null, lead.policy || null, t, autoRemind('new', now())),
    db.prepare(`INSERT INTO events(lead_id,at,kind,data) SELECT ?1,?2,'created',?3 WHERE EXISTS(SELECT 1 FROM leads WHERE id=?1)
      AND NOT EXISTS(SELECT 1 FROM events WHERE lead_id=?1 AND kind='created')`).bind(id, t, lead.channel),
    db.prepare(`INSERT INTO outbox(dedup,lead_id,kind,next_at) SELECT 'new:'||?1,?1,'new',?2 WHERE EXISTS(SELECT 1 FROM leads WHERE id=?1)
      AND ?3=0 ON CONFLICT(dedup) DO NOTHING`).bind(id, now(), lead.channel === 'owner' ? 1 : 0),
    ...extra,
    db.prepare(`SELECT l.id,l.no,l.id<>?2 AS duplicate,i.hash FROM idem i JOIN leads l ON l.id=i.lead_id WHERE i.key=?1`).bind(R, id)
  ];
}
export async function createLead(env, lead, req, extra = []) {
  const res = await env.DB.batch(await createLeadQ(env, lead, req, extra));
  const row = res[res.length - 1].results[0];
  if (!row) throw new Error('lead_not_saved');
  return row;
}

export const getLead = (env, id) => env.DB.prepare('SELECT * FROM leads WHERE id=?').bind(id).first();
export const getLeadNo = (env, no) => env.DB.prepare('SELECT * FROM leads WHERE no=?').bind(Number(no)).first();
export async function listLeads(env, { status = '', q = '', limit = 50, offset = 0 } = {}) {
  const where = [], args = [];
  if (status) { where.push('status=?'); args.push(status); }
  if (q) {
    const digits = q.replace(/\D/g, ''), like = '%' + q.replace(/[%_\\]/g, '\\$&') + '%';
    const or = [`name LIKE ? ESCAPE '\\'`, `dest LIKE ? ESCAPE '\\'`, `tg_username LIKE ? ESCAPE '\\'`]; args.push(like, like, like);
    if (/^\d{4,6}$/.test(q.trim())) { or.push('no=?'); args.push(Number(q)); }
    if (digits.length >= 4) { or.push('phone_key LIKE ?'); args.push('%' + digits + '%'); }
    where.push('(' + or.join(' OR ') + ')');
  }
  const sql = `SELECT * FROM leads ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  return (await env.DB.prepare(sql).bind(...args, limit, offset).all()).results;
}
export async function setStatus(env, id, status) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`UPDATE leads SET status=?2,updated_at=?3,remind_at=?4,remind_kind='auto' WHERE id=?1 AND status<>?2`).bind(id, status, t, autoRemind(status, t)),
    env.DB.prepare(`INSERT INTO events(lead_id,at,kind,data) SELECT ?1,?2,'status',?3 WHERE changes()>0`).bind(id, t, status),
    // Уведомление «новая» больше не нужно, если заявку уже закрыли.
    env.DB.prepare(`DELETE FROM outbox WHERE lead_id=?1 AND kind='remind'`).bind(id)
  ]);
}
export async function setRemind(env, id, at) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE leads SET remind_at=?2,remind_kind='manual',updated_at=?3 WHERE id=?1`).bind(id, at, now()),
    env.DB.prepare(`DELETE FROM outbox WHERE lead_id=?1 AND kind='remind'`).bind(id),
    eventQ(env, id, 'remind', String(at))
  ]);
}

export class Conflict extends Error {}
export async function loadSession(env, tgId) {
  const r = await env.DB.prepare('SELECT ver,state FROM sessions WHERE tg_id=?').bind(String(tgId)).first();
  return r ? { ver: r.ver, ...JSON.parse(r.state) } : { ver: 0 };
}
/** Сохраняет сессию вместе с отметкой об обработанном обновлении. Конкурентное изменение отменяет всю транзакцию. */
export function sessionQ(env, tgId, s, updateId) {
  const { ver, ...state } = s, id = String(tgId), t = now();
  return [
    env.DB.prepare('INSERT INTO updates(id,at) VALUES(?,?)').bind(updateId, t), // повтор нарушит уникальность и отменит транзакцию
    env.DB.prepare(`INSERT INTO sessions(tg_id,ver,state,at) VALUES(?1, CASE WHEN COALESCE((SELECT ver FROM sessions WHERE tg_id=?1),0)=?2 THEN ?2+1 END, ?3, ?4)
      ON CONFLICT(tg_id) DO UPDATE SET ver=excluded.ver,state=excluded.state,at=excluded.at`).bind(id, ver, JSON.stringify(state), t) // NULL в ver = конфликт версий
  ];
}
export const seenUpdate = async (env, id) => !!(await env.DB.prepare('SELECT 1 x FROM updates WHERE id=?').bind(id).first());

/** Счётчик с потолком: true, если лимит ещё не исчерпан. */
export async function takeQuota(env, key, limit) {
  const r = await env.DB.prepare(`INSERT INTO usage(key,n) VALUES(?1,1) ON CONFLICT(key) DO UPDATE SET n=n+1 WHERE n<?2 RETURNING n`).bind(key, limit).first();
  return !!r && r.n <= limit;
}
