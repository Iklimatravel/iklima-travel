// analytics.js: consent transitions (audit A3) and event allowlist. No network: SDKs are stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const src=await readFile(new URL('../../analytics.js',import.meta.url),'utf8');
function load(){const added=[];const sb={SITE:{ga4:'G-TEST',pixel:'123'},location:{origin:'https://example.test',pathname:'/'},URL,Date,document:{referrer:'',title:'t',createElement:()=>({}),head:{appendChild:s=>added.push(s)}}};sb.window=sb;vm.runInNewContext(src,sb);return {sb,added};}
const ga=sb=>(sb.dataLayer||[]).filter(a=>a[0]==='consent').map(a=>a[2].analytics_storage);
const meta=sb=>(sb.fbq?.queue||[]).filter(a=>a[0]==='consent').map(a=>a[1]);
test('nothing loads and nothing is tracked before consent',()=>{const {sb,added}=load();sb.track('click_phone',{place:'x'});assert.equal(added.length,0);assert.equal(sb.dataLayer,undefined);});
test('allow loads both SDKs once',()=>{const {sb,added}=load();sb.IKLIMA_ANALYTICS.setConsent(true);sb.IKLIMA_ANALYTICS.setConsent(true);assert.equal(added.length,2);assert.equal(ga(sb).at(-1),'granted');});
test('A3: allow → decline → allow grants GA and Meta again',()=>{const {sb}=load();const c=sb.IKLIMA_ANALYTICS;c.setConsent(true);c.setConsent(false);assert.equal(ga(sb).at(-1),'denied');assert.equal(meta(sb).at(-1),'revoke');c.setConsent(true);assert.equal(ga(sb).at(-1),'granted');assert.equal(meta(sb).at(-1),'grant');});
test('decline first: no SDK is loaded',()=>{const {sb,added}=load();sb.IKLIMA_ANALYTICS.setConsent(false);assert.equal(added.length,0);});
test('events: allowlisted names and keys only, form values never sent',()=>{const {sb}=load();sb.IKLIMA_ANALYTICS.setConsent(true);
sb.track('select_tour',{tour_id:'2',language:'ru',phone:'+998901234567'});sb.track('click_telegram',{place:'form'});sb.track('contact_telegram',{});
const ev=sb.dataLayer.filter(a=>a[0]==='event').map(a=>[a[1],a[2]]);
const sel=ev.find(e=>e[0]==='select_tour');assert.deepEqual({...sel[1]},{tour_id:'2',language:'ru'});
assert.ok(ev.some(e=>e[0]==='click_telegram'));assert.equal(ev.some(e=>e[0]==='contact_telegram'),false);});
