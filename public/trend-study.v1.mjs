import {symbolsFor} from './market-scope.v1.mjs';
import {total,amounts} from './review-model.v1.mjs';
export const frames=[['1H','15M',900,4],['15M','5M',300,3],['4H','1H',3600,4]];
const lookback=36;
export function entryOf(r){
 if(!symbolsFor('15m').includes(r.symbol)||r.category!=='加密'||!r.period||!Number.isFinite(r.entry))return null;
 const buys=r.fills.filter(f=>f.kind==='TRADE'&&f.side==='BUY');
 const sides=new Set(buys.map(b=>b.outcome?.toUpperCase()));
 const side=[...sides][0];
 if(sides.size!==1||!['UP','DOWN'].includes(side)||!buys.some(b=>b.at===r.entry)||
  r.fills.some(f=>!['TRADE','REDEEM'].includes(f.kind)||f.kind==='TRADE'&&f.outcome?.toUpperCase()!==side))return null;
 return {side,at:Math.floor(r.entry/1000)};
}
// Only confirmed, five-bar swing points on fully closed candles.
export function structure(candles){
 const highs=[],lows=[];
 for(let i=2;i<candles.length-2;i++){
  const b=candles[i],near=[-2,-1,1,2].map(d=>candles[i+d]);
  if(near.every(a=>b.h>a.h))highs.push(b);
  if(near.every(a=>b.l<a.l))lows.push(b);
 }
 if(highs.length<2||lows.length<2)return {trend:'不明确'};
 const [h1,h2]=highs.slice(-2).map(b=>b.h),[l1,l2]=lows.slice(-2).map(b=>b.l);
 const last=candles.at(-1).c;
 const trend=h2>h1&&l2>l1&&last>=l2?'上涨':h2<h1&&l2<l1&&last<=h2?'下跌':'震荡';
 return {trend,h1,h2,l1,l2};
}
export function classify(entry,map,frame){
 const [,,step,k]=frames[frame],big=k*step,end=Math.floor(entry.at/big)*big,small=Math.floor(entry.at/step)*step;
 const bars=[];
 for(let t=end-big*lookback;t<end;t+=big){
  const group=Array.from({length:k},(_,j)=>map.get(t+j*step));
  if(group.some(x=>!x))return null;
  bars.push({h:Math.max(...group.map(v=>v.h)),l:Math.min(...group.map(v=>v.l)),c:group.at(-1).c});
 }
 const info=structure(bars),up=info.trend==='上涨',down=info.trend==='下跌';
 const align=!up&&!down?info.trend:up===(entry.side==='UP')?'顺势':'逆势';
 const [a,b,c]=[3,2,1].map(j=>map.get(small-j*step));
 let pull='—';
 if(a&&b&&c&&(up||down)){
  const sign=up?1:-1;
  const against=(b.c-a.c)*sign<0;
  if(against&&(up?c.c>b.h:c.c<b.l))pull=up?'回落后转强':'反弹后转弱';
  else if((c.c-b.c)*sign<0)pull=up?'回落中':'反弹中';
  else if(against)pull='回调待确认';
  else pull='同向延续';
 }
 return {...entry,...info,align,pull,end,small};
}
export async function loadTrends(rows,frame,signal){
 const [,tf,step,k]=frames[frame],groups=new Map(),result=new Map();
 for(const row of rows){
  const e=entryOf(row);if(!e)continue;
  if(!groups.has(row.symbol))groups.set(row.symbol,[]);
  groups.get(row.symbol).push({row,e});
 }
 const jobs=[];
 for(const [symbol,list] of groups){
  let run;
  for(const item of list.sort((a,b)=>a.e.at-b.e.at)){
   const end=Math.floor(item.e.at/step)*step;
   if(!run||end-run.from>1850*step){
    run={symbol,from:Math.floor(end/(step*k))*step*k-lookback*k*step,to:end,items:[]};jobs.push(run);
   }
   run.to=end;run.items.push(item);
  }
 }
 async function worker(){
  while(jobs.length&&!signal.aborted){
   const {symbol,from,to,items}=jobs.shift();
   try{
    const period=tf.toLowerCase(),query=new URLSearchParams({symbol,period,from,to});
    let bars;
    try{
     const res=await fetch('/api/trend-bars?'+query,{signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
     if(res.status===429)continue;
     if(res.ok){
      const j=await res.json();
      if(j.symbol===symbol&&j.period===period&&Array.isArray(j.bars)&&j.bars.length)bars=j.bars;
     }
    }catch{}
    if(!bars&&!signal.aborted){
     const q=new URLSearchParams({contract:symbol+'_USDT',interval:period,from,to:to-1});
     const res=await fetch('https://fx-api.gateio.ws/api/v4/futures/usdt/candlesticks?'+q,{
      mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(5500)])});
     if(!res.ok)continue;
     bars=(await res.json()).map(r=>[Number(r.t),Number(r.h),Number(r.l),Number(r.c)]);
    }
    if(signal.aborted||!bars||bars.length>2000)continue;
    const map=new Map();
    for(const [t,h,l,c] of bars){
     if(!Number.isSafeInteger(t)||t%step||t<from||t>=to||map.has(t)||![l,c,h].every(Number.isFinite)||!(0<l&&l<=c&&c<=h))throw Error('invalid candle');
     map.set(t,{h,l,c});
    }
    for(const {row,e} of items){const v=classify(e,map,frame);if(v)result.set(row,v)}
   }catch{}
  }
 }
 await Promise.all([worker(),worker(),worker()]);
 return result;
}
// For a single side with no subsequent buying, compare fixed purchases to
// holding to expiry. Never infer the winning side from a price chart.
export function holdComparison(o){
 const r=o?.market;
 if(!r||o.recovered!==true||o.tail==null||r.stage!=='closed'||r.calculation!=='official'||!Number.isFinite(r.pnl))return null;
 const trades=r.fills.filter(f=>f.kind==='TRADE');
 if(!trades.length||trades.some(f=>f.token!==o.asset||!(f.qty>0))||r.fills.some(f=>!['TRADE','REDEEM'].includes(f.kind)))return null;
 const buys=trades.filter(f=>f.side==='BUY'),sells=trades.filter(f=>f.side==='SELL');
 const buy=amounts(buys,'BUY'),sell=amounts(sells,'SELL');
 if(!buys.length||!sells.length||buy==null||sell==null||buys.some(f=>f.at>o.at)||sells.some(f=>f.at<Math.floor(o.at/1000)*1000))return null;
 const qty=total(buys,f=>f.qty),left=qty-total(sells,f=>f.qty);
 if(left<.01||Math.abs(qty-o.size)>.000003||Math.abs(sell+o.tail-buy-r.pnl)>.00001)return null;
 // Residual payout must be explicit or an independently reconciled losing redemption.
 const payouts=r.fills.filter(f=>f.kind==='REDEEM');
 if(!payouts.length||payouts.some(f=>f.value==null)||Math.abs(total(payouts,f=>f.value)-o.tail)>.00001)return null;
 if(o.tail!==0&&Math.abs(left-o.tail)>.00001)return null;
 if(o.tail===0&&Math.abs(total(payouts,f=>f.qty||0)-left)>.00001)return null;
 const hold=(o.tail>0?qty:0)-buy;
 return {hold,saved:r.pnl-hold};
}
