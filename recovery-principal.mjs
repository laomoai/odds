import {collect,statusFresh} from './wallet-history.mjs';

const upstream='https://data-api.polymarket.com/v2';
const cache=new Map();
const num=x=>(typeof x==='number'||typeof x==='string'&&x.trim())&&Number.isFinite(Number(x))?Number(x):NaN;
const tol=0.0000021;
const nonTradeCash=new Set(['DEPOSIT','WITHDRAWAL','REWARD','YIELD','MAKER_REBATE','TAKER_REBATE','REFERRAL_REWARD','TIP']);
const fail=reason=>({amount:null,reason});

// Sampled Data API activity reports actual collateral: gross for fee-free fills,
// gross + fee on taker buys, gross - fee on taker sells. Do not charge those fees again.
export function recoveryPrincipal(rows,{wallet,condition,token,size,fee,now}){
 if(!Number.isFinite(fee)||fee<0||fee>1)return fail('fee');
 let buys=0,sells=0,buyQty=0,sellQty=0;
 const ids=new Map();
 for(const row of rows){
  if(typeof row.condition_id!=='string'||row.condition_id.toLowerCase()!==condition)return fail('scope');
  if(row.proxy_wallet?.toLowerCase()!==wallet||row.is_combo===true)return fail('scope');
  if(nonTradeCash.has(row.type))continue;
  if(row.type!=='TRADE'||!/^\d{1,78}$/.test(row.token_id??''))return fail('complex');
  if(row.token_id!==token)continue;
  const q=num(row.size),p=num(row.price),v=num(row.usdc_size),at=num(row.timestamp);
  if(!(q>0)||!(p>0&&p<1)||!(v>0)||!(at>0&&at<=Math.floor(now/1000)+2)||!['BUY','SELL'].includes(row.side))return fail('records');
  const gross=q*p, signedDelta=(row.side==='BUY'?1:-1)*(v-gross);
  const allowedError=0.000011+q*1e-8, takerFee=q*fee*p*(1-p);
  if(signedDelta < -allowedError || signedDelta > takerFee+allowedError)return fail('records');
  if(row.id){
   const signature=JSON.stringify([at,row.side,q,p,v]);
   if(ids.has(row.id)){if(ids.get(row.id)!==signature)return fail('records');continue;}
   ids.set(row.id,signature);
  }
  if(row.side==='BUY'){buys+=v;buyQty+=q;}else{sells+=v;sellQty+=q;}
 }
 if(buyQty===0||Math.abs(buyQty-sellQty-size)>tol)return fail('balance');
 const amount=Math.max(0,Math.round((buys-sells)*1e6)/1e6);
 return Number.isFinite(amount)?{amount}:fail('records');
}

export async function loadRecoveryPrincipal(wallet,market,positions,{now=Date.now(),fetcher=fetch}={}){
 const condition=market.id.toLowerCase(), key=wallet+'|'+condition;
 const signature=positions.map(p=>p.side+':'+p.size).join('|');
 const old=cache.get(key);
 if(old?.signature===signature&&now-old.at<old.ttl)return old.value;
 const read=async(path,q)=>{
  const r=await fetcher(upstream+path+(q?'?'+q:''),{redirect:'manual',signal:AbortSignal.timeout(2200)});
  if(!r.ok)throw Object.assign(Error('Data API unavailable'),{status:r.status});
  return r.json();
 };
 const signalStarted=Date.now();
 const boundedRead=(path,q)=>{if(Date.now()-signalStarted>2200)throw Error('Read budget');return read(path,q);};
 const [a,h]=await Promise.all([collect(boundedRead,'/activity',{user:wallet,condition,limit:'250'},wallet,3),read('/status').catch(()=>null)]);
 const reason=!a.complete?a.reason==='rate'?'rate':'records':!statusFresh(h?.data,now)?'sync':null;
 const value=Object.fromEntries(positions.map(p=>[p.side,reason?fail(reason):recoveryPrincipal(a.rows,{wallet,condition,token:market[p.side],size:p.size,fee:market.fee,now})]));
 if(cache.size>=96)cache.delete(cache.keys().next().value);
 const reasons=Object.values(value).map(p=>p.reason);
 cache.set(key,{signature,at:now,value,ttl:reasons.includes('rate')?14000:reasons.some(Boolean)?3000:14000});
 return value;
}
