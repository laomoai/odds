import {trendBars} from './trend-bars.mjs';
import {btcTargetInRound} from './public/btc-card-spread.v1.mjs';
import {latestTwap,validatedTwap} from './public/official-twap.v1.mjs';
import {verifiedRound} from './public/round-time.v1.mjs';
import {durations as periods,longPeriod,roundWindow} from './public/round-window.v1.mjs';
import {loadWallet} from './wallet-history.mjs';
import {loadRecoveryPrincipal} from './recovery-principal.mjs';
import {loadReview} from './review-history.mjs';
import {loadRiskHistory} from './risk-history.mjs';
import {bookLevels} from './public/orderbook-math.v1.mjs';
import {ledger,polygonPositions} from './position-chain.mjs';
import {gateReference,gateSeries,chartIntervals} from './gate.mjs';
export const assets=['BTC','ETH','SOL','XRP','HYPE','BNB','DOGE'];
const assetsFor=key=>longPeriod(key)?['BTC']:assets;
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
  if(e?.slug!==slug||!m||!verifiedRound(e,m,start,end)||(verifyTrade&&(m.closed!==false||m.acceptingOrders!==true)))return null;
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
  return {slug,version:m.version,id:m.conditionId,up:ids[outcomes.indexOf('up')],down:ids[outcomes.indexOf('down')],fee,reference,referenceSource,ledger:ledger(m,[ids[outcomes.indexOf('up')],ids[outcomes.indexOf('down')]])};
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
async function load(key,start,referenceService,end=start+periods[key]){
  const symbols=assetsFor(key);
  const markets=await Promise.all(symbols.map(a=>active(a,key,start,end)));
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
  return {start,end,sourceAt:now,books,markets:ready,rows:symbols.map((symbol,i)=>{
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
  if(price===undefined&&!longPeriod(key)){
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
const btcTwapSnapshots=new Map();
const btcTwapVariants={'15m':'fifteen','1h':'onehour','4h':'fourhour','1d':'daily'};
async function btcTwapForRound(period,start,end){
  const key=period+':'+start+':'+end, now=Date.now(),old=btcTwapSnapshots.get(key);
  if(old&&now-old.fetchedAt<3500)return validatedTwap(old.tick,start,end,now);
  const q=new URLSearchParams({
    symbol:'BTC',variant:btcTwapVariants[period],twapEnabled:'true',twapLookbackSeconds:'60',historySeed:'true',
    eventStartTime:new Date(start*1000).toISOString(),endDate:new Date(end*1000).toISOString().replace('.000Z','Z')
  });
  let data;
  try{data=await get('https://polymarket.com/api/crypto/price-history?'+q,{},2300);}catch{}
  const checked=Date.now(), latest=latestTwap(data,start,end,checked);
  const current=btcTwapSnapshots.get(key);
  const prev=validatedTwap(current?.tick,start,end,checked);
  const tick=latest&&(!prev||latest.at>=prev.at)?latest:prev;
  if(btcTwapSnapshots.size>=16&&!current)btcTwapSnapshots.delete(btcTwapSnapshots.keys().next().value);
  if(checked<end*1000)btcTwapSnapshots.set(key,{fetchedAt:checked,tick});
  return tick;
}

// Piggyback on one existing odds request. Never delay order books for a price feed.
const boardRefs=new Map(), boardRefPending=new Set();
const boardRefRefreshMs=4500;
async function boardReference(raw,url,ctx){
  if(!raw||raw.length>16||!ctx?.waitUntil)return null;
  const set=new Set(raw.split(','));
  if([...set].some(p=>!Object.hasOwn(btcTwapVariants,p)))return null;
  const list=Object.keys(btcTwapVariants).filter(p=>set.has(p)), key=list.join(',');
  const cache=globalThis.caches?.default;
  const ck=new URL('/__odds-btc-reference-v1/'+key,url.origin).href;
  let data=boardRefs.get(key);
  const clock=Date.now();
  if(cache&&(!data||clock-data.at>=boardRefRefreshMs)){
    try {
      const cached=await cache.match(ck), row=cached?await cached.json():null;
      if(Number.isFinite(row?.at)&&row.at<=clock&&(!data||row.at>data.at))data=row;
    }catch{}
  }
  const roundChanged=list.some(p=>data?.windows?.[p]!==roundWindow(p,clock).start);
  if((roundChanged||clock-data.at>=boardRefRefreshMs)&&!boardRefPending.has(key)){
    boardRefPending.add(key);
    ctx.waitUntil((async()=>{
      const windows=Object.fromEntries(list.map(p=>[p,roundWindow(p,clock)]));
      const short=roundWindow('15m',clock);
      const [targets,tick]=await Promise.all([
        Promise.all(list.map(async p=>{
          const w=windows[p],row=btcTargetInRound(data?.targets?.[p],p,clock);
          return [p,row??await targetForRound('BTC',p,w.start,w.end)];
        })),
        btcTwapForRound('15m',short.start,short.end),
      ]);
      const row={at:Date.now(),windows:Object.fromEntries(list.map(p=>[p,windows[p].start])),targets:Object.fromEntries(targets),tick};
      boardRefs.set(key,row);
      if(cache)try{await cache.put(ck,Response.json(row,{headers:{'Cache-Control':'public, max-age=30'}}));}catch{}
    })().catch(()=>{}).finally(()=>boardRefPending.delete(key)));
  }
  return data?{targets:data.targets,tick:data.tick}:null;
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
  if(history==='wallet-resolve'){
    const signer=wallet.toLowerCase();
    try{
      const data=await get(gamma+'/public-profile?'+new URLSearchParams({address:signer}));
      const account=typeof data?.proxyWallet==='string'&&/^0x[0-9a-f]{40}$/i.test(data.proxyWallet)?data.proxyWallet.toLowerCase():null;
      return account?json({signer,wallet:account}):json({error:'没有核实到 Polymarket 交易钱包'},404);
    }catch(e){
      return json({error:e.status===404?'没有找到对应 Polymarket 交易钱包':'地址查询暂不可用，请重试'},e.status===404?404:e.status===429?429:503);
    }
  }
  if(history==='wallet-review'){const days=input.days??14;if(![0,7,14,30,90].includes(days))return json({error:'时间范围无效'},400);return json(await loadWallet(wallet.toLowerCase(),days));}
  if(history==='wallet-risk'){const v=await loadWallet(wallet.toLowerCase(),14);const {streak,bounded,pending,rounds,days,at,source,fresh,complete}=v;return json({streak,bounded,pending,rounds,days,at,source,fresh,complete});}
  if(history==='review'){const days=input.days??14;if(![7,14].includes(days))return json({error:'时间范围无效'},400);return json(await loadReview(wallet.toLowerCase(),days));}
  if(history)return json(await loadRiskHistory(wallet.toLowerCase(),Date.now(),input.scope==='desk'));
  if(!Object.hasOwn(periods,key)||!assetsFor(key).includes(symbol))return json({error:'品种或周期无效'},400);
  const {start,end}=roundWindow(key);
  const state=await active(symbol,key,start,end), m=state.market;
  if(!m)return json({symbol,start,end,status:state.status||'当前轮暂无可用市场',positions:[],ready:false});
  if(!m.ledger)return json({symbol,start,end,status:'本场链上代币尚未核实',positions:[],ready:false});
  const diagnostic=[];
  const onchain=await polygonPositions(wallet,[m.up,m.down],m.ledger,diagnostic);
  if(!onchain)return json({error:'链上持仓暂不可用',diagnostic},503);
  const pos=onchain.sizes.flatMap((size,i)=>size>0?[{side:i===0?'up':'down',size}]:[]);
  const [book,principal]=pos.length?await Promise.all([
    fetchBooks(pos.map(p=>m[p.side]),1650).catch(()=>null),
    loadRecoveryPrincipal(wallet.toLowerCase(),m,pos).catch(()=>({})),
  ]):[null,{}];
  const now=Date.now();
  if(now>=end*1000)return json({symbol,start,end,status:'正在换轮，请重查',positions:[],ready:false});
  if(now-onchain.queriedAt>15000)return json({error:'链上持仓快照已过期'},503);
  const positions=pos.map(p=>{
    const b=book?.rows?.find(x=>x.asset_id===m[p.side]&&x.market===m.id&&Array.isArray(x.bids)&&Array.isArray(x.asks));
    const tick=Number(b?.tick_size), minimum=Number(b?.min_order_size);
    return {...p,asset:m.version==="v2"&&b?.neg_risk===false?m[p.side]:null,principal:principal[p.side]??{amount:null,reason:'records'},tick:Number.isFinite(tick)&&tick>0&&tick<.5?tick:null,minOrder:Number.isFinite(minimum)&&minimum>0?minimum:null,bids:b?b.bids.map(x=>[Number(x.price),Number(x.size)]):null};
  });
  return json({symbol,start,end,eventSlug:m.slug,condition:m.id,fee:m.fee,positions,source:'polygon',balanceAt:onchain.queriedAt,at:now,status:positions.length?'':'该地址本轮没有可见持仓'});
}
const chartLogTimes=new Map();
export default {async fetch(req,env,ctx){
  const url=new URL(req.url);
  if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
  if(['/api/wallet-review','/api/wallet-risk','/api/wallet-resolve'].includes(url.pathname)){try{return await recovery(req,url,url.pathname.slice(5));}catch(e){return json({error:'钱包历史暂不可用'},e.status===429?429:503);}}
  if(url.pathname==='/api/review'){try{return await recovery(req,url,'review')}catch(e){return json({error:e.code==='PAGE_LIMIT'?'历史超出本次可完整读取的范围，请缩短时间范围':e.status===429?'历史接口限流，请稍后重试':'历史暂不可用，请重试'},e.status===429?429:503)}}
  if(url.pathname==='/api/risk-history'){try{return await recovery(req,url,true)}catch(e){return json({error:'连亏记录暂不可用'},e.status===429?429:503)}}
  if(req.method==='GET'&&url.pathname==='/api/trend-bars')return trendBars(url.searchParams,assets);
  if(url.pathname==='/api/recover'){try{return await recovery(req,url)}catch{return json({error:'持仓数据暂不可用，请重试'},503)}}
  if(req.method!=='GET'||!['/api/odds','/api/reference','/api/chart','/api/target','/api/orderbook'].includes(url.pathname))return json({error:'Not found'},404);
  const key=url.searchParams.get('period');
  if(url.pathname==='/api/chart'){
    const symbol=url.searchParams.get('symbol');
    if(!assets.includes(symbol)||!Object.hasOwn(chartIntervals,key))return json({error:'Unsupported symbol or period'},400);
    const warmup=url.searchParams.get('warmup')==='1';
    let gateRetryAfter=0;
    const series=await gateSeries(symbol,key,warmup,attempts=>{
      for(const a of Object.values(attempts))if(a.status===429)gateRetryAfter=Math.max(gateRetryAfter,5,a.retryAfter??0);
      const colo=req.cf?.colo??'unknown', now=Date.now();
      const group=[colo,symbol,key,warmup,...Object.values(attempts).map(a=>a.reason+':'+(a.status??''))].join('|');
      if((chartLogTimes.get(group)??-Infinity)+15000>now)return;
      if(chartLogTimes.size>=256)chartLogTimes.delete(chartLogTimes.keys().next().value);
      chartLogTimes.set(group,now);
      console.warn(JSON.stringify({event:'gate_chart_unavailable',colo,symbol,period:key,warmup,attempts}));
    });
    if(series)return json(series);
    if(gateRetryAfter){
      const limited=json({error:'Gate 行情请求限流，稍后重试'},429);
      limited.headers.set('Retry-After',String(gateRetryAfter));
      return limited;
    }
    return json({error:'K 线暂不可用，重试中'},503);
  }
  if(!Object.hasOwn(periods,key))return json({error:'Unsupported period'},400);
  const {start,end}=roundWindow(key);
  if(url.pathname==='/api/orderbook'){
    const symbol=url.searchParams.get('symbol');
    if(!assetsFor(key).includes(symbol))return json({error:'Unsupported symbol'},400);
    try{
      const book=await orderbook(symbol,key,start,end);
      if(book&&Date.now()<end*1000)return json({...book,serverAt:Date.now()});
    }catch(err){
      if(err.status===429)return json({error:'盘口来源限流'},429);
    }
    return json({error:'盘口暂不可用'},503);
  }
  if(url.pathname==='/api/target'){
    const symbol=url.searchParams.get('symbol');
    if(!assetsFor(key).includes(symbol))return json({error:'Unsupported symbol'},400);
    const target=await targetForRound(symbol,key,start,end);
    const tick=target&&symbol==='BTC'&&Object.hasOwn(btcTwapVariants,key)&&url.searchParams.get('live')==='1'?await btcTwapForRound(key,start,end):null;
    const serverAt=Date.now(), active=serverAt<end*1000;
    return json({symbol,period:key,start,end,target:active?target:null,tick:active?validatedTwap(tick,start,end,serverAt):null,serverAt});
  }
  if(url.pathname==='/api/reference'){
    const result=longPeriod(key)?{start,end,rows:[],sourceAt:Date.now()}:await gateReference(assets,key,start,end);
    return json({...result,serverAt:Date.now()});
  }
  const reference=url.pathname==='/api/odds'?await boardReference(url.searchParams.get('btcRef'),url,ctx):null;
  let out=recent.get(key);
  if(out?.start!==start||Date.now()-out.sourceAt>900){
    try{
      // Only completed plain snapshots can cross request boundaries in Workers.
      // An in-flight promise dies with its owner when that client disconnects.
      out=await load(key,start,env.PUBLIC_REFERENCE,end);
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
  if(now>=out.end*1000)return json({error:"正在换轮",serverAt:now},503);
  if(m){
    const sides={};
    for(const side of ['up','down']){
      const entry=books.get(m[side]), q=row[side];
      sides[side]=matches(entry,m,side)&&q?.checkedAt===entry.checkedAt&&entry.checkedAt>=out.start*1000&&now-entry.checkedAt<12500
        ?{bids:bookLevels(entry.book.bids,'bids').slice(0,3),checkedAt:entry.checkedAt}:null;
    }
    if(sides.up||sides.down)book={symbol:requested,period:key,start:out.start,end:out.end,condition:m.id,fee:m.fee,sides};
  }
  // Preview shares the existing batch. Never confuse the selected market with
  // another card whose bid-depth popover may be open.
  const symbol=url.searchParams.get('preview');
  let preview=null;
  if(symbol){
    const quote=summary.rows.find(x=>x.symbol===symbol);
    const market=markets.find(x=>x.slug===quote?.eventSlug&&x.id===quote?.condition);
    if(market){
      const sides={};
      for(const side of ['up','down']){
        const entry=books.get(market[side]);
        if(!matches(entry,market,side)||entry.checkedAt!==quote[side]?.checkedAt||
          entry.checkedAt<out.start*1000||now-entry.checkedAt>=12500)continue;
        const {book,checkedAt}=entry;
        sides[side]={checkedAt,asks:bookLevels(book.asks,'asks'),
          minOrder:Number(book.min_order_size),tick:Number(book.tick_size)};
      }
      preview={symbol,period:key,condition:market.id,start:out.start,end:out.end,fee:market.fee,sides};
    }
  }
  return json({...summary,...(symbol?{preview}:{}),...(requested?{book}:{}),...(reference?{btcReference:reference}:{}),serverAt:now});
}};
