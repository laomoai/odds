import {roundWindow} from './public/round-window.v1.mjs';
// Data API activity is wallet-authoritative for scope, not guaranteed fee-inclusive.
const upstream='https://data-api.polymarket.com/v2', epsilon=1e-7;
// Cloudflare I/O belongs to the current request. Share only completed data, never a pending fetch.
const cache=new Map(), healthCache={};
const conditionRE=/^0x[a-f0-9]{64}$/i, addressRE=/^0x[a-f0-9]{40}$/i;
const roundRE=/^([a-z0-9]+)-updown-(5m|15m|1h|4h|1d)-(\d{10})$/;
const num=x=>(typeof x==='number'||typeof x==='string'&&x.trim())&&Number.isFinite(Number(x))?Number(x):null;
const text=(v,n=180)=>typeof v==='string'?v.slice(0,n):'';
const safeSlug=v=>/^[a-z0-9][a-z0-9-]{0,179}$/.test(v)?v:'';
const usd=x=>Math.round(x*1e6)/1e6||0;
const total=(rows,f)=>usd(rows.reduce((s,r)=>s+f(r),0));
const structuralKinds=new Set(['SPLIT','MERGE','CONVERSION','MIGRATION','DIRECTIONAL_SPLIT','DIRECTIONAL_MERGE','THRESHOLD_COMPOSE','THRESHOLD_DECOMPOSE']);
const cashKinds=new Set(['DEPOSIT','WITHDRAWAL','REWARD','YIELD','MAKER_REBATE','TAKER_REBATE','REFERRAL_REWARD','TIP']);
const categories={crypto:'加密',sports:'体育',politics:'政治',finance:'金融',economics:'经济',culture:'文化',science:'科技',weather:'天气',geopolitics:'地缘',world:'国际'};
function meta(row,combo){
 const slug=safeSlug(row?.event_slug||row?.slug), m=roundRE.exec(slug);
 const period=m?.[2]??null, n=m?Number(m[3]):null;
 const clock=({'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400})[period]??0;
 const cat=text(row?.category).toLowerCase();
 const category=(Object.hasOwn(categories,cat)?categories[cat]:null)??(m||/^(?:bitcoin|ethereum|solana|xrp|dogecoin|bnb|hyperliquid)-up-or-down-/.test(slug)?'加密':combo?'组合市场':/^(?:nba|nfl|nhl|mlb|wnba|epl|ucl|ufc|ncaa|cfb|lol|cs2|val)-/.test(slug)?'体育':/^(?:highest-temperature|lowest-temperature|will-it-rain|will-it-snow)-/.test(slug)?'天气':'其他');
 const scheduled=n!==null&&(period==='4h'||period==='1d')?roundWindow(period,n*1000):null;
 const validStart=n!==null&&(scheduled?scheduled.start===n:clock&&n%clock===0);
 return {slug,title:text(row?.title)||slug||(combo?'组合市场':'待分类市场'),category,period,symbol:m?.[1]?.toUpperCase()??null,
   start:validStart?n*1000:null,end:validStart?(scheduled?.end??n+clock)*1000:null};
}
function event(row,combo){
 const kind=text(row?.type).toUpperCase(), at=num(row?.timestamp), id=text(row?.id,200);
 const condition=combo?row?.combo_condition_id:row?.condition_id, token=combo?row?.combo_position_id:row?.token_id;
 const market=conditionRE.test(condition??'')?(combo?'combo:':'')+condition.toLowerCase():null;
 const side=text(row?.side).toUpperCase();
 const price=num(row?.price), qty=num(row?.size), value=num(combo?row?.payout_usdc??row?.amount_usdc:row?.usdc_size);
 return {id,market,token:text(token,100),kind,side,at:Number.isSafeInteger(at)&&at>=0?at*1000:null,qty,price,value,
   tx:text(row?.transaction_hash,90),outcome:text(row?.outcome??row?.outcome_label,80),...meta(row,combo)};
}
function statusFresh(health,now){
 const computed=Date.parse(health?.computed_at), lag=num(health?.serving?.lag_seconds);
 if(!Number.isFinite(computed)||computed>now+5000||now-computed>120000||lag===null||lag<0||lag>90)return false;
 const ing=health?.ingestion, low=num(ing?.min_synced_block), high=num(ing?.max_synced_block);
 return low!==null&&high!==null&&low>=0&&high>=low&&high-low<=90;
}
export {statusFresh};
async function get(path,q,signal){
 const r=await fetch(upstream+path+(q?'?'+q:''),{redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(3800)])});
 if(!r.ok)throw Object.assign(Error('History source unavailable'),{status:r.status});
 return r.json();
}
export async function collect(read,path,params,wallet,maxPages=8){
 const q=new URLSearchParams(params), rows=[], cursors=new Set(), priorBoundary=new Set();
 let weakIdentity=false, scopeGap=false, watermark=Infinity;
 const partial=reason=>({rows,complete:false,reason,watermark});
 for(let i=0;i<maxPages;i++){
  let j;
  try{j=await read(path,q);}catch(e){return partial(e.status===429?'rate':'source');}
  if(!Array.isArray(j?.data)||!j.pagination)return partial('schema');
  const thisPage=new Set();
  for(const row of j.data){
   if(path==='/activity'){const t=num(row?.timestamp);if(Number.isSafeInteger(t)&&t>=0)watermark=Math.min(watermark,t*1000);}
   const address=row?.proxy_wallet;
   if(!addressRE.test(address??'')){scopeGap=true;continue;}
   if(address.toLowerCase()!==wallet)continue;
   if(path==='/activity'&&!row.id){
    const k=JSON.stringify([row.timestamp,row.transaction_hash,row.condition_id,row.token_id,row.type,row.side,row.size,row.price,row.usdc_size]);
    if(priorBoundary.has(k))weakIdentity=true;
    thisPage.add(k);
   }
   rows.push(row);
  }
  priorBoundary.clear();for(const k of thisPage)priorBoundary.add(k);
  const next=j.pagination.next_cursor;
  if(next==null&&j.pagination.has_more===false)return {rows,complete:!scopeGap&&!weakIdentity,reason:scopeGap?'scope':weakIdentity?'identity':null,watermark};
  if(typeof next!=='string'||!next||cursors.has(next))return partial('cursor');
  cursors.add(next);q.set('cursor',next);
 }
 return partial(scopeGap?'scope':weakIdentity?'identity':'limit');
}
function groupMarkets(activity,combos,positions,from,to,historyComplete,activityWatermark){
 const groups=new Map(), seen=new Set(), unresolved=[], cashMovements=[];
 const get=(id,e)=>{
   if(!groups.has(id))groups.set(id,{key:id,...meta(e),events:[],positions:[]});
   return groups.get(id);
 };
 for(const [rows,combo] of [[activity,false],[combos,true]])for(const row of rows){
   if(!combo&&row?.is_combo===true)continue;
   const e=event(row,combo), id=e.id&&((combo?'c:':'a:')+e.id);
   if(id&&seen.has(id))continue;if(id)seen.add(id);
   if(e.at===null){unresolved.push(e);continue;}
   if(e.at>to)continue;
   // Non-market wallet movements are kept outside trading P&L.
   if(!combo&&cashKinds.has(e.kind)){if(e.at>=from)cashMovements.push(e);continue;}
   if(!e.market){unresolved.push(e);continue;}
   const g=get(e.market,row);if(combo)g.category='组合市场';
   g.events.push(e);
 }
 for(const p of positions){
   if(!conditionRE.test(p?.condition_id??'')||p.is_combo===true)continue;
   const id=p.condition_id.toLowerCase(), at=num(p.last_event_at);
   const g=groups.get(id)??((at!==null&&at*1000>=from&&at*1000<=to)||['OPEN','REDEEMABLE','REDEEMABLE_LOST'].includes(p.status)?get(id,p):null);
   if(g)g.positions.push(p);
 }
 const results=[];
 for(const g of groups.values()){
  const inWindow=g.events.filter(e=>e.at>=from).sort((a,b)=>a.at-b.at), touched=inWindow.length||g.positions.some(p=>num(p.last_event_at)*1000>=from&&num(p.last_event_at)*1000<=to);
  const snapshots=new Map();
  for(const p of g.positions){
    if(!p.token_id)continue;
    const priority=({CLOSED:1,OPEN:2,REDEEMABLE:3,REDEEMABLE_LOST:3})[p.status]??0;
    const previous=snapshots.get(p.token_id), v={priority,p};
    if(!previous||priority>previous.priority||priority===previous.priority&&(num(p.last_event_at)??0)>(num(previous.p.last_event_at)??0))snapshots.set(p.token_id,v);
  }
  const shares=[...snapshots.values()].map(x=>x.p);
  const open=shares.filter(p=>p.status==='OPEN'&&(num(p.current_size)??0)>epsilon);
  const settle=shares.filter(p=>['REDEEMABLE','REDEEMABLE_LOST'].includes(p.status)&&(num(p.current_size)??0)>epsilon);
  if(!touched&&!open.length&&!settle.length)continue;
  const lots=new Map(), realized=[], fills=[];
  const snapshotTokens=new Set(shares.map(p=>p.token_id));
  const verifiedOpening=Number.isFinite(activityWatermark)&&shares.length>0
    &&shares.every(p=>num(p.first_entry_at)!==null&&num(p.first_entry_at)*1000>activityWatermark)
    &&g.events.every(e=>!e.token||snapshotTokens.has(e.token));
  const usable=historyComplete||verifiedOpening;
  let calc=usable, latestClosed=null, closeKind=null, firstBuy=null, firstSell=null, spend=0, bought=0;
  // Equal-second mixed fills require a source order, otherwise cannot assign moving cost safely.
  const sorted=[...g.events].sort((a,b)=>a.at-b.at);
  const seconds=new Map();
  for(const e of sorted){
   if(e.at>=from)fills.push({at:e.at,kind:e.kind,side:e.side,outcome:e.outcome,token:e.token,qty:e.qty,price:e.price,value:e.value,tx:e.tx});
   if(e.kind==='TRADE'){
    const k=e.at+':'+e.token, prev=seconds.get(k);
    if(prev&&prev!==e.side)calc=false;seconds.set(k,e.side);
    const valid=!!e.token&&e.qty>0&&e.price!==null&&e.price>=0&&e.price<=1&&['BUY','SELL'].includes(e.side);
    if(!valid){calc=false;continue;}
    const lot=lots.get(e.token)??{qty:0,basis:0};
    const value=e.qty*e.price;
    if(e.side==='BUY'){
     firstBuy??=e.at;spend+=value;bought+=e.qty;lot.qty+=e.qty;lot.basis+=value;
    }else{
     firstSell??=e.at;
     if(lot.qty+epsilon<e.qty||lot.qty<=0){calc=false;continue;}
     const cost=lot.basis*Math.min(1,e.qty/lot.qty);
     lot.qty=Math.max(0,lot.qty-e.qty);lot.basis=Math.max(0,lot.basis-cost);
     if(e.at>=from)realized.push({at:e.at,pnl:usd(value-cost)});
     latestClosed=e.at;closeKind='sell';
    }
    lots.set(e.token,lot);
   }else if(e.kind==='REDEEM'){
    // A condition-level redemption cannot be assigned to lots without a verified outcome/quantity.
    // Accept an explicitly identified lot, or a single held lot with a matching quantity.
    const active=[...lots.entries()].filter(([,l])=>l.qty>epsilon);
    const l=e.token?lots.get(e.token):active.length===1?active[0][1]:null;
    if(!l||e.qty===null||e.qty<=0||e.qty>l.qty+epsilon||e.value===null||e.value<0){calc=false;continue;}
    const cost=l.basis*Math.min(1,e.qty/l.qty);
    l.qty=Math.max(0,l.qty-e.qty);l.basis=Math.max(0,l.basis-cost);
    if(e.at>=from)realized.push({at:e.at,pnl:usd(e.value-cost)});
    latestClosed=e.at;closeKind='settlement';
   }else if(structuralKinds.has(e.kind)||g.key.startsWith('combo:')){
    calc=false;
   }else calc=false;
  }
  const remaining=[...lots.values()].reduce((n,l)=>n+l.qty,0);
  const closed=shares.filter(p=>p.status==='CLOSED'&&num(p.realized_pnl)!==null
    &&num(p.last_event_at)!==null&&num(p.last_event_at)*1000<=to
    &&(num(p.current_size)===0||(p.redeemable===true&&num(p.current_size)>0&&num(p.current_price)!==null&&num(p.total_pnl)===num(p.realized_pnl))));
  const seenTokens=new Set(g.events.filter(e=>e.token&&['TRADE','REDEEM'].includes(e.kind)).map(e=>e.token));
  const closedTokens=new Set(closed.map(p=>p.token_id));
  const structural=g.events.some(e=>structuralKinds.has(e.kind));
  const officialAt=closed.length?Math.max(...closed.map(p=>num(p.last_event_at)*1000)):null;
  // Trust terminal position accounting for resolved residual dust as well as sold-out positions.
  // Include both sides and do not apply a lifetime total to the active date window.
  const officialClosed=usable&&closed.length>0&&closed.length===shares.length&&!open.length&&!settle.length
    &&(!structural||closed.length>=2)&&[...seenTokens].every(t=>closedTokens.has(t))&&officialAt>=from
    &&g.events.every(e=>e.at<=officialAt);
  const official=officialClosed?total(closed,p=>num(p.realized_pnl)):null;
  const ledgerClosed=calc&&remaining<=epsilon&&!open.length&&!settle.length&&latestClosed!==null&&latestClosed>=from&&latestClosed>=(firstBuy??0);
  const fullyClosed=officialClosed||ledgerClosed;
  const finishedAt=officialClosed?officialAt:ledgerClosed?latestClosed:null;
  const allInside=closed.every(p=>num(p.first_entry_at)!==null?num(p.first_entry_at)*1000>=from:firstBuy!==null&&firstBuy>=from);
  const useOfficial=official!==null&&allInside;
  const items=useOfficial?[{at:finishedAt,pnl:official}]:calc?realized:[];
  const at=Math.max(from,...inWindow.map(e=>e.at),...shares.map(p=>(num(p.last_event_at)??0)*1000).filter(t=>t<=to));
  const stage=fullyClosed?'closed':settle.length?'settlement':open.length||remaining>epsilon?'open':'unknown';
  const exitKind=fullyClosed?(firstSell!==null?(g.end&&firstSell>=g.end?'post':'sell'):g.end&&finishedAt>=g.end?'settlement':closeKind??'unknown'):'unknown';
  results.push({key:g.key,title:g.title,slug:g.slug,category:g.category,period:g.period,symbol:g.symbol,
   start:g.start,end:g.end, entry:firstBuy,exit:firstSell,exitKind,price:bought?spend/bought:null,stage,at,
   officialPnl:official,closedAt:finishedAt, pnl:items.length?total(items,x=>x.pnl):null,calculation:useOfficial?'official':calc?'gross':'unknown',
   pnlEvents:items,marked:open.length&&open.every(p=>num(p.unrealized_pnl)!==null)?total(open,p=>num(p.unrealized_pnl)):null,
   pendingValue:settle.length&&settle.every(p=>num(p.current_value)!==null)?total(settle,p=>num(p.current_value)):null,
   fills:fills.reverse()});
 }
 return {markets:results.sort((a,b)=>b.at-a.at),unresolved,cashMovements};
}
export function summarizeWallet({activity,combos,positions,from,to,complete=true,fresh=true,activityComplete=complete,activityWatermark=null}){
 const {markets,unresolved,cashMovements}=groupMarkets(activity,combos,positions,from,to,activityComplete,activityWatermark);
 const rounds=markets.filter(x=>x.closedAt!==null&&x.officialPnl!==null).map(x=>({at:x.closedAt,pnl:x.officialPnl,title:x.title,period:x.period,symbol:x.symbol})).sort((a,b)=>b.at-a.at);
 let streak=0,anchor=null,ambiguous=false;
 for(let i=0;i<rounds.length;){
   const at=rounds[i].at, group=[];
   while(i<rounds.length&&rounds[i].at===at)group.push(rounds[i++]);
   if(group.some(x=>x.pnl>0)){anchor=at;ambiguous=group.some(x=>x.pnl<0);break;}
   streak+=group.filter(x=>x.pnl<0).length;
 }
 const unknown=markets.some(x=>x.officialPnl===null&&x.stage!=='open'&&x.at>=(anchor??from))||unresolved.some(e=>e.at===null||e.at>=(anchor??from));
 const riskOK=complete&&fresh&&!ambiguous&&!unknown&&anchor!==null;
 const totals=markets.filter(m=>m.pnl!==null);
 return {markets,cashMovements:cashMovements.map(e=>({at:e.at,kind:e.kind,value:e.value})).sort((a,b)=>b.at-a.at),unresolved:unresolved.filter(x=>x.at===null||x.at>=from).map(e=>({at:e.at,kind:e.kind,side:e.side,qty:e.qty,price:e.price,tx:e.tx})),
   from,to,complete,fresh, total:totals.length?total(totals,x=>x.pnl):null,
   rounds:rounds.slice(0,20),streak:riskOK?streak:null,bounded:false,pending:markets.filter(x=>x.stage==='settlement'||x.stage==='unknown').length};
}
export async function loadWallet(wallet,days,now=Date.now()){
 const key=wallet+':'+days, old=cache.get(key);
 if(old&&now-old.at<45000)return old;
 {
  const signal=AbortSignal.timeout(16_000), read=(path,q)=>get(path,q,signal);
  const second=Math.floor(now/1000), from=days===0?0:second*1000-days*86400000, to=second*1000;
  const q={user:wallet,end:String(second),sort_by:'TIMESTAMP',sort_direction:'DESC',limit:'500'};
  const base={user:wallet,limit:'500'};
  const health=healthCache.at&&now-healthCache.at<15000?Promise.resolve(healthCache.value):read('/status').then(x=>{healthCache.at=Date.now();return healthCache.value=x?.data;}).catch(()=>null);
  const positions=Promise.all(['OPEN','CLOSED','REDEEMABLE','REDEEMABLE_LOST'].map(status=>collect(read,'/positions',
    status==='CLOSED'?{...q,status,start:String(Math.floor(from/1000))}:{...q,status,include_archived:'true',filter_amount:'0'},wallet,3)));
  const [status,a,c,p]=await Promise.all([health,collect(read,'/activity',{...q,start:'1',exclude_deposits_withdrawals:'false'},wallet),collect(read,'/activity/combos',base,wallet,4),positions]);
  const fresh=statusFresh(status,now), activityWindowComplete=a.complete||(a.reason==='limit'&&a.watermark<from);
  const complete=activityWindowComplete&&[c,...p].every(x=>x.complete);
  const feed={activity:a.rows,combos:c.rows,positions:p.flatMap(x=>x.rows),from,to,complete,fresh,
    activityComplete:a.complete,activityWatermark:a.reason==='limit'?a.watermark:null};
  const v={...summarizeWallet(feed),days,at:now,source:'polymarket-wallet-v1',reasons:[...new Set([a,c,...p].map(x=>x.reason).filter(Boolean))],
   available:[a,c,...p].some(x=>x.complete||x.rows.length>0)};
  if(cache.size>=32)cache.delete(cache.keys().next().value);
  if(complete&&fresh)cache.set(key,v);return v;
 }
}

