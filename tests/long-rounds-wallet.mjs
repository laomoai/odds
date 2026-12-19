import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {roundWindow} from '../public/round-window.v1.mjs';
const stamp=s=>Date.parse(s)/1000, wallet='0x'+'c'.repeat(40),signer='0x'+'b'.repeat(40),cond='0x'+'a'.repeat(64);
test('4H windows match winter ET, daily handles ET noon and DST safely',()=>{
 assert.deepEqual(roundWindow('4h',Date.parse('2026-12-14T16:50Z')),{start:1797253200,end:1797267600});
 assert.deepEqual(roundWindow('1d',Date.parse('2026-12-14T16:50Z')),{start:1797181200,end:1797267600});
 assert.deepEqual(roundWindow('1d',Date.parse('2026-07-15T16:01Z')),{start:stamp('2026-07-15T16:00Z'),end:stamp('2026-07-16T16:00Z')});
 const spring=roundWindow('1d',Date.parse('2026-03-08T10:00Z')); assert.equal(spring.end-spring.start,23*3600);
 const fall=roundWindow('4h',Date.parse('2026-11-01T07:00Z')); assert.equal(fall.end-fall.start,5*3600);
 assert.equal(roundWindow('constructor'),null);
});
test('new rounds quote exactly one BTC, with matching target and book; Gamma wallet mapping is read-only',async()=>{
 const now=Date.parse('2026-12-14T16:50Z');const clock=Date.now;Date.now=()=>now;
 const network=globalThis.fetch;let mode='valid';const calls=[];
 globalThis.fetch=async (raw,opts)=>{
  const u=new URL(raw);calls.push(u.pathname);
  if(u.pathname==='/public-profile'){
   assert.equal(u.searchParams.get('address'),signer);assert.notEqual(opts.method,'POST');
   return mode==='valid'?Response.json({proxyWallet:wallet}):Response.json({name:'no account'},{status:404});
  }
  if(u.hostname==='gamma-api.polymarket.com'){
   const slug=u.pathname.split('/').at(-1), [,,p,t]=slug.split('-');
   const {start,end}=roundWindow(p,now);assert.equal(slug,'btc-updown-'+p+'-'+start);assert.equal(+t,start);
   const ds='https://data.chain.link/streams/btc-usd-twap-60s-streams';
   return Response.json({slug,startTime:new Date(start*1000).toISOString(),resolutionSource:ds,eventMetadata:{priceToBeat:46789},markets:[{slug,endDate:new Date(end*1000).toISOString(),closed:false,acceptingOrders:true,conditionId:cond,outcomes:['Up','Down'],clobTokenIds:['111','222'],resolutionSource:ds,feesEnabled:true,feeSchedule:{rate:.01,exponent:1}}]});
  }
  assert.equal(u.pathname,'/books');assert.deepEqual(JSON.parse(opts.body),[{token_id:'111'},{token_id:'222'}]);
  return Response.json(['111','222'].map(asset_id=>({asset_id,market:cond,timestamp:now,bids:[{size:50,price:.45}],asks:[{size:50,price:.55}]})));
 };
 const req=(path,init)=>worker.fetch(new Request('https://odds.laomo.app'+path,init),{});
 try{
  for(const p of ['4h','1d']){
   const rsp=await req('/api/odds?period='+p+'&book=BTC');assert.equal(rsp.status,200);
   const j=await rsp.json();assert.deepEqual(j.rows.map(x=>x.symbol),['BTC']);assert.ok(j.rows[0].up.value>1&&j.rows[0].down.value>1);assert.ok(j.book?.sides?.up);
   const target=await (await req('/api/target?symbol=BTC&period='+p)).json();assert.equal(target.target.price,46789);assert.equal(target.target.eventSlug,j.rows[0].eventSlug);
   assert.equal((await req('/api/orderbook?symbol=ETH&period='+p)).status,400);
  }
  const post=(origin='https://odds.laomo.app')=>req('/api/wallet-resolve',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({wallet:signer})});
  assert.deepEqual(await (await post()).json(),{wallet,signer});
  assert.equal((await post('https://external.example')).status,403);
  mode='invalid';assert.equal((await post()).status,404);
  assert.equal((await req('/api/wallet-resolve')).status,405);
 }finally{globalThis.fetch=network;Date.now=clock;}
});

