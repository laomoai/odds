import {loadRiskHistory} from './risk-history.mjs';
import {bookLevels} from './public/orderbook-math.v1.mjs';
import {ledger,polygonPositions} from './position-chain.mjs';
import {gateReference,gateSeries,chartIntervals} from './gate.mjs';
export const assets=['BTC','ETH','SOL','XRP','HYPE','BNB','DOGE'];
const periods={'15m':900,'1h':3600};
const gamma='https://gamma-api.polymarket.com',clob='https://clob.polymarket.com';
const asArray=v=>Array.isArray(v)?v:JSON.parse(v);
const get=async (url,opts={},ms=3800,checkAge=false)=>{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),ms);
  try{
    const r=await fetch(url,{...opts,redirect:'manual',signal:controller.signal});
    if(!r.ok)throw Object.assign(new Error('upstream '+r.status),{status:r.status});
    const age=r.headers.get('Age');
    if(checkAge&&age!==null&&(!/^\d+$/.test(age)||Number(age)>2))throw new Error('CLOB cache age exceeded');
    return await r.json();
  }finally{clearTimeout(timer);}
};
export function market(e,slug,start,end,{verifyTrade=true}={}){
  const m=e?.markets?.find(x=>x.slug===slug);
  if(e?.slug!==slug||!m||Date.parse(e.startTime)!==start*1000||
     Date.parse(m.endDate)!==end*1000||(verifyTrade&&(m.closed!==false||m.acceptingOrders!==true)))return null;
  const outcomes=asArray(m.outcomes).map(x=>x.toLowerCase()),ids=asArray(m.clobTokenIds);
  if(outcomes.length!==2||!outcomes.includes('up')||!outcomes.includes('down')||
     ids.length!==2||ids[0]===ids[1]||!ids.every(x=>typeof x==='string'&&/^\d{1,78}$/.test(x))||
     !/^0x[0-9a-f]{64}$/i.test(m.conditionId))return null;
  const ref='https://data.chain.link/streams/'+slug.split('-')[0]+'-usd-twap-60s-streams';
  const target=e.eventMetadata?.priceToBeat;
  const referenceSource=e.resolutionSource===ref&&m.resolutionSource===ref?ref:null;
  const reference=referenceSource&&Number.isFinite(target)&&target>0?{source:ref,target}:null;
  const f=m.feeSchedule,fee=m.feesEnabled===false?0:
    m.feesEnabled===true&&f?.exponent===1&&Number.isFinite(f.rate)&&f.rate>=0&&f.rate<=1?f.rate:null;
  return {slug,id:m.conditionId,up:ids[outcomes.indexOf('up')],down:ids[outcomes.indexOf('down')],fee,reference,referenceSource,ledger:ledger(m,[ids[outcomes.indexOf('up')],ids[outcomes.indexOf('down')]])};
}
export function payout(book,fee){
  if(!Array.isArray(book?.asks)||!Number.isFinite(fee))return null;
  const asks=book.asks.map(x=>[Number(x.price),Number(x.size)])
    .filter(([p,n])=>p>0&&p<1&&Number.isFinite(n)&&n>0).sort((a,b)=>a[0]-b[0]);
  let left=1,shares=0;
  for(const [p,n] of asks){
    const cost=p+fee*p*(1-p),qty=Math.min(n,left/cost);
    left-=qty*cost;shares+=qty;
    if(left<1e-8)return shares;
  }
  return null;
}
// Count shares currently bid at the best price or down to one cent lower.
export function depthWithinCent(book,at){
  if(!Array.isArray(book?.bids))return null;
  const bids=book.bids.map(x=>[Number(x?.price),Number(x?.size)])
    .filter(([p,n])=>p>0&&p<1&&Number.isFinite(n)&&n>0);
  if(!bids.length)return book.bids.length?null:{floor:null,shares:0,at};
  const best=bids.reduce((max,[price])=>Math.max(max,price),0);
  const floor=Number(Math.max(0,best-.01).toFixed(8));
  const shares=bids.reduce((total,[price,size])=>price+1e-10>=floor?total+size:total,0);
  return Number.isFinite(shares)?{floor,shares,at}:null;
}
const metadata=new Map();
async function active(asset,key,start,end){
  const slug=asset.toLowerCase()+'-updown-'+key+'-'+start;
  const old=metadata.get(slug);
  if(old&&Date.now()-old.at<(old.value.market?20000:2000))return old.value;
  let value={status:'等待本轮发布'};
  try{
    const event=await get(gamma+'/events/slug/'+slug);
    const meta=market(event,slug,start,end,{verifyTrade:false});
    if(meta){
      const m=event.markets.find(x=>x.slug===slug);
      value=m.closed===false&&m.acceptingOrders===true?{market:meta,eventSlug:slug}:
        {eventSlug:slug,status:m.closed===true?'本轮已停止接单':'本轮暂不接单'};
    }
  }catch(err){
    value={eventSlug:old?.value.eventSlug,status:err.status===404?'等待本轮发布':'市场资料暂不可用'};
    if(err.status!==404)console.warn('Gamma',slug,String(err));
  }
  if(metadata.size>56)metadata.clear();
  metadata.set(slug,{value,at:Date.now()});
  return value;
}
function readSide(books,m,side,now){
  const entry=books.get(m[side]);
  if(!matches(entry,m,side))return {value:null,status:'盘口暂不可用'};
  const {book:b,checkedAt}=entry;
  const rawStamp=typeof b.timestamp==='number'||typeof b.timestamp==='string'&&b.timestamp.trim()?Number(b.timestamp):NaN;
  const bookAt=rawStamp<1e12?rawStamp*1000:rawStamp;
  // Book time may remain unchanged for a quiet round or pre-open orders.
  // Quote freshness comes from a successful uncached read of these exact current-round tokens.
  if(!Number.isFinite(bookAt)||bookAt<=0||bookAt-checkedAt>3000||
     now-checkedAt>=12000||checkedAt-now>3000)return {value:null,status:'暂无新报价'};
  const depth=depthWithinCent(b,checkedAt);
  const bestBid=b.bids.reduce((best,o)=>{const p=Number(o?.price),s=Number(o?.size);return p>0&&p<1&&Number.isFinite(s)&&s>0?Math.max(best,p):best;},0)||null;
  if(m.fee===null)return {value:null,status:'等待费率',depth,bestBid,checkedAt,bookAt};
  const value=payout(b,m.fee);
  return {value,status:value===null?(b.asks.length?'卖盘深度不足':'暂无卖单'):'更新中',
    at:value===null?null:checkedAt,depth,bestBid,checkedAt,bookAt};
}
const recent=new Map();
async function fetchBooks(ids,timeout=2400){
  if(!ids.length)return [];
  const raw=await get(clob+'/books',{method:'POST',headers:{'Content-Type':'application/json','Cache-Control':'no-cache, no-store'},
    body:JSON.stringify(ids.map(token_id=>({token_id})))},timeout,true);
  if(!Array.isArray(raw))throw new Error('invalid book response');
  return {rows:raw,checkedAt:Date.now()};
}
const matches=(entry,market,side)=>entry?.book.asset_id===market[side]&&entry.book.market===market.id&&
  Array.isArray(entry.book.asks)&&Array.isArray(entry.book.bids);
// Only bind a verified same-source data service with permission for public display.
export function currentLead(ref,tick,start,end,now){
  if(!ref||tick?.source!==ref.source||!Number.isFinite(tick.price)||tick.price<=0||
     !Number.isInteger(tick.at)||tick.at<start*1000||tick.at>=end*1000||
     now<start*1000||now>=end*1000||tick.at>now||now-tick.at>=8000)return null;
  return {side:tick.price>ref.target?'up':tick.price<ref.target?'down':'even',at:tick.at};
}
async function referenceTicks(service,markets){
  const sources=[...new Set(markets.flatMap(m=>m.reference?[m.reference.source]:[]))];
  if(!service||!sources.length)return {};
  try{
    const response=await service.fetch('https://reference.internal/latest',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sources}),
      signal:AbortSignal.timeout(900)
    });
    if(response.ok)return (await response.json())?.ticks??{};
  }catch{}
  return {};
}
async function load(key,start,referenceService){
  const end=start+periods[key];
  const markets=await Promise.all(assets.map(a=>active(a,key,start,end)));
  const ready=markets.flatMap(m=>m.market?[m.market]:[]);
  const tickRequest=referenceTicks(referenceService,ready);
  const tokenIds=ready.flatMap(m=>[m.up,m.down]);
  const books=new Map();
  let rateLimited=false;
  function add({rows,checkedAt},ids){
    const expected=new Set(ids);
    for(const book of rows)if(expected.has(book?.asset_id))books.set(book.asset_id,{book,checkedAt});
  }
  if(tokenIds.length){
    try{add(await fetchBooks(tokenIds),tokenIds);}
    catch(err){rateLimited=err.status===429;console.warn('CLOB batch',key,start,String(err));}
    // Keep successful markets and retry only the missing/invalid IDs in per-market groups.
    if(!rateLimited)await Promise.all(ready.map(async m=>{
      const missing=['up','down'].filter(s=>!matches(books.get(m[s]),m,s)).map(s=>m[s]);
      if(!missing.length)return;
      try{add(await fetchBooks(missing),missing);}
      catch(err){console.warn('CLOB market fallback',m.slug,String(err));}
    }));
  }
  const ticks=await tickRequest;
  const now=Date.now();
  return {start,end,sourceAt:now,books,markets:ready,rows:assets.map((symbol,i)=>{
    const state=markets[i], m=state.market;
    if(now>=end*1000)return {symbol,status:'正在换轮',up:null,down:null};
    if(!m)return {symbol,eventSlug:state.eventSlug,status:state.status,up:null,down:null};
    return {symbol,eventSlug:m.slug,condition:m.id,lead:currentLead(m.reference,ticks?.[m.reference?.source],start,end,now),up:readSide(books,m,'up',now),down:readSide(books,m,'down',now)};
  })};
}
const roundTargets=new Map();
async function targetForRound(symbol,key,start,end){
  const slot=symbol+':'+key, previous=roundTargets.get(slot);
  if(previous?.start===start)return previous;
  const state=await active(symbol,key,start,end), m=state.market;
  if(!m?.referenceSource)return null;
  let price=m.reference?.target;
  if(price===undefined){
    // Same public URL and TWAP options as the official chart; do not use the spot defaults.
    const q=new URLSearchParams({
      symbol,variant:key==='15m'?'fifteen':'onehour',twapEnabled:'true',twapLookbackSeconds:'60',
      eventStartTime:new Date(start*1000).toISOString(),endDate:new Date(end*1000).toISOString(),
    });
    try{
      const data=await get('https://polymarket.com/api/crypto/crypto-price?'+q,{},3000);
      if(data?.completed!==false||data.incomplete!==true||!Number.isFinite(data.timestamp)||
         data.timestamp<start*1000||data.timestamp>=end*1000||data.timestamp>Date.now()+2500)return null;
      price=data.openPrice;
    }catch{return null;}
  }
  if(!Number.isFinite(price)||price<=0||Date.now()>=end*1000)return null;
  const row={symbol,period:key,start,end,eventSlug:m.slug,price,source:'polymarket'};
  if((roundTargets.get(slot)?.start??0)<=start)roundTargets.set(slot,row);
  return row;
}
const selectedBooks=new Map();
async function orderbook(symbol,period,start,end){
  const slot=symbol+':'+period, old=selectedBooks.get(slot);
  if(old?.start===start&&Date.now()-old.checkedAt<900&&Date.now()<end*1000)return old;
  const {market:m}=await active(symbol,period,start,end);
  if(!m)return null;
  const {rows,checkedAt}=await fetchBooks([m.up,m.down]);
  if(Date.now()>=end*1000||checkedAt<start*1000||checkedAt>=end*1000)return null;
  const sides={};
  for(const side of ['up','down']){
    const b=rows.find(book=>book&&matches({book},m,side));
    const time=Number(b?.timestamp),at=time<1e12?time*1000:time;
    sides[side]=b&&Number.isFinite(at)&&at>0&&at<=checkedAt+3000
      ?{bids:bookLevels(b.bids,'bids'),asks:bookLevels(b.asks,'asks')}:null;
  }
  if(!sides.up&&!sides.down)return null;
  const result={symbol,period,start,end,eventSlug:m.slug,condition:m.id,checkedAt,fee:m.fee,sides};
  if((selectedBooks.get(slot)?.start??0)<=start)selectedBooks.set(slot,result);
  return result;
}
function json(o,status=200){return Response.json(o,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
async function recovery(req, url, history=false) {
  // POST avoids putting the watched address in a URL or access log.
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  const origin=req.headers.get('Origin');
  if(origin&&origin!==url.origin)return json({error:'Forbidden'},403);
  if(!/application\/json/i.test(req.headers.get('Content-Type')||''))return json({error:'Invalid request'},400);
  const reader=req.body?.getReader(); if(!reader)return json({error:'Invalid request'},400);
  let size=0,raw='';const dec=new TextDecoder();
  try {
    while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>1024){await reader.cancel();return json({error:'Invalid request'},400);}raw+=dec.decode(chunk.value,{stream:true});}
    raw+=dec.decode();
  }catch{return json({error:'Invalid request'},400);}
  let input;try{input=JSON.parse(raw)}catch{return json({error:'Invalid request'},400)}
  const {wallet,symbol,period:key}=input??{};
  if(typeof wallet!=='string'||!/^0x[0-9a-f]{40}$/i.test(wallet))return json({error:'地址无效'},400);
  if(history)return json(await loadRiskHistory(wallet.toLowerCase()));
  if(!assets.includes(symbol)||!Object.hasOwn(periods,key))return json({error:'品种或周期无效'},400);
  const start=Math.floor(Date.now()/(periods[key]*1000))*periods[key], end=start+periods[key];
  const state=await active(symbol,key,start,end), m=state.market;
  if(!m)return json({symbol,start,end,status:state.status||'当前轮暂无可用市场',positions:[],ready:false});
  if(!m.ledger)return json({symbol,start,end,status:'本场链上代币尚未核实',positions:[],ready:false});
  const diagnostic=[];
  const onchain=await polygonPositions(wallet,[m.up,m.down],m.ledger,diagnostic);
  if(!onchain)return json({error:'链上持仓暂不可用',diagnostic},503);
  const pos=onchain.sizes.flatMap((size,i)=>size>0?[{side:i===0?'up':'down',size,cost:null}]:[]);
  let book=null;
  if(pos.length){try{book=await fetchBooks(pos.map(p=>m[p.side]),1650);}catch{}}
  const now=Date.now();
  if(now>=end*1000)return json({symbol,start,end,status:'正在换轮，请重查',positions:[],ready:false});
  if(now-onchain.queriedAt>15000)return json({error:'链上持仓快照已过期'},503);
  const positions=pos.map(p=>{
    const b=book?.rows?.find(x=>x.asset_id===m[p.side]&&x.market===m.id&&Array.isArray(x.bids)&&Array.isArray(x.asks));
    const tick=Number(b?.tick_size), minimum=Number(b?.min_order_size);
    return {...p,tick:Number.isFinite(tick)&&tick>0&&tick<.5?tick:null,minOrder:Number.isFinite(minimum)&&minimum>0?minimum:null,bids:b?b.bids.map(x=>[Number(x.price),Number(x.size)]):null};
  });
  return json({symbol,start,end,eventSlug:m.slug,condition:m.id,fee:m.fee,positions,source:'polygon',balanceAt:onchain.queriedAt,at:now,status:positions.length?'':'该地址本轮没有可见持仓'});
}
export default {async fetch(req,env){
  const url=new URL(req.url);
  if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
  if(url.pathname==='/api/risk-history'){try{return await recovery(req,url,true)}catch(e){return json({error:'连亏记录暂不可用'},e.status===429?429:503)}}
  if(url.pathname==='/api/recover'){try{return await recovery(req,url)}catch{return json({error:'持仓数据暂不可用，请重试'},503)}}
  if(req.method!=='GET'||!['/api/odds','/api/reference','/api/chart','/api/target','/api/orderbook'].includes(url.pathname))return json({error:'Not found'},404);
  const key=url.searchParams.get('period');
  if(url.pathname==='/api/chart'){
    const symbol=url.searchParams.get('symbol');
    if(!assets.includes(symbol)||!Object.hasOwn(chartIntervals,key))return json({error:'Unsupported symbol or period'},400);
    const series=await gateSeries(symbol,key,url.searchParams.get('warmup')==='1');
    return series?json(series):json({error:'K 线暂不可用，重试中'},503);
  }
  if(!Object.hasOwn(periods,key))return json({error:'Unsupported period'},400);
  const start=Math.floor(Date.now()/(periods[key]*1000))*periods[key];
  if(url.pathname==='/api/orderbook'){
    const symbol=url.searchParams.get('symbol'),end=start+periods[key];
    if(!assets.includes(symbol))return json({error:'Unsupported symbol'},400);
    try{
      const book=await orderbook(symbol,key,start,end);
      if(book&&Date.now()<end*1000)return json({...book,serverAt:Date.now()});
    }catch(err){
      if(err.status===429)return json({error:'盘口来源限流'},429);
    }
    return json({error:'盘口暂不可用'},503);
  }
  if(url.pathname==='/api/target'){
    const symbol=url.searchParams.get('symbol'),end=start+periods[key];
    if(!assets.includes(symbol))return json({error:'Unsupported symbol'},400);
    const target=await targetForRound(symbol,key,start,end);
    return json({symbol,period:key,start,end,target:Date.now()<end*1000?target:null,serverAt:Date.now()});
  }
  if(url.pathname==='/api/reference'){
    const result=await gateReference(assets,key,start,start+periods[key]);
    return json({...result,serverAt:Date.now()});
  }
  let out=recent.get(key);
  if(out?.start!==start||Date.now()-out.sourceAt>900){
    try{
      // Only completed plain snapshots can cross request boundaries in Workers.
      // An in-flight promise dies with its owner when that client disconnects.
      out=await load(key,start,env.PUBLIC_REFERENCE);
      const cached=recent.get(key);
      if(!cached||cached.start<start||(cached.start===start&&cached.sourceAt<=out.sourceAt))recent.set(key,out);
    }catch(err){
      console.warn('Odds refresh',key,start,String(err));
      return json({error:'行情暂不可用，重试中'},503);
    }
  }
  const {books,markets,...summary}=out;
  const requested=url.searchParams.get('book');
  const row=summary.rows.find(x=>x.symbol===requested),m=markets.find(x=>x.slug===row?.eventSlug&&x.id===row?.condition);
  let book=null;
  const now=Date.now();
  if(m&&now<out.end*1000){
    const sides={};
    for(const side of ['up','down']){
      const entry=books.get(m[side]), q=row[side];
      sides[side]=matches(entry,m,side)&&q?.checkedAt===entry.checkedAt&&entry.checkedAt>=out.start*1000&&now-entry.checkedAt<12500
        ?{bids:bookLevels(entry.book.bids,'bids').slice(0,3),checkedAt:entry.checkedAt}:null;
    }
    if(sides.up||sides.down)book={symbol:requested,period:key,start:out.start,end:out.end,condition:m.id,fee:m.fee,sides};
  }
  return json({...summary,...(requested?{book}:{}),serverAt:now});
}};
