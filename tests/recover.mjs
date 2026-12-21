import assert from 'node:assert/strict';
import {estimate} from '../public/recover-calc.mjs';
import worker from '../worker.mjs';
const unit=estimate(200,[[.75,200]],.05,100);
assert.equal(unit.recovery.shares,135.03);
assert.ok(unit.recovery.net>=100);assert.ok(unit.options[0].floor===null);assert.equal(unit.options[1].floor,.678);
const split=estimate(200,[[.6,160],[.8,40]],.05,100);
assert.ok(split.recovery.shares>125&&split.recovery.shares<200);
assert.equal(estimate(200,[[.8,10]],.05,100).recovery,null);
assert.equal(estimate(200,null,null,100),null);

const hex=x=>BigInt(x).toString(16).padStart(64,'0');
const now=1797126007000,start=Math.floor(now/900000)*900,end=start+900,slug='btc-updown-15m-'+start;
const id='0x'+'1'.repeat(64), id2='0x'+'3'.repeat(64), wallet='0x'+'2'.repeat(40);
const orig=globalThis.fetch,oldNow=Date.now;
let clock=now, mode='normal',primary=0,backup=0,books=0;
const polygon='0x006F54F7f9A22e0000CC2AB60031000000ae9fEF';
const response=result=>Response.json({jsonrpc:'2.0',id:1,result});
try{
 Date.now=()=>clock;
 globalThis.fetch=async (input,opt={})=>{
   const url=new URL(input);
   if(url.hostname==='gamma-api.polymarket.com'){
     const target=url.pathname.split('/').at(-1),ts=Number(target.split('-').at(-1)), next=ts!==start;
     return Response.json({slug:target,startTime:new Date(ts*1000).toISOString(),markets:[{slug:target,endDate:new Date((ts+900)*1000).toISOString(),closed:false,acceptingOrders:true,outcomes:['Up','Down'],clobTokenIds:next?['333','444']:['111','222'],positionIds:next?['333','444']:['111','222'],version:'v2',conditionId:next?id2:id,feesEnabled:true,feeSchedule:{rate:.05,exponent:1}}]});
   }
   if(url.hostname==='polygon.drpc.org'||url.hostname==='polygon-bor-rpc.publicnode.com'){
     if(url.hostname==='polygon.drpc.org'){primary++;if(mode==='fallback')return new Response('',{status:429});}
     else backup++;
     if(mode==='error')throw Error('offline');
     const req=JSON.parse(opt.body);if(req.method==='eth_getBlockByNumber')return response({number:'0x123',timestamp:'0x'+Math.floor(clock/1000).toString(16)});
     assert.equal(req.method,'eth_call');assert.equal(req.params[1],'latest');
     assert.equal(req.params[0].to,polygon);
     assert.match(req.params[0].data,/^0x4e1273f4/);
     const next=clock>=end*1000;
     assert.ok(req.params[0].data.endsWith(next?hex(333)+hex(444):hex(111)+hex(222)));
     return response('0x'+hex(32)+hex(2)+hex(mode==='empty'?0:next?4500000:200000000)+hex(0));
   }
   if(url.hostname==='data-api.polymarket.com'){
     if(url.pathname==='/v2/status')return Response.json({data:{computed_at:new Date(clock).toISOString(),serving:{lag_seconds:2},ingestion:{min_synced_block:10,max_synced_block:12}}});
     const next=clock>=end*1000, condition=next?id2:id;
     assert.equal(url.searchParams.get('condition'),condition);
     assert.equal(url.searchParams.get('user'),wallet);
     const qty=next?4.5:200;
     const fill=(id,side,size,price)=>({id,proxy_wallet:wallet,condition_id:condition,token_id:next?'333':'111',type:'TRADE',side,size,price,usdc_size:size*(price+(side==='BUY'?1:-1)*.05*price*(1-price)),timestamp:Math.floor((clock-12000)/1000)});
     return Response.json({data:[fill('buy','BUY',qty+50,.4),fill('sell','SELL',50,.5)],pagination:{has_more:false,next_cursor:null}});
   }
   if(url.hostname==='clob.polymarket.com'){
     books++;
     if(mode==='cross'){clock=end*1000;return Response.json([]);}
     return Response.json([{asset_id:clock>=end*1000?'333':'111',market:mode==='badbook'?'wrong':clock>=end*1000?id2:id,asks:[],bids:[{price:'.75',size:'200'}],tick_size:'.01',min_order_size:'5',neg_risk:false}]);
   }
   throw Error('Unexpected host '+url.hostname);
 };
 const fire=(body={wallet,symbol:'BTC',period:'15m'},origin='https://odds.laomo.app')=>worker.fetch(new Request('https://odds.laomo.app/api/recover',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)}),{});
 assert.equal((await fire({wallet,symbol:'BTC',period:'15m'},'https://other.test')).status,403);
 assert.equal((await fire({wallet:'bogus',symbol:'BTC',period:'15m'})).status,400);
 const valid=await fire();
 assert.equal(valid.status,200);assert.equal(valid.headers.get('Cache-Control'),'no-store');
 const body=await valid.json();assert.equal(body.positions.length,1);assert.equal(body.positions[0].size,200);
 assert.deepEqual(body.positions[0].bids,[[.75,200]]);assert.deepEqual(body.positions[0].principal,{amount:78.625});
 assert.equal(body.positions[0].asset,'111');assert.equal(body.positions[0].tick,.01);assert.equal(body.source,'polygon');
 assert.equal(body.fee,.05);assert.equal(body.condition,id);assert.ok(!JSON.stringify(body).includes(wallet));
 assert.equal(primary,1);assert.equal(backup,0);
 mode='fallback';assert.equal((await (await fire()).json()).positions[0].size,200);
 assert.equal(primary,2);assert.equal(backup,1);
 mode='empty';let prevBooks=books;assert.deepEqual((await (await fire()).json()).positions,[]);assert.equal(books,prevBooks);assert.equal(primary,2);
 mode='badbook';const bad=await(await fire()).json();assert.equal(bad.positions[0].size,200);assert.equal(bad.positions[0].tick,null);assert.equal(bad.positions[0].asset,null);
 mode='error';assert.equal((await fire()).status,503);
 mode='cross';clock=end*1000-500;const cross=await(await fire()).json();assert.equal(cross.ready,false);assert.deepEqual(cross.positions,[]);
 mode='normal';clock=end*1000+2000;const next=await(await fire()).json();assert.equal(next.condition,id2);assert.equal(next.positions[0].asset,'333');assert.equal(next.positions[0].size,4.5);
}finally{globalThis.fetch=orig;Date.now=oldNow}
console.log('Recovery math, Polygon fallback, zero versus unavailable, book isolation, live round rollover and privacy passed.');
