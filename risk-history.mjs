const upstream='https://data-api.polymarket.com/v2';
const scopeTitle='Bitcoin Up or Down';
const maxPages=5,days=14;
const roundPattern=/^btc-updown-15m-(\d{10})$/;
const amount=x=>(typeof x==='number'||typeof x==='string'&&x.trim())&&Number.isFinite(Number(x))?Number(x):NaN;
const terminalStatuses=['REDEEMABLE','REDEEMABLE_LOST'];
const cache=new Map();
function decode(row){
  const slug=row?.event_slug;
  const match=typeof slug==='string'&&slug===row.slug&&roundPattern.exec(slug);
  if(!match)return null;
  const start=Number(match[1]), end=start+900, side=String(row.outcome).toLowerCase();
  if(start%900||!/^0x[0-9a-f]{64}$/i.test(row.condition_id)||!/^\d{1,78}$/.test(row.token_id)||!['up','down'].includes(side))throw Error('invalid round');
  const size=amount(row.current_size), realized=amount(row.realized_pnl), price=amount(row.current_price), cost=amount(row.total_cost_usdc);
  if(!Number.isFinite(size)||size<0)throw Error('invalid position size');
  const resolved=(row.redeemable===true||terminalStatuses.includes(row.status))&&[0,1].includes(price);
  let pnl=null;
  // The CLOSED view may fold residual losses into realized PnL, while the
  // REDEEMABLE view still reports inventory and standalone partial exits.
  // Prefer the latter for a residual to avoid accounting for it twice.
  let priority=0;
  if(row.status==='CLOSED'&&size===0&&Number.isFinite(realized)){pnl=realized;priority=3;}
  else if(resolved&&row.status!=='CLOSED'&&Number.isFinite(realized)&&Number.isFinite(cost)&&cost>=0){
    pnl=realized+size*price-cost;priority=2;
  }else if(resolved&&row.status==='CLOSED'&&Number.isFinite(realized)){pnl=realized;priority=1;}
  return {slug,start,end,side,condition:row.condition_id.toLowerCase(),token:String(row.token_id),pnl,priority,
    last:amount(row.last_event_at)};
}
export function summarizeHistory(rows,now,windowDays=days){
  const groups=new Map(), conditions=new Map();
  for(const row of rows){
    const pos=decode(row);if(!pos||pos.start-300>now/1000||pos.end<now/1000-windowDays*86400)continue;
    if(conditions.has(pos.condition)&&conditions.get(pos.condition)!==pos.slug)throw Error('ambiguous round');
    conditions.set(pos.condition,pos.slug);
    const round=groups.get(pos.slug)??{...pos,positions:new Map()};
    if(round.condition!==pos.condition)throw Error('ambiguous condition');
    const prior=round.positions.get(pos.side);
    if(prior){
      if(prior.token!==pos.token)throw Error('conflicting tokens');
      if(prior.last===pos.last&&prior.priority===pos.priority&&prior.pnl!==pos.pnl)throw Error('conflicting snapshots');
      if(prior.last>pos.last||(!(prior.last<pos.last)&&prior.priority>=pos.priority))continue;
    }
    round.positions.set(pos.side,pos);groups.set(pos.slug,round);
  }
  const rounds=[...groups.values()].sort((a,b)=>b.start-a.start);
  const finished=[], pending=[];
  for(const r of rounds){
    const positions=[...r.positions.values()];
    if(positions.some(p=>p.pnl===null)){
      if(r.end*1000<=now)pending.push(r.end*1000);
      continue;
    }
    const pn=positions.reduce((s,p)=>s+p.pnl,0);
    if(!Number.isFinite(pn))throw Error('invalid pnl');
    const pnl=Math.round(pn*10000)/10000;
    finished.push({slug:r.slug,end:r.end*1000,pnl});
  }
  let streak=0,lastWin=null;
  for(const r of finished){
    if(r.pnl>0){lastWin=r.end;break;}
    if(r.pnl<0)streak++;
  }
  // A past round with a still-open side can change the streak, unlike a currently running position.
  const uncertain=pending.some(at=>lastWin===null||at>=lastWin);
  return {streak:uncertain||!finished.length?null:streak,
    bounded:!lastWin&&streak>0, pending:pending.length, rounds:finished.slice(0,50),days:windowDays,anchored:lastWin!==null};
}
async function read(path,params){
  const r=await fetch(upstream+path+(params?'?'+params:''),{redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw Object.assign(Error('Position history unavailable'),{status:r.status});
  return r.json();
}
async function positions(wallet,status,since){
  const q=new URLSearchParams({user:wallet,status,title:scopeTitle,start:String(since),sort_by:'TIMESTAMP',sort_direction:'DESC',limit:'100'});
  const result=[], cursors=new Set();
  for(let page=0;page<maxPages;page++){
    const j=await read('/positions',q);
    if(!Array.isArray(j?.data)||!j.pagination||j.data.some(x=>typeof x?.proxy_wallet!=='string'||x.proxy_wallet.toLowerCase()!==wallet))throw Error('Unverified history');
    result.push(...j.data);
    const next=j.pagination.next_cursor;
    if(next==null&&j.pagination.has_more!==true)return result;
    if(typeof next!=='string'||!next||cursors.has(next))throw Error('Incomplete history');
    cursors.add(next);q.set('cursor',next);
  }
  throw Object.assign(Error('Partial history'),{code:'PAGE_LIMIT'});
}
export async function loadRiskHistory(wallet,now=Date.now()){
  const previous=cache.get(wallet);
  if(previous&&now-previous.at<35000)return previous;
  const health=(await read('/status'))?.data;
  const computed=Date.parse(health?.computed_at), lag=amount(health?.serving?.lag_seconds);
  if(!Number.isFinite(computed)||computed>now+5000||now-computed>120000||!Number.isFinite(lag)||lag<0||lag>90)throw Error('Stale history');
  // Walk outward only if the current streak has no known winning anchor.
  // A busy wallet should not need to page through all two weeks to show
  // a result already established by yesterday's round.
  const status=['OPEN','CLOSED','REDEEMABLE'];
  let best=null;
  for(const windowDays of [1,3,7,days]){
    const since=Math.floor(now/1000)-windowDays*86400-7200;
    try{
      const rows=(await Promise.all(status.map(s=>positions(wallet,s,since)))).flat();
      best=summarizeHistory(rows,Date.now(),windowDays);
      if(best.anchored||best.pending>0)break;
    }catch(e){
      // If even a day is too busy, read six hours to establish a known lower bound;
      // never turn an empty / truncated sample into a zero streak.
      if(e.code!=='PAGE_LIMIT')throw e;
      if(best)break;
      const shorter=.25;
      const rows=(await Promise.all(status.map(s=>positions(wallet,s,Math.floor(now/1000)-shorter*86400-1800)))).flat();
      best=summarizeHistory(rows,Date.now(),shorter);
      break;
    }
  }
  const value={...best,at:Date.now(),source:'polymarket-v2'};
  if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(wallet,value);
  return value;
}
