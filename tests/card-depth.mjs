import assert from 'node:assert/strict';
import worker,{assets} from '../worker.mjs';
const start=1797219000,end=start+900,now=start*1000+20000;Date.now=()=>now;
const id=i=>'0x'+String(i+1).repeat(64);
let reads=0;
globalThis.fetch=async (url,opts)=>{
 const u=new URL(url);
 if(u.hostname.startsWith('gamma-')){
  const slug=u.pathname.split('/').at(-1),i=assets.indexOf(slug.split('-')[0].toUpperCase());
  return Response.json({slug,startTime:new Date(start*1000).toISOString(),markets:[{slug,endDate:new Date(end*1000).toISOString(),closed:false,acceptingOrders:true,conditionId:id(i),outcomes:['Up','Down'],clobTokenIds:[String(i*2+1),String(i*2+2)],feesEnabled:false}]});
 }
 reads++;
 return Response.json(JSON.parse(opts.body).map(({token_id})=>({asset_id:token_id,market:id(Math.floor((Number(token_id)-1)/2)),timestamp:now,min_order_size:'5',tick_size:'.01',asks:[{price:'.87',size:'10'}],bids:[{price:'.84',size:'250'},{price:'.85',size:'80'},{price:'.86',size:'40'},{price:'.81',size:'2'}]})));
};
const read=arg=>worker.fetch(new Request('https://odds.laomo.app/api/odds?period=15m'+arg),{}).then(r=>r.json());
const plain=await read('');assert.equal(Object.hasOwn(plain,'book'),false);assert.equal(Object.hasOwn(plain,'books'),false);assert.equal(Object.hasOwn(plain,'markets'),false);
const o=await read('&book=BTC&preview=ETH'),a=o.rows.find(r=>r.symbol==='BTC');
assert.equal(reads,1);assert.equal(o.preview.condition,id(assets.indexOf('ETH')));
assert.deepEqual(o.preview.sides.up,{checkedAt:now,asks:[[.87,10]],minOrder:5,tick:.01});
assert.equal(o.book.condition,a.condition);assert.equal(o.book.end,o.end);
assert.equal(o.book.sides.up.checkedAt,a.up.checkedAt);
assert.deepEqual(o.book.sides.up.bids,[[.86,40],[.85,80],[.84,250]]);
assert.equal(a.up.depth.shares,120);assert.equal(a.up.depth.floor,.85);
assert.equal((await read('&book=OTHER')).book,null);assert.equal(reads,1);
console.log('PASS: one CLOB snapshot serves card aggregate and three exact bid levels');
