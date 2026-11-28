// Durable Objects storage is transactional; Workers KV alone cannot serialize duplicates.
const DAY = 86400000;
const response = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export class DeliveryQueue {
  constructor(ctx,env,deliver) { this.ctx=ctx; this.env=env; this.deliver=deliver; this.running=null; }
  async fetch(request) {
    if (this.env.LEADS_ENABLED!=='true'||this.env.DATA_PROCESSING_APPROVED!=='true') return response({ok:false,error:'intake_disabled'},503);
    if (new URL(request.url).pathname==='/retry') { await this.alarmNoLaterThan(Date.now()+1000); return response({ok:true}); }
    const {lead,fingerprint,contentHash}=await request.json();
    const now=Date.now();
    const result=await this.ctx.storage.transaction(async tx=>{
      const reqKey='req:'+lead.request_id;
      const previous=await tx.get(reqKey);
      if (previous?.expires>now) return previous.contentHash===contentHash ? {ok:true,id:previous.id,duplicate:true} : {ok:false,error:'request_id_conflict'};
      const day='quota:'+new Date(now).toISOString().slice(0,10);
      const count=await tx.get(day)||0;
      if (count>=1000) return {ok:false,error:'capacity_reached'};
      const alias=await tx.get('dup:'+fingerprint);
      if (alias?.expires>now) {
        await tx.put(reqKey,{id:alias.id,contentHash,expires:now+DAY}); await tx.put(day,count+1);
        return {ok:true,id:alias.id,duplicate:true};
      }
      const id=crypto.randomUUID();
      lead.id=id; lead.created_at=new Date(now).toISOString();
      lead.status={telegram:false,email:false,crm:false,chats:{},emailState:'pending'};
      await tx.put('lead:'+id,{lead,expires:now+DAY,next:now,attempts:0,finished:false});
      await tx.put(reqKey,{id,contentHash,expires:now+DAY});
      await tx.put('dup:'+fingerprint,{id,expires:now+1800000});
      await tx.put(day,count+1);
      // Alarm and record commit together: no accepted record without a scheduled delivery.
      await this.alarmNoLaterThan(now+1000);
      return {ok:true,id,duplicate:false,queued:true,delivered:false};
    });
    return response(result,result.error==='request_id_conflict'?409:result.ok?200:429);
  }
  // Never postpones an earlier pending alarm: a new lead must not delay an older delivery.
  async alarmNoLaterThan(time) { const store=this.ctx.storage; const cur=typeof store.getAlarm==='function'?await store.getAlarm():null; if (cur&&cur>Date.now()&&cur<=time) return; await store.setAlarm(time); }
  async alarm() {
    if (this.running) return this.running;
    this.running=this.flush().finally(()=>{this.running=null;}); return this.running;
  }
  async flush() {
    const now=Date.now(),store=this.ctx.storage;
    const allowed=this.env.LEADS_ENABLED==='true'&&this.env.DATA_PROCESSING_APPROVED==='true';
    const records=await store.list({prefix:'lead:'});
    for (const [key,record] of records) {
      if (record.expires<=now) { await store.delete(key); continue; }
      if (!record.finished&&record.next<=now&&allowed) {
        const persist=async()=>store.put(key,record);
        record.attempts++; let wait=60000;
        try {
          const retry=await this.deliver(record.lead,persist);
          if (retry?.defer===true) {
            // Missing recipients is a known configuration pause, not a failed or ambiguous send.
            record.attempts--;record.finished=false;
          } else {
            const sec=typeof retry==='number'&&Number.isFinite(retry)?retry:0;
            if (sec>0) { record.limited=(record.limited||0)+1; if (record.limited<=20) record.attempts--; wait=Math.max(sec*1000+1000,60000); }
            record.finished=!retry||record.attempts>=3;
          }
        }
        catch { record.finished=true; record.lead.status.delivery='uncertain'; }
        // Measure the pause after the response, never from the pre-network flush snapshot.
        // At retention expiry flush deletes the record before sending, even for a longer cooldown.
        record.next=Math.min(record.expires,Date.now()+wait);
        await persist();
        const st=record.lead.status;
        const emailDone=['disabled','awaiting_crm_import'].includes(st.emailState);
        if (st.telegram&&emailDone) { await store.delete(key); continue; }
      }
    }
    await this.schedule(allowed);
  }
  // The next alarm is computed from CURRENT storage, not from the snapshot read before the
  // network awaits above: a lead accepted during delivery (it set its own +1 s alarm) must not
  // be pushed back to a cleanup time. An earlier alarm that is already set is never postponed.
  async schedule(allowed) {
    const now=Date.now(),store=this.ctx.storage; let next=Infinity;
    for (const [,record] of await store.list({prefix:'lead:'})) {
      let due;
      if (record.expires<=now) due=now+1000;
      else if (record.finished) due=record.expires;
      else if (!allowed) due=Math.min(record.expires,Math.max(now+60000,record.next));
      else due=record.attempts===0?Math.max(now+1000,record.next):Math.max(now+60000,record.next);
      next=Math.min(next,due);
    }
    for (const prefix of ['req:','dup:','quota:']) {
      for (const [key,value] of await store.list({prefix})) {
        if (value?.expires<=now||(prefix==='quota:'&&key.slice(6)<new Date(now-DAY).toISOString().slice(0,10))) await store.delete(key);
        else next=Math.min(next,value?.expires||now+DAY);
      }
    }
    if (!Number.isFinite(next)) return;
    const current=typeof store.getAlarm==='function'?await store.getAlarm():null;
    if (current&&current>now&&current<=next) return;
    await store.setAlarm(next);
  }
}
