import assert from 'node:assert/strict';
import {test} from 'node:test';
import worker from '../worker.mjs';
test('chart surfaces upstream 429 and longest Retry-After; live Gate backup still returns success',async()=>{
 const fetch=globalThis.fetch, warn=console.warn, events=[];
 console.warn=x=>events.push(JSON.parse(x));
 const req=new Request('https://odds.laomo.app/api/chart?symbol=BTC&period=5m&warmup=1');
 try {
  globalThis.fetch=async raw=>new Response('{}',{status:429,headers:{'Retry-After':new URL(raw).hostname==='api.gateio.ws'?'8':'12'}});
  const rate=await worker.fetch(req,{});
  assert.equal(rate.status,429);
  assert.equal(rate.headers.get('Retry-After'),'12');
  assert.equal(events[0].attempts.backup.retryAfter,12);
  globalThis.fetch=async raw=>new URL(raw).hostname==='api.gateio.ws'
    ?new Response('{}',{status:429})
    :Response.json([{t:Math.floor(Date.now()/300000)*300,o:'45000',h:'45008',l:'44995',c:'45001'}]);
  const ok=await worker.fetch(req,{});
  assert.equal(ok.status,200);
  assert.equal((await ok.json()).candles[0][4],45001);
 } finally{globalThis.fetch=fetch;console.warn=warn;}
});
