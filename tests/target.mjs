import assert from 'node:assert/strict';
import worker from '../worker.mjs';
let now=1797217200000+21000;
Date.now=()=>now;
let calls=0;
const spans={'15m':900,'1h':3600};
const source=s=>`https://data.chain.link/streams/${s.toLowerCase()}-usd-twap-60s-streams`;
globalThis.fetch=async url=>{
 const u=new URL(url);
 if(u.hostname==='gamma-api.polymarket.com'){
  const slug=u.pathname.split('/').at(-1),[s,_,p,t]=slug.split('-'),start=Number(t),end=start+spans[p];
  const ref=s==='doge'?'https://invalid.example/feed':source(s);
  return Response.json({slug,resolutionSource:ref,startTime:new Date(start*1000).toISOString(),
    eventMetadata:s==='eth'?{priceToBeat:1450.897}:null,markets:[{slug,resolutionSource:ref,endDate:new Date(end*1000).toISOString(),closed:false,acceptingOrders:true,conditionId:'0x'+'c'.repeat(64),outcomes:['Up','Down'],clobTokenIds:['123','456'],feesEnabled:false}]});
 }
 assert.equal(u.origin,'https://polymarket.com');assert.equal(u.pathname,'/api/crypto/crypto-price');
 const q=u.searchParams,s=q.get('symbol'),p=q.get('variant')==='onehour'?'1h':'15m',d=spans[p],start=Math.floor(now/1000/d)*d;
 assert.equal(q.get('variant'),p==='1h'?'onehour':'fifteen');
 assert.equal(q.get('twapEnabled'),'true');assert.equal(q.get('twapLookbackSeconds'),'60');
 assert.equal(Date.parse(q.get('eventStartTime')),start*1000);assert.equal(Date.parse(q.get('endDate')),(start+d)*1000);
 calls++;
 return Response.json({openPrice:p==='1h'?47800:47650,timestamp:s==='SOL'?now-900000:now,completed:false,incomplete:true});
};
const request=(s,p)=>worker.fetch(new Request('https://odds.laomo.app/api/target?symbol='+s+'&period='+p),{}).then(r=>r.json());
assert.equal((await request('BTC','15m')).target.price,47650);
assert.equal((await request('BTC','15m')).target.price,47650);
assert.equal(calls,1);
assert.equal((await request('BTC','1h')).target.price,47800);
assert.equal((await request('ETH','15m')).target.price,1450.897);
assert.equal((await request('DOGE','15m')).target,null);
assert.equal(calls,2);
assert.equal((await request('SOL','15m')).target,null);
now+=900000;
assert.equal((await request('BTC','15m')).target.start,1797218100);
assert.equal(calls,4);
console.log('PASS: verified official round, TWAP parameters, missing feeds and rollover');
