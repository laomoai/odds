import {netPerShare} from './recover-calc.mjs';

export function limitQuote({held, ratio, custom, goal, tick, minOrder, fee = 0}){
  if(![held,goal,tick,fee].every(Number.isFinite)||held<=0||goal<=0||tick<=0||tick>=.5||fee<0||fee>1)return null;
  const shares=ratio==null?custom:Math.floor(held*ratio*100+1e-8)/100;
  if(!Number.isFinite(shares)||shares<=0||shares>held||Math.abs(Math.round(shares*100)-shares*100)>1e-7)return {error:'输入有效份数，最多两位小数，不超过持仓。'};
  if(Number.isFinite(minOrder)&&shares<minOrder)return {shares,error:'低于盘口最小挂单份数：'+minOrder+' 份。'};
  const max=Math.floor((1-1e-9)/tick);
  const meets=n=>shares*netPerShare(n*tick,fee)>=goal-1e-9;
  if(!meets(max))return {shares,error:'按该份数卖出，最高挂价也无法回本。'};
  let lo=1,hi=max;
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(meets(mid))hi=mid;else lo=mid+1;}
  return {shares,price:Number((lo*tick).toFixed(8))};
}

export function valueAtBid({size,side,condition,quote,now}){
  if(!Number.isFinite(size)||size<=0||!condition||quote?.condition!==condition)return null;
  if(!['up','down'].includes(side))return null;
  const mark=quote[side];
  if(!Number.isFinite(mark?.price)||mark.price<=0||mark.price>=1||
    !Number.isFinite(mark?.at)||!Number.isFinite(now)||now-mark.at< -2500||now-mark.at>=12500)return null;
  const val=size*mark.price;
  return Number.isFinite(val)?val:null;
}
