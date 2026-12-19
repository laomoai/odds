import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collect,statusFresh,summarizeWallet} from '../wallet-history.mjs';
import {escapeHtml,reviewScope,reviewMetrics} from '../public/review-wallet-math.v1.mjs';
import worker from '../worker.mjs';

const A='0x'+'a'.repeat(40),B='0x'+'b'.repeat(40),id=c=>'0x'+c.repeat(64);
const now=1797238800000, T=now/1000, from=now-1000*86400;
function trade({c='1',token='1',timestamp,qty,price,side='BUY',slug='btc-updown-15m-1797237900',title='BTC',...p}){
 return {proxy_wallet:A,condition_id:id(c),token_id:token,timestamp,size:qty,price,side,usdc_size:price*qty,slug,event_slug:slug,title,type:'TRADE',...p};
}
function snapshot({c,token,at,t,stage='CLOSED',...p}){
 return {proxy_wallet:A,condition_id:id(c),token_id:token,last_event_at:at,status:stage,current_size:stage==='CLOSED'?0:6,realized_pnl:t,...p};
}
function assemble(activity,positions=[],extra={}){
 return summarizeWallet({activity,positions,combos:[],from,to:now,complete:true,fresh:true,...extra});
}
test('wallet ledger includes sports and crypto, recognizes cross-window partial sale without charging remaining basis',()=>{
 const v=assemble([
   trade({timestamp:T-90_000,qty:10,price:.4}),
   trade({timestamp:T-800,qty:4,price:.65,side:'SELL'}),
   trade({c:'2',token:'2',timestamp:T-400,qty:6,price:.75,slug:'sports-example',title:'Sports',category:'sports'}),
   trade({c:'2',token:'2',timestamp:T-200,qty:6,price:.25,side:'SELL',slug:'sports-example',title:'Sports',category:'sports'}),
   trade({c:'3',token:'3',timestamp:T-300,qty:6,price:.5,slug:'eth-updown-1h-1797238800',title:'ETH'})
 ],[snapshot({c:'1',token:'1',at:T-800,t:1,stage:'OPEN',unrealized_pnl:.1}),snapshot({c:'2',token:'2',at:T-200,t:-3}),snapshot({c:'3',token:'3',at:T-300,t:0,stage:'OPEN'})]);
 assert.equal(v.markets.length,3);assert.equal(v.total,-2);assert.equal(v.markets.find(m=>m.symbol==='BTC').pnl,1);
 assert.equal(v.markets.find(m=>m.symbol==='ETH').pnl,null);
 assert.equal(v.markets.find(m=>m.category==='体育').pnl,-3);
 assert.equal(v.streak,null,'no verified prior winning anchor');
 assert.equal(reviewMetrics(reviewScope(v.markets,'体育','Sports')).pnl,-3);
});
test('linked wallet win cannot reset one exact-address loss; distinct same-transaction fills count',async()=>{
 const rows=[
  trade({timestamp:T-550,qty:2,price:.3,id:'buy-a',transaction_hash:'same'}),
  trade({timestamp:T-550,qty:2,price:.3,id:'buy-b',transaction_hash:'same'}),
  trade({timestamp:T-500,qty:4,price:.7,side:'SELL',id:'sell-a'}),
  trade({c:'2',token:'2',timestamp:T-400,qty:3,price:.7,id:'buy-c',slug:'sports-example',title:'Sports'}),
  trade({c:'2',token:'2',timestamp:T-300,qty:3,price:.1,side:'SELL',id:'sell-c',slug:'sports-example',title:'Sports'})
 ];
 const get=async(_,q)=>q.get('cursor')?{data:[rows[3],rows[4]],pagination:{next_cursor:null,has_more:false}}:
   {data:[...rows.slice(0,4),{...rows[0],proxy_wallet:B,id:'win-linked'}],pagination:{next_cursor:'next',has_more:true}};
 const read=await collect(get,'/activity',{user:A},A);
 assert.equal(read.complete,true);assert.equal(read.rows.length,6);assert.ok(read.rows.every(r=>r.proxy_wallet===A));
 const v=assemble(read.rows,[snapshot({c:'1',token:'1',at:T-500,t:1.6}),snapshot({c:'2',token:'2',at:T-300,t:-1.8})]);
 assert.deepEqual(v.rounds.map(r=>r.pnl),[-1.8,1.6]);assert.equal(v.streak,1);
 assert.equal(v.markets.find(m=>m.symbol==='BTC').fills.length,3);
 assert.equal(assemble(read.rows,[snapshot({c:'1',token:'1',at:T-500,t:1.6})],{fresh:false}).streak,null);
});
test('partial pages, unknown wallet identity and stale source never masquerade as complete',async()=>{
 const r=trade({timestamp:T-50,qty:1,price:.3});
 const read=await collect(async(_,q)=>{if(q.get('cursor'))throw Object.assign(Error(),{status:429});return {data:[r],pagination:{next_cursor:'next',has_more:true}};},'/activity',{},A);
 assert.equal(read.complete,false);assert.equal(read.reason,'rate');assert.equal(read.rows.length,1);
 const bad=await collect(async()=>({data:[{...r,proxy_wallet:null}],pagination:{next_cursor:null,has_more:false}}),'/activity',{},A);
 assert.equal(bad.reason,'scope');assert.equal(bad.rows.length,0);
 const p=assemble(read.rows,[],{complete:false});assert.equal(p.streak,null);assert.equal(p.total,null);assert.equal(p.markets.length,1);
 const health={computed_at:new Date(now).toISOString(),serving:{lag_seconds:1},ingestion:{min_synced_block:1000,max_synced_block:1001}};
 assert.equal(statusFresh(health,now),true);assert.equal(statusFresh(health,now+121000),false);
 assert.equal(statusFresh({...health,ingestion:{min_synced_block:900,max_synced_block:1000}},now),false);
});
test('redeem market quantity once; do not treat split, conversion, or unknown combo as verified profit',()=>{
 const buy=trade({timestamp:T-900,qty:4,price:.25,id:'buy'});
 const redeem={...buy,id:'redeem',timestamp:T-100,type:'REDEEM',usdc_size:4,side:null};
 const split=trade({c:'2',token:'2',timestamp:T-400,qty:4,price:.25,slug:'sports-example',type:'SPLIT'});
 const v=assemble([buy,redeem,redeem,split],[],{combos:[{proxy_wallet:A,id:'combo-1',combo_condition_id:id('3'),timestamp:T-555,amount_usdc:3,type:'MINT'}]});
 assert.equal(v.total,3);assert.equal(v.markets.find(r=>r.symbol==='BTC').fills.length,2);
 assert.equal(v.markets.filter(r=>r.pnl===null).length,2);assert.equal(v.streak,null);
 assert.equal(escapeHtml('<img src=x onerror="x">&'),'&lt;img src=x onerror=&quot;x&quot;&gt;&amp;');
});
test('wallet HTTP handlers reject cross-origin, invalid wallets and excessive dates',async()=>{
 const send=(path,body,origin='https://odds.laomo.app')=>worker.fetch(new Request('https://odds.laomo.app/api/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),{});
 assert.equal((await send('wallet-review',{wallet:A,days:10})).status,400);
 assert.equal((await send('wallet-risk',{wallet:'invalid'})).status,400);
 assert.equal((await send('wallet-review',{wallet:A},'https://cross-origin.example')).status,403);
});

test('official fully resolved dust and wallet movements do not distort historical realized totals',()=>{
 const buy=trade({timestamp:T-600,qty:1.11111,price:.9,id:'dust-buy'});
 const sell=trade({timestamp:T-400,qty:1.11,price:.98,side:'SELL',id:'dust-sell'});
 const deposit={proxy_wallet:A,type:'DEPOSIT',timestamp:T-350,usdc_size:500};
 const fees={proxy_wallet:A,type:'MAKER_REBATE',timestamp:T-300,usdc_size:25};
 const closed=snapshot({c:'1',token:'1',at:T-100,t:.0828,current_size:.0011,current_price:1,total_pnl:.0828,redeemable:true,first_entry_at:T-600});
 const data=assemble([buy,sell,deposit,fees],[closed]);
 assert.equal(data.total,.0828);assert.equal(data.markets.length,1);assert.equal(data.cashMovements.length,2);
 assert.equal(data.markets[0].stage,'closed');assert.equal(data.streak,0);
 const capped=assemble([buy,sell],[closed],{complete:false,activityComplete:false,activityWatermark:(T-700)*1000});
 assert.equal(capped.total,.0828);assert.equal(capped.streak,null);
 const tooRecent=assemble([buy,sell],[closed],{complete:false,activityComplete:false,activityWatermark:(T-500)*1000});
 assert.equal(tooRecent.total,null);
});
