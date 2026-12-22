const round=n=>Math.round(n*1e6)/1e6;
export const total=(rs,fn=r=>r.pnl)=>round(rs.reduce((n,r)=>n+fn(r),0));
export function amounts(fills,side){
 const list=fills.filter(f=>side==='REDEEM'?f.kind===side:f.kind==='TRADE'&&f.side===side);
 return list.length&&list.every(f=>Number.isFinite(f.value)&&f.value>=0)?total(list,f=>f.value):null;
}
export function metrics(rows){
 const known=rows.filter(r=>Number.isFinite(r.pnl)),closed=known.filter(r=>r.stage==='closed'&&r.calculation==='official');
 const losses=closed.filter(r=>r.pnl<0).sort((a,b)=>a.pnl-b.pnl),wins=closed.filter(r=>r.pnl>0);
 const grouped=new Map();
 for(const r of known)for(const e of r.pnlEvents){
  const p=grouped.get(e.at)||{at:e.at,n:0,rows:new Set()};
  p.n=round(p.n+e.pnl);p.rows.add(r);grouped.set(e.at,p);
 }
 const points=Array.from(grouped.values()).sort((a,b)=>a.at-b.at);
 let top=0,peak=-1,drop=0,from=-1,to=-1,net=0;
 points.forEach((p,i)=>{
  net=round(net+p.n);p.net=net;
  if(net>=top){peak=i;top=net}
  if(round(top-net)>drop){drop=round(top-net);from=peak;to=i}
 });
 const range=points.slice(from+1,to+1),contribution=new Map();
 for(const p of range)for(const r of p.rows){
  if(!contribution.has(r))contribution.set(r,0);
 }
 for(const r of contribution.keys())contribution.set(r,total(r.pnlEvents.filter(e=>e.at>(points[from]?.at??-Infinity)&&e.at<=points[to].at)));
 const negatives=[...contribution].filter(([,v])=>v<0).sort((a,b)=>a[1]-b[1]).map(([r])=>r);
 return {known,closed,losses,wins,points,net:known.length?net:null,drop,from,to,contribution,negatives};
}
export function analyze(order,market,pack){
 const o={...order,market,progress:'待核实',recovered:null,delay:null,tail:null,cash:null};
 // Order updates contain cumulative matched size, not settled proceeds.
 if(Number.isFinite(order.matched)&&order.matched>=0&&order.matched<=order.shares+1e-6){
  o.progress=order.matched>=order.shares-1e-6?'全部匹配':order.matched>0?'部分匹配':order.cancelled?'撤单未匹配':'尚未匹配';
  if(order.matched===0&&!order.cancelled&&pack.to>=order.end)o.progress='待核实';
 }
 if(!market||market.key!==order.condition||!pack.complete||!pack.fresh||market.end&&market.end!==order.end)return o;
 const trades=market.fills.filter(f=>f.kind==='TRADE'&&f.token===order.asset).sort((a,b)=>a.at-b.at);
 if(!trades.length||market.fills.some(f=>!['TRADE','REDEEM'].includes(f.kind))||
   trades.some(f=>!(f.qty>0&&f.price>0&&f.price<1&&Number.isFinite(f.value)&&f.value>0&&['BUY','SELL'].includes(f.side))))return o;
 const start=Math.floor(order.at/1000)*1000;
 const before=trades.filter(f=>f.at<start||f.at===start&&f.side==='BUY');
 const after=trades.filter(f=>!before.includes(f)&&f.at<order.end);
 // Reconcile the position at click time. Same-second or incomplete histories fail closed.
 const net=total(before,f=>f.side==='BUY'?f.qty:-f.qty);
 const principal=total(before,f=>f.side==='BUY'?f.value:-f.value);
 if(Math.abs(net-order.size)>.000003||Math.abs(principal-order.goal)>.000003||order.manual||
   after.some(f=>f.side!=='SELL')||total(after,f=>f.qty)>order.size+.000003)return o;
 let cash=0;
 for(const f of after){
  cash=round(cash+f.value);
  if(cash>=order.goal&&o.recovered!==true){
   o.recovered=true;o.delay=Math.max(0,(f.at-trades[0].at)/1000);o.hit=f.at;
  }
 }
 o.cash=cash;
 if(!o.recovered&&market.stage==='closed'&&pack.to>=order.end)o.recovered=false;
 // Redemption is only attributable to this side in simple, single-token markets.
 if(o.recovered&&market.fills.every(f=>f.kind==='REDEEM'||f.token===order.asset)&&
   !trades.some(f=>f.at>=order.end)&&market.stage==='closed'&&market.calculation==='official'){
  const redeem=amounts(market.fills,'REDEEM');
  if(redeem!=null&&Math.abs(cash+redeem-order.goal-market.pnl)<.00001)o.tail=redeem;
  else if(redeem==null&&Math.abs(cash-order.goal-market.pnl)<.00001)o.tail=0;
 }
 return o;
}

// Activity v2 gives cash and execution price separately. This difference is
// an estimate, never a new debit against position P&L.
export function feeEstimate(f){
 if(f.kind!=='TRADE'||!(f.qty>0&&f.price>0&&f.price<1&&Number.isFinite(f.value)&&f.value>0)||
   !['BUY','SELL'].includes(f.side))return null;
 const fee=(f.value-f.qty*f.price)*(f.side==='BUY'?1:-1);
 const tolerance=.000001+f.qty*1e-9;
 if(fee< -tolerance||fee>f.qty*f.price*(1-f.price)+tolerance)return null;
 return Math.abs(fee)<=tolerance?0:round(fee);
}
export function fees(r,side){
 const fills=r.fills.filter(f=>f.kind==='TRADE'&&(!side||f.side===side));
 return r.key.startsWith('combo:')||!fills.length||fills.some(f=>feeEstimate(f)==null)?null:total(fills,feeEstimate);
}
