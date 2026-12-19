import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {roundWindow} from '../public/round-window.v1.mjs';
const initial=Date.parse('2026-12-18T05:07:42Z');
let now=initial;
Date.now=()=>now;
const source='https://data.chain.link/streams/btc-usd-twap-60s-streams';
const variants={'15m':'fifteen','1h':'onehour','4h':'fourhour','1d':'daily'};
const counts={},base={'15m':44550,'1h':44670,'4h':45150,'1d':45690};let unavailable=false;
globalThis.fetch=async url=>{
 const u=new URL(url);
 if(u.hostname==='gamma-api.polymarket.com'){
  const slug=u.pathname.split('/').at(-1),[symbol,,period,t]=slug.split('-'),{start,end}=roundWindow(period,now);
  assert.equal(Number(t),start);
  return Response.json({slug,resolutionSource:source,startTime:new Date(start*1000).toISOString(),eventMetadata:{priceToBeat:base[period]},
    markets:[{slug,resolutionSource:source,endDate:new Date(end*1000).toISOString(),closed:false,acceptingOrders:true,conditionId:'0x'+'a'.repeat(64),outcomes:['Up','Down'],clobTokenIds:['1','2'],feesEnabled:false}]});
 }
 assert.equal(u.origin,'https://polymarket.com');assert.equal(u.pathname,'/api/crypto/price-history');
 const q=u.searchParams,p=Object.keys(variants).find(x=>variants[x]===q.get('variant')),{start,end}=roundWindow(p,now);
 assert.equal(q.get('symbol'),'BTC');assert.equal(q.get('twapEnabled'),'true');assert.equal(q.get('twapLookbackSeconds'),'60');
 assert.equal(Date.parse(q.get('eventStartTime')),start*1000);assert.equal(Date.parse(q.get('endDate')),end*1000);
 counts[p]=(counts[p]??0)+1;
 return Response.json([{timestamp:start*1000-1,value:99999},{timestamp:now-(unavailable?19000:2000),value:44577.25}]);
};
const query=(period, symbol='BTC',live=1)=>worker.fetch(new Request('https://odds.laomo.app/api/target?symbol='+symbol+'&period='+period+'&live='+live),{}).then(r=>r.json());
for(const [p,target] of Object.entries(base)){
 const r=await query(p);assert.equal(r.target.price,target);assert.equal(r.tick.price-target,44577.25-target);
 assert.equal(r.target.eventSlug,'btc-updown-'+p+'-'+roundWindow(p,now).start);
 assert.equal((await query(p)).tick.price,44577.25);assert.equal(counts[p],1);
}
assert.equal((await query('15m','ETH')).tick,null);assert.equal((await query('4h','BTC',0)).tick,null);
now+=20000;unavailable=true;assert.equal((await query('1h')).tick,null);
now=Date.parse('2026-12-18T05:15:01Z');assert.equal((await query('15m')).tick,null);
console.log('BTC all four periods: verified round, source, cache isolation, stale/rollover protection.');
