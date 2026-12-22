import {limitQuote} from './workspace-math.v2.mjs';
import {roundWindow} from './round-window.v1.mjs';

// A quote is never a position. Use only this round's checked ask depth.
export function previewSide(snapshot,{symbol,period,condition,now,budget},side){
  const window=roundWindow(period,now);
  const b=snapshot?.sides?.[side];
  if(!window||!condition||snapshot?.symbol!==symbol||snapshot.period!==period||
    snapshot.condition!==condition||snapshot.start!==window.start||snapshot.end!==window.end||
    !Number.isFinite(b?.checkedAt)||b.checkedAt<window.start*1000||now-b.checkedAt>=12500||
    b.checkedAt-now>2500||!Array.isArray(b.asks))return {reason:'等待盘口'};
  if(!b.asks.length)return {reason:'暂无卖单'};
  const fee=snapshot.fee,ask=b.asks[0][0];
  if(!(ask>0&&ask<1))return {reason:'等待盘口'};
  if(!Number.isFinite(budget)||budget<=0)return {ask,reason:'填写金额'};
  if(!Number.isFinite(fee)||fee<0||fee>1)return {ask,reason:'等待费率'};
  let left=budget,qty=0,prev=0;
  for(const [price,size] of b.asks){
    if(!(price>prev&&price<1&&Number.isFinite(size)&&size>0))return {reason:'等待盘口'};
    const unit=price+fee*price*(1-price), take=Math.min(size,left/unit);
    qty+=take;left-=unit*take;prev=price;
    if(left<1e-8)break;
  }
  if(left>=1e-8)return {ask,reason:'深度不足'};
  const held=Math.floor(qty*1e6+1e-7)/1e6;
  if(!(Number.isFinite(b.minOrder)&&b.minOrder>0&&b.tick>0&&b.tick<.5))return {ask,held,reason:'等待档位'};
  const result=limitQuote({held,ratio:.75,goal:budget,tick:b.tick,minOrder:b.minOrder,fee});
  if(result?.price)return {ask,held,price:result.price,sell:result.shares};
  return {ask,held,reason:Math.floor(held*75+1e-8)/100<b.minOrder?'不足 '+b.minOrder+' 份':'无法回本'};
}
const cents=n=>n?Number((n*100).toFixed(5))+'¢':'—';
const valid=v=>/^\d{1,5}(?:\.\d{1,2})?$/.test(v)&&Number(v)>0;
const key='odds-preview-budget-v1';
export function mountPreview(root,clock){
  const input=root.querySelector('#previewBudget');
  let committed='10',current=null,last='';
  try{const raw=localStorage.getItem(key);if(valid(raw))committed=raw}catch{}
  input.value=committed;
  const rows=['up','down'].map(side=>[side,root.querySelector('[data-preview="'+side+'"]')]);
  function paint(){
    if(!current||root.dataset.state==='active')return;
    const budget=valid(input.value)?Number(input.value):null;
    const ctx={...current,now:clock.now(),budget};
    const values=rows.map(([side])=>previewSide(current.snapshot,ctx,side));
    const sig=JSON.stringify(values);if(sig===last)return;last=sig;
    rows.forEach(([,row],i)=>{
      const v=values[i],cells=row.children;
      cells[1].textContent=cents(v.ask);
      cells[2].textContent=v.held==null?'—':String(Number(v.held.toFixed(2)));
      cells[3].textContent=v.reason||cents(v.price);
      cells[3].classList.toggle('pending',!v.price);
      row.title=v.price?'预计卖出 '+v.sell+' 份，按盘口深度和费率估算，全成才预计回本。':v.reason;
    });
  }
  input.addEventListener('input',paint);
  input.addEventListener('keydown',e=>{if(e.key==='Enter')input.blur()});
  input.addEventListener('blur',()=>{
    if(valid(input.value)){committed=String(Number(input.value));try{localStorage.setItem(key,committed)}catch{}}
    input.value=committed;paint();
  });
  return {update(symbol,period,condition,snapshot){
    current={symbol,period,condition,snapshot};paint();
  },state(value){
    root.dataset.state=value;
    if(value!=='active')paint();
  }};
}
