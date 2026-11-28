// Targeted audit counterexamples. No real tokens, personal data or external requests.
// API/analytics match the reviewed branch; template differences only add the consent banner.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {DeliveryQueue} from '../src/delivery-queue.js';
import worker, {LeadCoordinator} from '../src/worker.js';

class Storage {
  constructor(){this.data=new Map();this.lock=Promise.resolve();this.alarm=null;}
  async get(k){return structuredClone(this.data.get(k));}
  async put(k,v){this.data.set(k,structuredClone(v));}
  async delete(k){this.data.delete(k);}
  async setAlarm(t){this.alarm=t;}
  async getAlarm(){return this.alarm;}
  async list({prefix=''}={}){return new Map([...this.data].filter(([k])=>k.startsWith(prefix)).map(([k,v])=>[k,structuredClone(v)]));}
  transaction(fn){const p=this.lock.then(()=>fn(this));this.lock=p.catch(()=>{});return p;}
}
const results=[];
async function check(name,fn){try{await fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',evidence:e.message});}}
const realFetch=globalThis.fetch;
globalThis.fetch=async()=>{throw new Error('External network prohibited by audit');};

await check('new lead arriving during delivery retains an imminent alarm',async()=>{
  const store=new Storage(),env={LEADS_ENABLED:'true',DATA_PROCESSING_APPROVED:'true'};
  let release,started;
  const hold=new Promise(r=>{release=r;}),entered=new Promise(r=>{started=r;});
  const queue=new DeliveryQueue({storage:store},env,async lead=>{started();await hold;lead.status.telegram=true;lead.status.emailState='disabled';return false;});
  const accept=i=>queue.fetch(new Request('https://internal/accept',{method:'POST',body:JSON.stringify({lead:{request_id:'audit-request-'+i},fingerprint:'audit-fp-'+i,contentHash:'audit-hash-'+i})}));
  await accept(1);
  store.alarm=null; // Cloudflare consumes the triggering alarm before running its handler.
  const flushing=queue.alarm();await entered;
  await accept(2);const imminent=store.alarm;
  release();await flushing;
  assert.ok(store.alarm<=imminent+1000,`new alarm delayed by ${Math.round((store.alarm-imminent)/1000)} seconds; one lead is still queued`);
});

await check('consent allow → decline → allow grants SDK consent again',async()=>{
  const sandbox={SITE:{ga4:'G-TEST',pixel:'123'},location:{origin:'https://example.test',pathname:'/'},URL,Date,document:{referrer:'',title:'Audit',createElement:()=>({}),head:{appendChild:()=>{}}}};
  sandbox.window=sandbox;
  vm.runInNewContext(await readFile(new URL('../../analytics.js',import.meta.url),'utf8'),sandbox);
  sandbox.IKLIMA_ANALYTICS.setConsent(true);sandbox.IKLIMA_ANALYTICS.setConsent(false);sandbox.IKLIMA_ANALYTICS.setConsent(true);
  const gaStates=sandbox.dataLayer.filter(a=>a[0]==='consent').map(a=>a[2].analytics_storage);
  const metaStates=sandbox.fbq.queue.filter(a=>a[0]==='consent').map(a=>a[1]);
  assert.equal(gaStates.at(-1),'granted',`last GA state=${gaStates.at(-1)}, last Meta state=${metaStates.at(-1)}`);
});

await check('documented /start setup works with the shipped Worker bindings',async()=>{
  const config=JSON.parse(await readFile(new URL('../../wrangler.api.jsonc',import.meta.url),'utf8'));
  const messages=[];
  globalThis.fetch=async(url,opt)=>{if(!String(url).startsWith('https://api.telegram.org/'))throw new Error('Unexpected external request');messages.push(JSON.parse(opt.body));return Response.json({ok:true});};
  const env={TG_BOT_TOKEN:'TEST_ONLY',TG_WEBHOOK_SECRET:'TEST_HOOK',SETUP_CODE:'TEST_CODE',SETUP_ENABLED:'true',MANAGER_CHAT_IDS:'111'};
  if(config.kv_namespaces?.some(x=>x.binding==='LEADS'))env.LEADS=new Storage();
  const r=await worker.fetch(new Request('https://api.test/api/tg-webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'TEST_HOOK'},body:JSON.stringify({message:{chat:{id:111},text:'/start TEST_CODE'}})}),env,{});
  assert.equal(r.status,200);
  assert.match(messages[0]?.text||'',/Этот чат подключён/,`actual bot reply: ${messages[0]?.text}`);
});

await check('one phone with different punctuation remains one lead',async()=>{
  globalThis.fetch=async url=>{if(String(url).includes('/turnstile/'))return Response.json({success:true,hostname:'example.test',action:'lead'});throw new Error('External network prohibited');};
  const env={LEADS_ENABLED:'true',DATA_PROCESSING_APPROVED:'true',DEDUP_SECRET:'AUDIT_ONLY',TG_BOT_TOKEN:'AUDIT_ONLY',TURNSTILE_SECRET:'AUDIT_ONLY',MANAGER_CHAT_IDS:'111',ALLOWED_ORIGINS:'https://example.test'};
  const store=new Storage(),queue=new LeadCoordinator({storage:store},env);env.LEAD_COORDINATOR={idFromName:n=>n,get:()=>queue};
  const send=phone=>worker.fetch(new Request('https://api.test/api/lead',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({request_id:crypto.randomUUID(),name:'Synthetic Audit',phone,consent:true,policy_version:'2026-11-28-draft',turnstile:'AUDIT_ONLY'})}),env,{});
  await send('+1 202 555 0100');await send('+1 (202) 555-0100');
  const count=[...store.data.keys()].filter(k=>k.startsWith('lead:')).length;
  assert.equal(count,1,`same synthetic phone produces ${count} lead records`);
});

await check('Russian fallback submit label has a translation',async()=>{
  const s=await readFile(new URL('../../source/template.html',import.meta.url),'utf8');
  const start=s.indexOf('const T='),end=s.indexOf('const C=',start);
  const setup=s.slice(start,end).split('\n').filter(l=>!l.trimStart().startsWith('document.querySelectorAll')).join('\n');
  const ru=vm.runInNewContext(setup+'; T.ru');
  const hasDOMFallback=/data-i=["']send_tg["']/.test(s);
  assert.ok(ru.send_tg||hasDOMFallback,'T.ru.send_tg is missing, and no data-i=send_tg element supplies it');
});

// If the actual validator exists in the checkout, exercise it. Otherwise reproduce
// only its year-inference rule read in the GitHub diff; report that narrower scope.
await check('old yearless December tour is not revived next January',async()=>{
  const today=new Date('2027-01-05T00:00:00Z'),month=11,day=1;
  let checkCatalog;
  try { ({checkCatalog}=await import('../../scripts/check-tours.mjs')); }
  catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;}
  if(checkCatalog){
    const r=checkCatalog({updated:'28.11.2026',tours:[{c:'egypt',ph:'egypt',fb:'egypt',hot:1,r:{ru:'Шарм',uz:'Sharm',en:'Sharm'},h:'Synthetic Audit Hotel',d:{ru:'1 декабря из Ташкента · 7 ночей',uz:'1-dekabr Toshkentdan · 7 kecha',en:'1 Dec from Tashkent · 7 nights'},m:'All Inclusive',p:'1000 $',pp:'pp'}]},today);
    assert.ok(r.errors.length||r.expired.length,'actual validator accepts a stale 2026 catalogue as a future departure');
  }else{
    let year=today.getUTCFullYear();if(Date.UTC(year,month,day)<today.getTime()-31*864e5)year++;
    const actual=new Date(Date.UTC(year,month,day)).toISOString().slice(0,10);
    assert.equal(actual,'2026-12-01',`isolated rule reproduction, not full catalogue suite: updated 28.11.2026, d.ru='1 декабря': inferred ${actual}`);
  }
});

globalThis.fetch=realFetch;
console.log(JSON.stringify(results,null,2));
console.log(`Audit counterexamples: ${results.filter(r=>r.status==='FAIL').length} reproduced / ${results.length} checked`);
process.exitCode=results.some(r=>r.status==='FAIL')?1:0;
