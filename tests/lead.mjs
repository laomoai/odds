import assert from 'node:assert/strict';
import worker,{currentLead,market,assets} from '../worker.mjs';
const start=1797004800,end=start+3600,now=start*1000+24000;
const source=s=>'https://data.chain.link/streams/'+s.toLowerCase()+'-usd-twap-60s-streams';
const ref={source:source('ETH'),target:1439.9400871308387};
const tick={source:ref.source,at:now-500,price:1440};
for(const [price,side] of [[1440,'up'],[1439,'down'],[ref.target,'even']]){
 assert.equal(currentLead(ref,{...tick,price},start,end,now)?.side,side);
}
for(const invalid of [{...tick,source:source('BTC')},{...tick,at:now-8000},{...tick,at:start*1000-1},{...tick,at:now+1},{...tick,price:null},null]){
 assert.equal(currentLead(ref,invalid,start,end,now),null);
}
assert.equal(currentLead(ref,tick,start,end,end*1000),null);
Date.now=()=>now;
const id=s=>'0x'+String(assets.indexOf(s)+1).repeat(64);
const sourceBody=(s,slug)=>({slug,resolutionSource:source(s),startTime:new Date(start*1000).toISOString(),eventMetadata:{priceToBeat:ref.target},markets:[{slug,resolutionSource:source(s),endDate:new Date(end*1000).toISOString(),closed:false,acceptingOrders:true,conditionId:id(s),outcomes:['Up','Down'],clobTokenIds:[String(assets.indexOf(s)*2+1),String(assets.indexOf(s)*2+2)],feesEnabled:false}]});
const x=sourceBody('ETH','eth-updown-1h-'+start);x.markets[0].resolutionSource='https://example.com';
assert.equal(market(x,x.slug,start,end).reference,null);
globalThis.fetch=async (url,opts)=>{
 const u=new URL(url);
 if(u.hostname==='gamma-api.polymarket.com'){
  const slug=u.pathname.split('/').at(-1);
  return Response.json(sourceBody(slug.split('-')[0].toUpperCase(),slug));
 }
 const tokens=JSON.parse(opts.body);
 return Response.json(tokens.map(({token_id})=>({asset_id:token_id,market:id(assets[Math.floor((Number(token_id)-1)/2)]),timestamp:now,asks:[{price:.5,size:12}],bids:[]})));
};
const req=new Request('https://odds.laomo.app/api/odds?period=1h');
const response=await (await worker.fetch(req,{PUBLIC_REFERENCE:{fetch:async (url,options)=>{
 assert.equal(new URL(url).pathname,'/latest');
 assert.equal(JSON.parse(options.body).sources.length,7);
 return Response.json({ticks:{[ref.source]:tick}});
}}})).json();
assert.deepEqual(response.rows.find(x=>x.symbol==='ETH').lead,{side:'up',at:tick.at});
assert.equal(response.rows.find(x=>x.symbol==='BTC').lead,null);
assert.equal(response.rows.find(x=>x.symbol==='ETH').up.value,2);
console.log('PASS: round Gamma reference and source; UP/DOWN/tie; stale/mismatched/before-open/after-close hidden; odds retained');
