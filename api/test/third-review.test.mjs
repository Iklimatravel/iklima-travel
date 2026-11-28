import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import worker,{LeadCoordinator} from "../src/worker.js";
import {DeliveryQueue} from "../src/delivery-queue.js";
import {checkCatalog} from "../../scripts/check-tours.mjs";

const ORIGIN='https://iklimatravel.uz', T0=Date.UTC(2026,10,28,5);
const realNow=Date.now,realFetch=globalThis.fetch;
let clock=T0,calls=[],send=()=>Response.json({ok:true});
class Storage {
  constructor(){this.data=new Map();this.alarm=null;this.lock=Promise.resolve();}
  async get(k){return structuredClone(this.data.get(k));}
  async put(k,v){this.data.set(k,structuredClone(v));}
  async delete(k){this.data.delete(k);}
  async list({prefix=''}){return new Map([...this.data].filter(([k])=>k.startsWith(prefix)).map(([k,v])=>[k,structuredClone(v)]));}
  async getAlarm(){return this.alarm;}
  async setAlarm(time){this.alarm=time;}
  transaction(fn){const p=this.lock.then(async()=>{const snap=structuredClone(this.data),alarm=this.alarm;try{return await fn(this);}catch(e){this.data=snap;this.alarm=alarm;throw e;}});this.lock=p.catch(()=>{});return p;}
}
const ctx={waitUntil(){}};
function setup(over={}){
  const env={LEADS_ENABLED:'true',DATA_PROCESSING_APPROVED:'true',DEDUP_SECRET:'synthetic',TG_BOT_TOKEN:'SYNTHETIC',TURNSTILE_SECRET:'SYNTHETIC',MANAGER_CHAT_IDS:'111',ALLOWED_ORIGINS:ORIGIN,...over};
  const storage=new Storage(),coordinator=new LeadCoordinator({storage},env);
  env.LEAD_COORDINATOR={idFromName:n=>n,get:()=>coordinator};return {env,storage,coordinator};
}
function payload(over={}){return {request_id:crypto.randomUUID().replaceAll('-',''),name:'Synthetic Audit',phone:'+1 202 555 0100',dest:'Egypt',dates:'January',people:'2 adults',budget:'2000',wish:'Beach',tour:'Synthetic fixture',departure:'Tashkent',source:'audit',utm:{},page:ORIGIN+'/',referrer:'',lang:'ru',consent:true,policy_version:'2026-11-28-draft',turnstile:'synthetic',...over};}
async function post(s,body){const r=await worker.fetch(new Request(ORIGIN+'/api/lead',{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(body)}),s.env,ctx);return {status:r.status,body:await r.json()};}
const records=s=>[...s.storage.data].filter(([k])=>k.startsWith('lead:'));
async function fire(s){const due=s.storage.alarm;if(due===null)throw new Error('No scheduled alarm');clock=Math.max(clock,due);s.storage.alarm=null;await s.coordinator.alarm();}
async function check(name,fn){await test(name,async()=>{clock=T0;calls=[];send=()=>Response.json({ok:true});const {ok,...evidence}=await fn();assert.equal(ok,true,JSON.stringify(evidence));});}
Date.now=()=>clock;
globalThis.fetch=async(u,o={})=>{
  if(String(u).includes('/turnstile/'))return Response.json({success:true,hostname:'iklimatravel.uz',action:'lead'});
  if(String(u).startsWith('https://api.telegram.org/')){const c={started:clock,body:JSON.parse(o.body)};calls.push(c);return send(c);}
  throw new Error('External network prohibited');
};
try {
  await check('N1: real event ordering, 100 arrivals at 900 ms, due alarms are executed',async()=>{
    const s=setup();await post(s,payload());
    for(let i=1;i<100;i++){
      const arrival=T0+i*900;
      while(s.storage.alarm!==null&&s.storage.alarm<=arrival)await fire(s);
      clock=arrival;await post(s,payload({people:i+' synthetic travellers'}));
    }
    let guard=0;while(records(s).length&&guard++<10)await fire(s);
    return {ok:calls.length===100&&records(s).length===0&&calls[0].started===T0+1000,delivered:calls.length,remaining:records(s).length,firstDeliveryMs:calls[0].started-T0};
  });
  await check('N2: retry_after 180 succeeds at the actual new alarm, not the old fixed timestamp',async()=>{
    const s=setup();let firstReply;
    send=()=>{if(!firstReply){firstReply=clock;return Response.json({ok:false,parameters:{retry_after:180}},{status:429});}return Response.json({ok:true});};
    await post(s,payload());await fire(s);const after=records(s)[0][1];const due=s.storage.alarm;
    await fire(s);
    return {ok:calls.length===2&&calls[1].started>=firstReply+180000&&records(s).length===0,attemptsAfterLimit:after.attempts,retryDelaySeconds:(due-firstReply)/1000,remaining:records(s).length};
  });
  await check('N3: rate-limit budget survives restarts and stops at 20 exempt pauses plus 3 attempts',async()=>{
    const s=setup();let deliveries=0;
    const deliver=async lead=>{deliveries++;lead.status.telegram=false;lead.status.emailState='disabled';return 60;};
    let q=new DeliveryQueue({storage:s.storage},s.env,deliver);
    await q.fetch(new Request('https://internal/accept',{method:'POST',body:JSON.stringify({lead:{request_id:'synthetic-restart-request'},fingerprint:'synthetic-fp',contentHash:'synthetic-hash'})}));
    const attempts=[];
    for(let i=0;i<30;i++){
      const entry=records(s)[0];if(!entry||entry[1].finished)break;
      clock=s.storage.alarm;s.storage.alarm=null;
      q=new DeliveryQueue({storage:s.storage},s.env,deliver);await q.alarm();attempts.push(records(s)[0]?.[1].attempts);
    }
    const r=records(s)[0]?.[1];
    return {ok:deliveries===23&&r.finished===true&&r.attempts===3&&attempts.slice(0,20).every(n=>n===0),deliveries,limited:r.limited,attempts:r.attempts,finished:r.finished};
  });
  await check('N4: retry_after deadline is measured from receipt of the 429 response',async()=>{
    const s=setup();let responseAt;
    send=()=>{clock+=5000;responseAt??=clock;return Response.json({ok:false,parameters:{retry_after:120}},{status:429});};
    await post(s,payload());await fire(s);
    const scheduled=s.storage.alarm;await fire(s);
    return {ok:calls[1].started>=responseAt+120000,responseLatencySeconds:5,scheduledAfterResponseSeconds:(scheduled-responseAt)/1000,actualSecondRequestAfterResponseSeconds:(calls[1].started-responseAt)/1000,requiredMinimumSeconds:120};
  });
  await check('N5: a server cooldown longer than one hour is not shortened into an early retry',async()=>{
    const s=setup();let responseAt;
    send=()=>{responseAt??=clock;return Response.json({ok:false,parameters:{retry_after:7200}},{status:429});};
    await post(s,payload());await fire(s);const r=records(s)[0][1],nextDelivery=r.next;
    let guard=0;while(calls.length<2&&guard++<5&&!records(s)[0]?.[1].finished)await fire(s);
    return {ok:r.finished||!calls[1]||calls[1].started>=responseAt+7200000,retryAfterSeconds:7200,nextDeliveryAfterResponseSeconds:(nextDelivery-responseAt)/1000,actualSecondRequestAfterResponseSeconds:calls[1]?(calls[1].started-responseAt)/1000:null,finished:r.finished};
  });
  await check('N6: no silent completion when all optional KV recipients are stopped',async()=>{
    const s=setup({LEADS:{get:async()=>''}});
    const health=await (await worker.fetch(new Request(ORIGIN+'/api/health'),s.env,ctx)).json();
    const r=await post(s,payload());if(r.status===200)await fire(s);
    const record=records(s)[0]?.[1];
    return {ok:r.status>=400||(r.status===200&&record?.finished===false),configuredManagerIds:s.env.MANAGER_CHAT_IDS,healthReady:health.ready,activeManagers:health.manager_chats,httpStatus:r.status,telegramRequests:calls.length,finished:record?.finished};
  });
  await check('N7: optional manager KV read failure does not permanently finish delivery',async()=>{
    const s=setup({LEADS:{get:async()=>{throw new Error('synthetic KV outage');}}});
    const r=await post(s,payload());if(r.status===200)await fire(s);
    const record=records(s)[0]?.[1];
    return {ok:r.status>=400||(r.status===200&&record?.finished===false),httpStatus:r.status,telegramRequests:calls.length,finished:record?.finished};
  });
  await check('N8: trimmed duplicate manager IDs cause only one delivery per recipient',async()=>{
    const s=setup({MANAGER_CHAT_IDS:' 111,111, , -100222 , -100222 '});const r=await post(s,payload());await fire(s);
    const ids=calls.map(x=>x.body.chat_id);
    return {ok:r.status===200&&ids.length===2&&new Set(ids).size===2,recipientIds:ids};
  });
  await check('N9: a valid ISO leap-day with a yearless display date must remain valid',async()=>{
    const t={c:'egypt',ph:'egypt',fb:'egypt',hot:0,r:{ru:'Test',uz:'Test',en:'Test'},h:'Synthetic Hotel',dep:'2028-02-29',d:{ru:'29 февраля из Ташкента · 7 ночей',uz:'29-fevral · 7 kecha',en:'29 February from Tashkent · 7 nights'},m:'All Inclusive',p:'2000 $',pp:'pp'};
    const r=checkCatalog({updated:'28.11.2026',tours:[t]},new Date('2026-11-28T00:00:00Z'));
    const explicit=structuredClone(t);explicit.d.ru='29 февраля 2028 из Ташкента · 7 ночей';
    const control=checkCatalog({updated:'28.11.2026',tours:[explicit]},new Date('2026-11-28T00:00:00Z'));
    return {ok:r.errors.length===0,yearlessErrors:r.errors,explicitYearErrors:control.errors};
  });
  for (const mode of ['empty','outage']) await check('Recipients recover after a prolonged KV '+mode+' without losing an accepted lead',async()=>{
    let state='111';
    const s=setup({LEADS:{get:async()=>{if(state==='outage')throw new Error('synthetic outage');return state;}}});
    const response=await post(s,payload());assert.equal(response.status,200);
    state=mode==='empty'?'':mode;
    for(let i=0;i<30;i++){
      s.coordinator=new LeadCoordinator({storage:s.storage},s.env);
      await fire(s);
    }
    const pending=records(s)[0]?.[1];
    assert.equal(calls.length,0);assert.equal(pending?.finished,false);assert.equal(pending?.attempts,0);
    state='111';
    // A deduplication cleanup alarm may occur just before the next delivery deadline.
    let guard=0;while(records(s).length&&guard++<3)await fire(s);
    return {ok:calls.length===1&&records(s).length===0,telegramRequests:calls.length,remaining:records(s).length};
  });
  await check('A cooldown beyond retention expires without making an early repeat request',async()=>{
    const s=setup();send=()=>Response.json({ok:false,parameters:{retry_after:90000}},{status:429});
    await post(s,payload());await fire(s);
    let guard=0;while(records(s).length&&guard++<5)await fire(s);
    return {ok:calls.length===1&&records(s).length===0,telegramRequests:calls.length,remaining:records(s).length};
  });
} finally {Date.now=realNow;globalThis.fetch=realFetch;}
