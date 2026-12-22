import {test} from 'node:test';
import assert from 'node:assert/strict';
import {entryOf,classify,holdComparison,frames} from '../public/trend-study.v1.mjs';
import {trendBars} from '../trend-bars.mjs';
const end=1797004800;
function sample(frame,sign=-1){
 const [,,step,k]=frames[frame],map=new Map();
 for(let i=-36;i<0;i++){
  const c=1000+i*sign*2+Math.sin(i*Math.PI/4)*12;
  for(let j=0;j<k;j++)map.set(end+(i*k+j)*step,{h:c+1+j/10,l:c-1-j/10,c});
 }
 map.set(end,{h:1000,l:996,c:997});
 map.set(end+step,{h:1004,l:998,c:1003});
 map.set(end+2*step,{h:1004,l:994,c:995});
 return map;
}
test('closed bars only, no future information, lower highs and lows, separate small pullback',()=>{
 for(const [frame,[,,step,k]] of frames.entries()){
  const map=sample(frame),e={at:end+step*2+10,side:'UP'};
  const s=classify(e,map,frame);
  assert.equal(s.trend,'下跌');assert.equal(s.pull,'反弹中');assert.equal(s.align,'逆势');
  const future=map.get(end+2*step);map.set(end+2*step,{h:6000,l:1,c:5000});
  assert.deepEqual(classify(e,map,frame),s);
  map.set(end+2*step,future);
  if(k===4)assert.equal(classify({at:end+step*3,side:'DOWN'},map,frame).pull,'反弹后转弱');
  assert.equal(classify({...e,side:'DOWN'},map,frame).align,'顺势');
  assert.equal(classify(e,sample(frame,1),frame).align,'顺势');
  map.delete(end-step);assert.equal(classify(e,map,frame),null);
 }
});
test('exclude mixed and truncated entries',()=>{
 const row={entry:100,symbol:'BTC',period:'15m',category:'加密',fills:[{at:100,kind:'TRADE',outcome:'Up',side:'BUY'}]};
 assert.equal(entryOf(row).side,'UP');
 assert.equal(entryOf({...row,entry:5}),null);
 row.fills.push({...row.fills[0],outcome:'Down'});assert.equal(entryOf(row),null);
});
test('comparison uses residual payout evidence and single-side cash reconciliation',()=>{
 const market={stage:'closed',calculation:'official',pnl:5.12,fills:[{token:'1',at:1000,kind:'TRADE',side:'BUY',qty:20,value:10.05},{token:'1',at:4000,kind:'TRADE',side:'SELL',qty:15,value:10.17},{kind:'REDEEM',qty:5,value:5}]};
 const o={market,asset:'1',at:2000,recovered:true,tail:5,size:20};
 assert.equal(holdComparison(o).saved.toFixed(2),'-4.83');
 market.fills[2].value=o.tail=0;market.pnl=.12;assert.equal(holdComparison(o).saved.toFixed(2),'10.17');
 market.fills.pop();assert.equal(holdComparison(o),null);
});
test('reject out-of-range candle requests',async()=>{
 for(const s of ['BTC&period=1s','bad&period=1h','BTC&period=1h'])assert.equal((await trendBars(new URLSearchParams('symbol='+s+'&from='+end+'&to='+(end+3600*2100)),['BTC'])).status,400);
});
test('cloud failure falls back to anonymous public candles, never forwards account data',async()=>{
 const {loadTrends}=await import('../public/trend-study.v1.mjs');
 const old=globalThis.fetch,requests=[];
 try{
  globalThis.fetch=async(url,opts)=>{
   requests.push(url);
   if(url.startsWith('/'))return new Response(null,{status:503});
   assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
   const bars=[...sample(0)].filter(([t])=>t<end+1800).map(([t,r])=>({t,...r}));
   return Response.json(bars);
  };
  const entry=(end+1810)*1000;
  const row={key:'sensitive',symbol:'BTC',period:'15m',category:'加密',entry,fills:[{at:entry,side:'BUY',kind:'TRADE',outcome:'Up'}]};
  const out=await loadTrends([row],0,new AbortController().signal);
  assert.equal(out.get(row)?.align,'逆势');assert.equal(requests.length,2);
  assert.ok(requests.every(s=>!s.includes('sensitive')));
 }finally{globalThis.fetch=old}
});
