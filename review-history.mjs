import {summarizeHistory} from './risk-history.mjs';
const title='Bitcoin Up or Down', upstream='https://data-api.polymarket.com/v2';
const pattern=/^btc-updown-15m-(\d{10})$/;
const cache=new Map(), pending=new Map();
function strictNumber(v){return (typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(Number(v))?Number(v):NaN;}
async function get(path,q){
 const r=await fetch(upstream+path+(q?'?'+q:''),{redirect:'manual',signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Object.assign(Error('Review source unavailable'),{status:r.status});
 return r.json();
}
async function pages(path,q,wallet){
 const out=[], cursors=new Set();
 for(let i=0;i<8;i++){
  const j=await get(path,q);
  if(!Array.isArray(j?.data)||!j.pagination||j.data.some(x=>x?.proxy_wallet?.toLowerCase()!==wallet))throw Error('Unverified history');
  out.push(...j.data);
  const next=j.pagination.next_cursor;
  if(next==null&&j.pagination.has_more!==true)return out;
  if(typeof next!=='string'||!next||cursors.has(next))throw Error('Incomplete history');
  cursors.add(next);q.set('cursor',next);
 }
 throw Object.assign(Error('Page limit'),{code:'PAGE_LIMIT'});
}
export function joinReview(positions,trades,now,days){
 // Trust round accounting from the position feed, never infer realized P&L from chart candles.
 const summary=summarizeHistory(positions,now,days,Infinity), bySlug=new Map();
 const conditions=new Map(positions.filter(p=>pattern.test(p?.event_slug)&&p.slug===p.event_slug).map(p=>[p.slug,p.condition_id?.toLowerCase()]));
 for(const t of trades){
  const slug=t?.event_slug;
  if(t?.type!=='TRADE'||!pattern.test(slug)||t.slug!==slug||!conditions.has(slug)||conditions.get(slug)!==t.condition_id?.toLowerCase())continue;
  const ts=strictNumber(t.timestamp), side=t.side?.toUpperCase();
  if(!['BUY','SELL'].includes(side)||!Number.isSafeInteger(ts)||ts>Math.floor(now/1000))continue;
  const c=bySlug.get(slug)||{entry:Infinity,exit:Infinity,spend:0,qty:0,invalidPrice:false};
  if(side==='BUY'){
   c.entry=Math.min(c.entry,ts);
   const price=strictNumber(t.price),size=strictNumber(t.size);
   if(price>0&&price<=1&&size>0){c.spend+=price*size;c.qty+=size;}
   else c.invalidPrice=true;
  }else c.exit=Math.min(c.exit,ts);
  bySlug.set(slug,c);
 }
 const rounds=summary.rounds.filter(r=>r.end<=now).reverse().map(({slug,end,pnl})=>{
  const start=end-900000,t=bySlug.get(slug), base={slug,start,end,pnl};
  if(!t||!Number.isFinite(t.entry)||t.entry*1000>=end||t.exit<t.entry)return {...base,entry:null,exit:null,exitKind:'unknown',price:null};
  const exit=Number.isFinite(t.exit)?t.exit*1000:null;
  return {...base,entry:t.entry*1000,exit,exitKind:exit===null?'settlement':exit>=end?'post':'sell',price:!t.invalidPrice&&t.qty>0?t.spend/t.qty:null};
 });
 const known=new Set(summary.rounds.map(r=>r.slug));
 const unmatched=[...bySlug.keys()].filter(s=>{const end=(+pattern.exec(s)[1]+900)*1000;return end<=now&&end>=now-days*86400000&&!known.has(s)}).length;
 return {rounds,pending:Math.max(summary.pending,unmatched)};
}
export async function loadReview(wallet,days,now=Date.now()){
 const key=wallet+':'+days, old=cache.get(key);
 if(old&&now-old.at<60000)return old;
 if(pending.has(key))return pending.get(key);
 const work=(async()=>{
  const health=(await get('/status'))?.data;
  const computed=Date.parse(health?.computed_at),lag=strictNumber(health?.serving?.lag_seconds);
  if(!Number.isFinite(computed)||computed>now+5000||now-computed>120000||!Number.isFinite(lag)||lag<0||lag>90)throw Error('Stale history');
  const params=()=>new URLSearchParams({user:wallet,title,start:String(Math.floor(now/1000)-days*86400-7200),sort_by:'TIMESTAMP',sort_direction:'DESC',limit:'100'});
  const [packs,trades]=await Promise.all([
   Promise.all(['OPEN','CLOSED','REDEEMABLE','REDEEMABLE_LOST'].map(status=>{const q=params();q.set('status',status);return pages('/positions',q,wallet)})),
   (async()=>{const q=params();q.set('type','TRADE');try{return await pages('/activity',q,wallet);}catch(e){if(e.code==='PAGE_LIMIT'||e.status===429||e.status>=500)return null;throw e}})()
  ]);
  const v={...joinReview(packs.flat(),trades??[],now,days),timingAvailable:trades!==null,days,at:Date.now(),source:'polymarket-v2'};
  if(cache.size>=48)cache.delete(cache.keys().next().value);
  cache.set(key,v); return v;
 })();
 pending.set(key,work);
 try{return await work;}finally{pending.delete(key);}
}
