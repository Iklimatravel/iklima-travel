import test, {beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import worker, {LeadCoordinator} from '../src/worker.js';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const originalFetch=globalThis.fetch;
after(()=>{globalThis.fetch=originalFetch;});
const ORIGIN='https://iklimatravel.uz';
class Storage {
  constructor(){this.data=new Map();this.lock=Promise.resolve();this.alarm=null;}
  async get(key){return structuredClone(this.data.get(key));}
  async put(key,value){this.data.set(key,structuredClone(value));}
  async delete(key){this.data.delete(key);}
  async setAlarm(value){this.alarm=value;}
  async getAlarm(){return this.alarm;}
  async list({prefix='',limit=Infinity}={}){return new Map([...this.data].filter(([k])=>k.startsWith(prefix)).slice(0,limit).map(([k,v])=>[k,structuredClone(v)]));}
  transaction(fn){const next=this.lock.then(async()=>{const snapshot=structuredClone(this.data);const alarm=this.alarm;try{return await fn(this);}catch(e){this.data=snapshot;this.alarm=alarm;throw e;}});this.lock=next.catch(()=>{});return next;}
}
let sent,externalCalls,captcha,tgMode,telegramPlan;
beforeEach(()=>{
  sent=[];externalCalls=[];captcha={success:true,hostname:'iklimatravel.uz',action:'lead'};tgMode='ok';telegramPlan=null;
  globalThis.fetch=async(url,options={})=>{
    const address=String(url);externalCalls.push(address);
    if(address.includes('/turnstile/'))return Response.json(captcha);
    if(address.startsWith('https://api.telegram.org/')){
      const body=JSON.parse(options.body);sent.push(body);
      const mode=telegramPlan?telegramPlan(body):tgMode;
      if(mode==='timeout')throw new Error('simulated lost acknowledgement');
      if(mode==='rate')return Response.json({ok:false,parameters:{retry_after:5}},{status:429});
      if(mode==='forbidden')return Response.json({ok:false},{status:403});
      if(mode==='gateway')return new Response('gateway',{status:502});
      return Response.json({ok:true,result:{message_id:1}});
    }
    throw new Error('External network prohibited in tests');
  };
});
function environment(extra={}){
  const env={LEADS_ENABLED:'true',DATA_PROCESSING_APPROVED:'true',DEDUP_SECRET:'test-only-hmac-secret',TG_BOT_TOKEN:'TEST_TOKEN',TURNSTILE_SECRET:'TEST_TURNSTILE',MANAGER_CHAT_IDS:'111',ALLOWED_ORIGINS:ORIGIN,...extra};
  const storage=new Storage();const coordinator=new LeadCoordinator({storage},env);
  env.LEAD_COORDINATOR={idFromName:n=>n,get:()=>coordinator};return {env,storage,coordinator};
}
const payload=(extra={})=>({request_id:crypto.randomUUID().replaceAll('-',''),name:'Synthetic Test',phone:'+1 202 555 0100',dest:'Египет',dates:'test dates',people:'2 adults',budget:'test budget',wish:'test <b>',tour:'Existing test fixture',departure:'Ташкент',source:'test',utm:{utm_source:'test'},page:ORIGIN+'/?private=do-not-store',referrer:'https://example.org/page?private=do-not-store',lang:'ru',consent:true,policy_version:'2026-11-28-draft',turnstile:'test-token',...extra});
const context={waitUntil:()=>{}};
async function post(setup,body,headers={}){
  const response=await worker.fetch(new Request('https://api.test/api/lead',{method:'POST',headers:{'Content-Type':'application/json',Origin:ORIGIN,...headers},body:JSON.stringify(body)}),setup.env,context);
  return {status:response.status,body:await response.json(),headers:response.headers};
}
const records=storage=>[...storage.data].filter(([k])=>k.startsWith('lead:'));

test('disabled intake does not read or send form data',async()=>{const e=environment({LEADS_ENABLED:'false'});const r=await post(e,payload());assert.equal(r.status,503);assert.equal(records(e.storage).length,0);assert.equal(externalCalls.length,0);});
test('legal approval required independently of enable flag',async()=>{const e=environment({DATA_PROCESSING_APPROVED:'false'});assert.equal((await post(e,payload())).status,503);assert.equal(externalCalls.length,0);});
test('missing durable binding fails closed',async()=>{const e=environment();delete e.env.LEAD_COORDINATOR;assert.equal((await post(e,payload())).status,503);});
test('valid lead is durably queued before acknowledgement',async()=>{const e=environment();const r=await post(e,payload());assert.equal(r.status,200);assert.equal(r.body.queued,true);assert.equal(r.body.delivered,false);assert.equal(records(e.storage).length,1);assert.ok(e.storage.alarm);assert.equal(sent.length,0);});
test('50 concurrent retries create one receipt and one stored lead',async()=>{const e=environment();const body=payload();const results=await Promise.all(Array.from({length:50},()=>post(e,body)));assert.equal(new Set(results.map(r=>r.body.id)).size,1);assert.equal(results.filter(r=>!r.body.duplicate).length,1);assert.equal(records(e.storage).length,1);});
test('equivalent content with different request ids is deduplicated',async()=>{const e=environment();const body=payload();const first=await post(e,body);const second=await post(e,{...body,request_id:crypto.randomUUID().replaceAll('-','')});assert.equal(second.body.id,first.body.id);assert.equal(second.body.duplicate,true);});
test('same request id with changed contact is rejected',async()=>{const e=environment();const body=payload();await post(e,body);assert.equal((await post(e,{...body,phone:'+1 202 555 0101'})).status,409);});
test('different traveller composition remains a distinct lead',async()=>{const e=environment();await post(e,payload());await post(e,payload({people:'3 adults'}));assert.equal(records(e.storage).length,2);});
test('Turnstile success from another hostname is rejected',async()=>{captcha.hostname='evil.example';const e=environment();assert.equal((await post(e,payload())).status,403);assert.equal(records(e.storage).length,0);});
test('Turnstile success for another action is rejected',async()=>{captcha.action='other';const e=environment();assert.equal((await post(e,payload())).status,403);});
test('Turnstile failure is rejected',async()=>{captcha.success=false;assert.equal((await post(environment(),payload())).status,403);});
test('missing consent rejected without external requests',async()=>{assert.equal((await post(environment(),payload({consent:false}))).status,422);assert.equal(externalCalls.length,0);});
test('outdated consent text version rejected',async()=>{assert.equal((await post(environment(),payload({policy_version:'old'}))).status,422);});
test('honeypot cannot be counted as accepted lead',async()=>{const r=await post(environment(),payload({website:'spam'}));assert.equal(r.body.ok,false);assert.equal(r.status,400);});
test('null and array payload rejected safely',async()=>{assert.equal((await post(environment(),null)).status,422);assert.equal((await post(environment(),[])).status,422);});
test('wrong field type and oversized field rejected',async()=>{assert.equal((await post(environment(),payload({phone:['12025550100']}))).status,422);assert.equal((await post(environment(),payload({wish:'x'.repeat(1001)}))).status,422);});
test('oversized body without Content-Length is rejected',async()=>{assert.equal((await post(environment(),payload({padding:'x'.repeat(17000)}))).status,413);});
test('foreign origin has no CORS permission',async()=>{const r=await post(environment(),payload(),{Origin:'https://evil.example'});assert.equal(r.status,403);assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);});
test('query strings and fragments never enter stored landing/referrer fields',async()=>{const e=environment();await post(e,payload());const lead=records(e.storage)[0][1].lead;assert.equal(lead.page,ORIGIN+'/');assert.equal(lead.referrer,'https://example.org/page');assert.equal(JSON.stringify(lead).includes('do-not-store'),false);});
test('Telegram delivery escapes content and removes PII from transient queue',async()=>{const e=environment();await post(e,payload());await e.coordinator.alarm();assert.equal(sent.length,1);assert.ok(sent[0].text.includes('&lt;b&gt;'));assert.equal(records(e.storage).length,0);assert.ok([...e.storage.data.keys()].some(k=>k.startsWith('req:')));});
test('lost Telegram acknowledgement is retained as uncertain and never blindly retried',async()=>{const e=environment();tgMode='timeout';await post(e,payload());await e.coordinator.alarm();assert.equal(records(e.storage)[0][1].lead.status.chats['111'].state,'uncertain');await e.coordinator.alarm();assert.equal(sent.length,1);});
test('gateway failure is uncertain, not success',async()=>{const e=environment();tgMode='gateway';await post(e,payload());await e.coordinator.alarm();assert.equal(records(e.storage)[0][1].lead.status.telegram,false);assert.equal(records(e.storage)[0][1].lead.status.chats['111'].state,'uncertain');});
test('rate limited chat can retry without resending to a successful chat',async()=>{const e=environment({MANAGER_CHAT_IDS:'111,222'});telegramPlan=b=>b.chat_id==='222'?'rate':'ok';await post(e,payload());await e.coordinator.alarm();const [key,record]=records(e.storage)[0];record.next=0;await e.storage.put(key,record);telegramPlan=()=> 'ok';await e.coordinator.alarm();assert.equal(sent.filter(x=>x.chat_id==='111').length,1);assert.equal(sent.filter(x=>x.chat_id==='222').length,2);assert.equal(records(e.storage).length,0);});
test('permanent Telegram rejection is not repeatedly retried',async()=>{const e=environment();tgMode='forbidden';await post(e,payload());await e.coordinator.alarm();await e.coordinator.alarm();assert.equal(sent.length,1);});
test('disabling data processing pauses pending outbound delivery',async()=>{const e=environment();await post(e,payload());e.env.DATA_PROCESSING_APPROVED='false';await e.coordinator.alarm();assert.equal(sent.length,0);});
test('expired pending personal data is removed',async()=>{const e=environment();await post(e,payload());const [key,record]=records(e.storage)[0];record.expires=Date.now()-1;await e.storage.put(key,record);await e.coordinator.alarm();assert.equal(records(e.storage).length,0);assert.equal(sent.length,0);});
test('GET setup cannot leak an admin token through a query string',async()=>{const e=environment();const r=await worker.fetch(new Request('https://api.test/api/setup?code=test'),e.env,context);assert.equal(r.status,405);assert.equal(externalCalls.length,0);});
test('daily capacity stops new submissions before queue growth',async()=>{const e=environment();await e.storage.put('quota:'+new Date().toISOString().slice(0,10),1000);assert.equal((await post(e,payload())).status,429);assert.equal(records(e.storage).length,0);});
test('all inline JavaScript in the built frontend parses',async()=>{const html=await readFile(new URL('../../index.html',import.meta.url),'utf8');let scripts=0;for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){if(!match[1].includes('ld+json')&&match[2].trim()){new vm.Script(match[2]);scripts++;}}assert.ok(scripts>=2);assert.equal(/__[A-Z]+__/.test(html),false);});

// ---- Аудит ChatGPT 28.11.2026 (A1, A2, A4) — регрессии ----
test('A1: lead accepted during delivery keeps an imminent alarm',async()=>{const e=environment();let release,entered;const hold=new Promise(r=>{release=r;}),started=new Promise(r=>{entered=r;});
telegramPlan=()=>'ok';const realFetch=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(String(u).startsWith('https://api.telegram.org/')){entered();await hold;}return realFetch(u,o);};
await post(e,payload());e.storage.alarm=null;const flushing=e.coordinator.alarm();await started;await post(e,payload({people:'3 adults'}));const imminent=e.storage.alarm;release();await flushing;
assert.ok(e.storage.alarm<=imminent+1000,`alarm moved by ${Math.round((e.storage.alarm-imminent)/1000)} s`);assert.equal(records(e.storage).length,1);
await new Promise(r=>setTimeout(r,0));e.storage.alarm=null;const [key,rec]=records(e.storage)[0];rec.next=0;await e.storage.put(key,rec);await e.coordinator.alarm();assert.equal(records(e.storage).length,0);});
test('A1: an already scheduled earlier alarm is never postponed',async()=>{const e=environment();await post(e,payload());const early=e.storage.alarm;await e.coordinator.schedule(true);assert.equal(e.storage.alarm,early);});
test('A1: paused processing does not spin the alarm every second',async()=>{const e=environment();await post(e,payload());e.env.DATA_PROCESSING_APPROVED='false';e.storage.alarm=null;await e.coordinator.alarm();assert.ok(e.storage.alarm-Date.now()>=59000);});
test('A4: same phone in different formats is one lead',async()=>{const e=environment();const first=await post(e,payload({phone:'+1 202 555 0100'}));const second=await post(e,payload({phone:'+1 (202) 555-0100'}));assert.equal(second.body.id,first.body.id);assert.equal(records(e.storage).length,1);});
test('A4: different phone numbers stay distinct',async()=>{const e=environment();await post(e,payload({phone:'+1 202 555 0100'}));await post(e,payload({phone:'+1 202 555 0101'}));assert.equal(records(e.storage).length,2);});
const hook=(env,chat,text)=>worker.fetch(new Request('https://api.test/api/tg-webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'TEST_HOOK'},body:JSON.stringify({message:{chat:{id:chat},text}})}),env,context);
const hookEnv=(x={})=>({TG_BOT_TOKEN:'TEST_TOKEN',TG_WEBHOOK_SECRET:'TEST_HOOK',SETUP_CODE:'TEST_CODE',SETUP_ENABLED:'true',MANAGER_CHAT_IDS:'111',...x});
test('A2: /start code from allow-listed manager confirms without KV',async()=>{const r=await hook(hookEnv(),111,'/start TEST_CODE');assert.equal(r.status,200);assert.match(sent[0].text,/Этот чат подключён/);assert.equal(sent[0].chat_id,'111');});
test('A2: right code from unknown chat is told its ID, not connected',async()=>{await hook(hookEnv(),222,'/start TEST_CODE');assert.match(sent[0].text,/нет в списке/);assert.match(sent[0].text,/222/);});
test('A2: wrong code and disabled setup never confirm',async()=>{await hook(hookEnv(),111,'/start WRONG');await hook(hookEnv({SETUP_ENABLED:'false'}),111,'/start TEST_CODE');assert.equal(sent.some(m=>/подключён/.test(m.text)),false);});
test('A2: webhook with wrong secret is rejected',async()=>{const r=await worker.fetch(new Request('https://api.test/api/tg-webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'nope'},body:'{}'}),hookEnv(),context);assert.equal(r.status,403);assert.equal(sent.length,0);});
test('A2: shipped wrangler.api.jsonc keeps intake closed and needs no KV for setup',async()=>{const c=JSON.parse(await readFile(new URL('../../wrangler.api.jsonc',import.meta.url),'utf8'));assert.equal(c.vars.LEADS_ENABLED,'false');assert.equal(c.vars.DATA_PROCESSING_APPROVED,'false');assert.equal(c.vars.SETUP_ENABLED,'false');assert.ok(c.durable_objects.bindings.some(b=>b.name==='LEAD_COORDINATOR'));});
