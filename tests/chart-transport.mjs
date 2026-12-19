import assert from 'node:assert/strict';
import {createChartTransport} from '../public/chart-transport.v2.mjs';
let t=Date.parse('2026-12-18T06:30:12Z');
let mode='ok',routes=[];
const start=()=>Math.floor(t/60000)*60;
const get=createChartTransport({now:()=>t,utc:()=>t,fetcher:async(url,opts)=>{
 routes.push(url);
 if(url.startsWith('/'))return Response.json({backup:true});
 const u=new URL(url);
 assert.equal(u.origin,'https://fx-api.gateio.ws');
 assert.equal(u.searchParams.get('limit'),'148');
 assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
 if(mode==='disconnect')throw new TypeError('Failed to fetch');
 if(mode==='limit')return new Response(null,{status:429,headers:{'Retry-After':'37'}});
 return Response.json([{t:start(),o:'44750',h:'44754',l:'44742',c:'44751'}]);
}});
assert.equal((await get('BTC','1m')).data.start,start());assert.equal(routes.length,1);
mode='disconnect';assert.equal((await get('BTC','5m')).via,'cloud');assert.match(routes.at(-1),/^\/api\/chart/);
routes=[];t+=1400;assert.equal((await get('BTC','1m')).via,'cloud');assert.equal(routes.length,1);
t+=46000;mode='limit';routes=[];const r=await get('BTC','1m');assert.equal(r.response.status,429);assert.equal(r.response.headers.get('Retry-After'),'37');
assert.equal((await get('BTC','5m')).response.status,429);assert.equal(routes.length,1);
t+=38000;mode='ok';assert.equal((await get('BTC','1m')).via,'local');
await assert.rejects(get('not-real','5m'));
console.log('Gate direct validation, retries/backoff, and cloud fallback passed.');

t+=5000;let hits=0, finish;const concurrent=createChartTransport({now:()=>t,utc:()=>t,fetcher:async()=>{hits++;await new Promise(r=>{finish=r;});return Response.json([{t:start(),o:'2',h:'3',l:'1',c:'2'}]);}});
const chart=concurrent('BTC','1m'),risk=concurrent('BTC','1m');
assert.equal(hits,1);finish();const [a,b]=await Promise.all([chart,risk]);assert.equal(a.data,b.data);
assert.equal((await concurrent('BTC','1m')).via,'local');assert.equal(hits,1);
