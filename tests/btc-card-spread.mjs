import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {btcCardSpread,cardSpreadLabel} from '../public/btc-card-spread.v1.mjs';
import {roundWindow,durations} from '../public/round-window.v1.mjs';
let now=Date.parse('2026-12-18T05:12:42Z');
Date.now=()=>now;
const source='https://data.chain.link/streams/btc-usd-twap-60s-streams';
const prices={'15m':44000,'1h':44670,'4h':44700,'1d':45690};
let historyCalls=0, release, pending=[];
const ctx={waitUntil:p=>pending.push(p)};
globalThis.fetch=async url=>{
  const u=new URL(url);
  if(u.hostname.startsWith('gamma')){
    const slug=u.pathname.split('/').at(-1),[symbol,,p,t]=slug.split('-'),w=roundWindow(p,now);
    if(symbol!=='btc')return new Response('',{status:404});
    assert.equal(+t,w.start);
    return Response.json({slug,resolutionSource:source,startTime:new Date(w.start*1000).toISOString(),eventMetadata:{priceToBeat:prices[p]},markets:[{slug,resolutionSource:source,endDate:new Date(w.end*1000).toISOString(),closed:false,acceptingOrders:true,conditionId:'0x'+'a'.repeat(64),outcomes:['Up','Down'],clobTokenIds:['1','2'],feesEnabled:false}]});
  }
  if(u.hostname==='clob.polymarket.com')return Response.json([]);
  assert.equal(u.pathname,'/api/crypto/price-history');
  assert.equal(u.searchParams.get('variant'),'fifteen');
  assert.equal(u.searchParams.get('twapLookbackSeconds'),'60');
  historyCalls++;
  if(historyCalls===1)await new Promise(r=>{release=r});
  return Response.json([{timestamp:now-1000,value:44577.25}]);
};
const get=(query)=>worker.fetch(new Request('https://odds.laomo.app/api/odds?'+query),{},ctx).then(r=>r.json());
const anchor='period=15m&btcRef=15m,1h,4h,1d';
assert.equal((await get(anchor)).btcReference,undefined);
assert.equal(historyCalls,1);
assert.equal((await get('period=1h')).btcReference,undefined);
assert.equal((await get(anchor)).btcReference,undefined);
assert.equal(historyCalls,1);
release();await Promise.all(pending);
const {btcReference:b}=await get(anchor);
for(const [p,v] of Object.entries(prices)){
 const spread=btcCardSpread(b,p,now);
 assert.equal(spread.target.price,v);
 assert.equal(spread.delta,44577.25-v);
}
assert.equal(historyCalls,1);
assert.deepEqual(cardSpreadLabel(577.25),{text:'+$577.25',sign:'up'});
assert.deepEqual(cardSpreadLabel(-1112.75),{text:'−$1,112.75',sign:'down'});
assert.deepEqual(cardSpreadLabel(-.002),{text:'$0.00',sign:'flat'});
assert.deepEqual(cardSpreadLabel(null),{text:'—',sign:'flat'});
assert.equal(btcCardSpread({...b,tick:{...b.tick,source:'gate'}},'15m',now).delta,null);
assert.equal(btcCardSpread(b,'1h',now+20000).delta,null);
assert.equal(btcCardSpread(b,'15m',Date.parse('2026-12-18T05:15:00Z')).target,null);
assert.equal((await get('period=15m&btcRef=foo')).btcReference,undefined);
now+=5000;await get(anchor);await Promise.all(pending);assert.equal(historyCalls,2);
console.log('Four cards share one quote; background fetch leaves order books unblocked; validates stale quote and exact market window.');
