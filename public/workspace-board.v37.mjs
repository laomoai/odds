import {recoverySeller} from './recovery-order.v1.mjs?orders=4';
import {mountSession} from './position-session.v1.mjs?orders=3';
import {rememberRoundSample} from './quote-display-memory.v1.mjs';
import {createChartTransport} from './chart-transport.v2.mjs';
import {btcCardSpread,cardSpreadLabel} from './btc-card-spread.v1.mjs';
import {chartSnapshot} from './chart-snapshot.v1.mjs';
import {chartTime} from './chart-time.v1.mjs';
import {validatedTwap} from './official-twap.v1.mjs';
import {createRoundClock,snapshotMatches} from './round-time.v1.mjs';
import {durations as periods,roundWindow} from './round-window.v1.mjs';
import {mountWalletConnect} from './wallet-connect.v4.mjs?live=1';
import {mountRiskHeader} from './risk-header.v10.mjs';
import {quoteHealth} from './quote-health.v1.mjs';
import {diagnoseQuote,quoteCoverageText} from './quote-diagnostic.v2.mjs';
import {mountPositionDesk} from './workspace-position.v16.mjs?live=2';
import {symbolsFor} from './market-scope.v1.mjs';
const names={BTC:'比特币',ETH:'以太坊',SOL:'Solana',XRP:'瑞波币',HYPE:'Hyperliquid',BNB:'BNB',DOGE:'狗狗币'};
const $=s=>document.querySelector(s), panel=$('#board'), settings=$('#settings');
const all=Object.keys(periods).flatMap(p=>symbolsFor(p).map(s=>s+':'+p));
const added=['BTC:4h','BTC:1d'], rolloutKey='poly-odds-watch-btc-long-v1';
const storage='poly-odds-watch-v1';
const defaults=[...all.filter(k=>k.endsWith(':15m')&&!k.startsWith('DOGE:')),...added];
let chosen=defaults,filter='all';
let marketKey=null, preferredKey=null, openBook=null, openSide=null;
try{preferredKey=localStorage.getItem("poly-odds-active-market-v1")}catch{}
try {const old=JSON.parse(localStorage.getItem(storage));if(Array.isArray(old))chosen=[...new Set(old.filter(x=>all.includes(x)))];
 if(!localStorage.getItem(rolloutKey)){chosen=[...new Set([...chosen,...added])];saveOrder();localStorage.setItem(rolloutKey,'1');}}catch{}
function saveOrder(){try{localStorage.setItem(storage,JSON.stringify(chosen));}catch{}}
const results={},errors={},pollIssues={},busy=new Set();
const roundClock=createRoundClock();
const getChart=createChartTransport({utc:()=>roundClock.now()});
let shown=[],cards=new Map(),btcBoardReference=null,btcWatchPeriods=[];
const displaySpreads=new Map(), displaySides=new Map();
const make=(tag,cls,v)=>{const e=document.createElement(tag);e.className=cls||'';if(v)e.textContent=v;return e;};
const cents=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4});
const units=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0});
function depthView(depth,now,roundStart){
  if(!Number.isFinite(depth?.at)||depth.at<roundStart*1000||now-depth.at>=12500||depth.at-now>3000)return {text:'买盘 —'};
  if(depth.shares===0&&depth.floor===null)return {text:'暂无买单'};
  if(!Number.isFinite(depth.floor)||depth.floor<0||depth.floor>=1||!Number.isFinite(depth.shares)||depth.shares<=0)return {text:'买盘 —'};
  const tier=depth.shares<100?'1':depth.shares<500?'2':depth.shares<2000?'3':'4';
  const qty=depth.shares<1?'<1':units.format(Math.floor(depth.shares));
  return {text:'≥'+cents.format(depth.floor*100)+'¢ · ',qty,tier,shares:depth.shares};
}
function renderDepth(cell,view){
  const signature=JSON.stringify(view);
  if(cell.dataset.rendered===signature)return;
  cell.dataset.rendered=signature;
  const label=make('span','depthLabel');
  const meter=make('span','depthMeter'),fill=make('i');
  meter.setAttribute('aria-hidden','true');meter.append(fill);
  if(view.qty===undefined){label.textContent=view.text;fill.style.width='0%';}
  else{
    const qty=make('span','depthQty',view.qty);qty.dataset.tier=view.tier;fill.dataset.tier=view.tier;
    label.append(view.text,qty,' 份');
    // Log scale keeps shallow books visible without treating large quantities as equivalent.
    fill.style.width=Math.min(100,100*Math.log1p(view.shares)/Math.log1p(5000)).toFixed(1)+'%';
  }
  cell.replaceChildren(label,meter);
}
function depthDetails(key,side,row,detail,end,now){
  const view=cards.get(key);if(!view)return;
  const q=row?.[side], data=detail?.sides?.[side];
  const ready=detail?.symbol===key.split(':')[0]&&detail?.period===key.split(':')[1]&&detail.end===end&&
    row?.condition&&detail.condition===row.condition&&data&&data.checkedAt===q?.checkedAt&&
    Number.isFinite(data.checkedAt)&&data.checkedAt>= roundWindow(key.split(':')[1],now).start*1000&&now-data.checkedAt>=-2500&&now-data.checkedAt<12500;
  const bids=ready&&Array.isArray(data.bids)?data.bids.slice(0,3).filter(l=>Array.isArray(l)&&Number.isFinite(l[0])&&l[0]>0&&Number.isFinite(l[1])&&l[1]>0):null;
  const signature=JSON.stringify([side,ready,bids,q?.depth?.floor]);
  if(view.expanded.dataset.rendered===signature)return;view.expanded.dataset.rendered=signature;
  const headline=make('div','depthExpandedTitle',side.toUpperCase()+' · 买盘前三档');
  const meta=make('span','','每档份数');headline.append(meta);
  if(!bids?.length){
    view.expanded.replaceChildren(headline,make('p','depthWaiting',bids?'当前没有买单':'等待本轮盘口…'));return;
  }
  const max=Math.max(...bids.map(x=>x[1]));
  const rows=bids.map(([price,amount],i)=>{
    const line=make('div','depthVolumeRow'),tag=make('span','depthPrice','买'+(i+1)+' '+cents.format(price*100)+'¢');
    const bar=make('span','depthVolumeTrack'),fill=make('i');
    fill.style.width=(amount/max*100).toFixed(2)+'%';bar.setAttribute('aria-hidden','true');bar.append(fill);
    const inRange=Number.isFinite(q?.depth?.floor)&&price+1e-10>=q.depth.floor;
    line.dataset.near=String(inRange);
    line.title=inRange?'这一档计入上方「近 1¢」累计份数':'这一档不计入上方「近 1¢」累计份数';
    const qty=make('strong','',amount<1?'<1':units.format(Math.floor(amount)));
    line.append(tag,bar,qty);return line;
  });
  view.expanded.replaceChildren(headline,...rows);
}
const cn=p=>p==='1d'?'D':p.toUpperCase();
const periodLabel=p=>({'15m':'15 分钟','1h':'1 小时','4h':'4 小时','1d':'日盘'})[p];
function coinLogo(symbol,cls='mark'){
  const img=make('img',cls);
  img.alt='';
  img.decoding='async';
  img.addEventListener('error',()=>{img.style.visibility='hidden';},{once:true});
  img.src='/icons/'+symbol.toLowerCase()+'.png';
  return img;
}
const time=new Intl.DateTimeFormat('zh-CN',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const endsAt=(p,now)=>roundWindow(p,now).end;
const officialQuoteTime=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const quoteTimeText=at=>officialQuoteTime.format(at)+' ET';
const dateTime=new Intl.DateTimeFormat('zh-CN',{timeZone:'America/New_York',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function makeCardClock(symbol,p){
  const root=make('div','cardClock'), label=make('span','cardClockEnd'), seconds=make('span','cardClockSeconds'), progress=make('progress','cardClockBar');
  progress.setAttribute('aria-label',symbol+' '+cn(p)+' 本轮剩余时间');
  root.append(label,progress,seconds);
  return {root,label,progress,seconds};
}
const pad=x=>String(x).padStart(2,'0');
function paintCardClock(clock,p,now){
  const {start,end}=roundWindow(p,now);
  if(clock.end!==end){
    clock.end=end;
    clock.label.textContent=time.format(end*1000)+' ET 截止';
    clock.root.title=dateTime.format(start*1000)+'–'+dateTime.format(end*1000)+' ET';
    clock.root.setAttribute('aria-label',clock.root.title);
    clock.progress.max=end-start;
  }
  const left=Math.max(0,end-now/1000), seconds=Math.ceil(left);
  const text=(p==='4h'||p==='1d'?pad(Math.floor(seconds/3600))+':':'')+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
  if(clock.seconds.textContent!==text)clock.seconds.textContent=text;
  clock.progress.value=left;
  clock.root.classList.toggle('ending',left<=60);
}
function currentEventHref(symbol,period,now=roundClock.now()){
  const data=results[period], {start,end}=roundWindow(period,now);
  if(data?.start!==start||data.end!==end||end*1000-now<=500)return '';
  const slug=symbol.toLowerCase()+'-updown-'+period+'-'+start;
  return data.bySymbol.get(symbol)?.eventSlug===slug?'https://polymarket.com/zh/event/'+slug:'';
}
function eventLink(symbol,period){
  const link=make('a','eventLink');
  link.hidden=true;
  link.target='_blank';
  link.rel='noopener noreferrer';
  link.title='在新标签页打开 '+symbol+' '+cn(period)+' 本轮预测';
  link.setAttribute('aria-label',link.title);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d','M13 5h6v6m0-6-8 8m6-1v6a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h6');
  svg.append(path);link.append(svg);
  const requireCurrent=e=>{
    if(!link.hasAttribute('href')||link.href!==currentEventHref(symbol,period)){
      e.preventDefault();render();
    }
  };
  link.addEventListener('click',requireCurrent);
  link.addEventListener('auxclick',requireCurrent);
  return link;
}
let drag=null;
function move(from,to,restoreFocus=false){
  if(from===to||!shown.includes(from)||!shown.includes(to))return;
  const reordered=shown.slice();
  const targetIndex=reordered.indexOf(to);
  reordered.splice(reordered.indexOf(from),1);
  reordered.splice(targetIndex,0,from);
  const visible=new Set(shown);
  let i=0;
  chosen=chosen.map(k=>visible.has(k)?reordered[i++]:k);
  saveOrder();refreshGrid();
  if(restoreFocus)cards.get(from)?.grip.focus({preventScroll:true});
  $('#sortStatus').textContent=from.replace(':',' · ')+' 移到第 '+(targetIndex+1)+' 位';
}
function clearDrag(){
  if(!drag)return;
  drag.card.classList.remove('dragging');drag.over?.classList.remove('dropTarget');
  const grip=drag.grip,id=drag.id;
  drag=null;
  if(grip.hasPointerCapture(id))grip.releasePointerCapture(id);
}
function markTarget(e){
  if(drag?.id!==e.pointerId)return;
  if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
  drag.moved=true;
  drag.card.classList.add('dragging');
  drag.over?.classList.remove('dropTarget');
  const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.card[data-key]');
  drag.over=target&&target!==drag.card&&panel.contains(target)?target:null;
  drag.over?.classList.add('dropTarget');
}
panel.addEventListener('pointermove',markTarget);
panel.addEventListener('pointerup',e=>{
  if(drag?.id!==e.pointerId)return;
  markTarget(e);
  const {key,over,moved}=drag;
  clearDrag();
  if(moved&&over)move(key,over.dataset.key);
});
for(const event of ['pointercancel','lostpointercapture'])panel.addEventListener(event,e=>{if(drag?.id===e.pointerId)clearDrag();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')clearDrag();});
function refreshGrid(){
  clearDrag();
  shown=chosen.filter(k=>filter==='all'||k.endsWith(':'+filter));
  btcWatchPeriods=Object.keys(periods).filter(p=>shown.includes('BTC:'+p));
  panel.replaceChildren();cards.clear();
  $('#visibleMarkets').textContent=shown.length===chosen.length?shown.length+' 个自选':shown.length+' / '+chosen.length+' 个自选';
  for(const key of shown){
    const [s,p]=key.split(':'),card=make('article','card'),top=make('div','cardHead'),id=make('div','coinRow');
    const mark=coinLogo(s);
    const title=make('div','coinText');title.append(make('h2','',s),make('span','coinName',names[s]));
    card.dataset.key=key;
    const select=make('button','pickMarket');select.type='button';select.setAttribute('aria-label',s+' '+cn(p)+' · 查看 K 线和持仓');
    select.onclick=()=>chooseMarket(key,true);
    card.onclick=e=>{if(!e.target.closest('a,button,input,.depthExpanded'))chooseMarket(key,true);};
    const grip=make('button','grip','⠿'), tail=make('div','cardTail');
    grip.type='button';
    grip.setAttribute('aria-label','排序 '+s+' '+cn(p));
    grip.title='按住拖动；也可用方向键移动';
    grip.addEventListener('pointerdown',e=>{
      if(!e.isPrimary||e.button!==0||shown.length<2)return;
      clearDrag();
      drag={id:e.pointerId,key,card,grip,x:e.clientX,y:e.clientY,over:null,moved:false};
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('keydown',e=>{
      const delta={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key];
      if(!delta)return;
      e.preventDefault();
      const other=shown[shown.indexOf(key)+delta];
      if(other)move(key,other,true);
    });
    const spread=s==='BTC'?make('span','cardSpread','—'):null;
    if(spread){spread.title='本场尚未收到官方报价';tail.append(spread);}
    tail.append(make('span','period',cn(p)),grip);
    const link=eventLink(s,p);id.append(mark,title,link);top.append(id,tail);
    const pair=make('div','pair'), nodes={}, depth={}, expanded=make('div','depthExpanded');
    expanded.id='depth-'+key.replace(':','-');expanded.hidden=true;
    for(const [side,label] of [['up','UP 涨'],['down','DOWN 跌']]){
      const wrap=make('div','side '+side), val=make('strong','','—');wrap.append(make('span','sideLabel',label),val);
      const row=make('button','depthLine cardDepthButton','买盘 —');
      row.type='button';row.dataset.depthSide=side;
      row.setAttribute('aria-label',s+' '+cn(p)+' '+side.toUpperCase()+' 买盘前三档');
      row.setAttribute('aria-expanded','false');row.setAttribute('aria-controls',expanded.id);
      row.onclick=()=>{
        if(openBook===key&&openSide===side){openBook=null;openSide=null;mountBookPanel();render();return;}
        openBook=key;openSide=side;chooseMarket(key,true);poll();
      };
      wrap.append(row);depth[side]=row;nodes[side]=val;pair.append(wrap);
      if(side==='up')pair.append(make('span','colon','：'));
    }
    const clock=makeCardClock(s,p);card.append(clock.root,top,pair,expanded,select);panel.append(card);cards.set(key,{nodes,depth,grip,link,card,select,expanded,clock,spread});
  }
  if(!shown.length){const empty=make('section','empty','这个视图还没有品种。');const b=make('button','','添加品种');b.onclick=()=>$('#manage').click();empty.append(b);panel.append(empty);}
  if(!shown.includes(openBook)){openBook=null;openSide=null;}
  chooseMarket(shown.includes(marketKey)?marketKey:shown.includes(preferredKey)?preferredKey:shown[0]||null);
  render();poll();
}
function visibleBtcQuote(p,now){
  const current=btcCardSpread(btcBoardReference,p,now), {start,end}=roundWindow(p,now);
  const newSample=current.tick?{at:current.tick.at,delta:current.delta,tick:current.tick,target:current.target}:null;
  const last=rememberRoundSample(displaySpreads.get(p),newSample,start,end,now);
  if(displaySpreads.get(p)!==last)displaySpreads.set(p,last);
  return last;
}
function setDelayed(el,flag){
  const value=String(flag);
  if(el.dataset.delayed!==value)el.dataset.delayed=value;
}
function render(){
  const now=roundClock.now();
  const coverage={}, omissions=[];
  for(const key of shown){
    const [s,p]=key.split(':'),c=cards.get(key),data=results[p],{start,end}=roundWindow(p,now);
    paintCardClock(c.clock,p,now);
    if(c.spread){
      const shownQuote=visibleBtcQuote(p,now),{text,sign}=cardSpreadLabel(shownQuote?.delta);
      const delayed=Boolean(shownQuote&&now-shownQuote.at>=18000);
      comparisonValue(c.spread,text);
      if(c.spread.dataset.sign!==sign)c.spread.dataset.sign=sign;
      setDelayed(c.spread,delayed);
      const title=shownQuote?(delayed?'上次官方差价 ':'距本场官方目标价 ')+text+' · '+quoteTimeText(shownQuote.at):'本场尚未收到官方报价';
      if(c.spread.title!==title){c.spread.title=title;c.spread.setAttribute('aria-label',title);}
    }
    const currentSnapshot=data?.end===end, snapshotFresh=currentSnapshot&&Number.isFinite(data.sourceAt)&&now-data.sourceAt>=-2500&&now-data.sourceAt<12500;
    const row=!errors[p]&&snapshotFresh?data.bySymbol.get(s):null;
    const href=currentEventHref(s,p,now);
    coverage[p]??={live:0,total:0};coverage[p].total+=2;
    if(href){
      if(c.link.getAttribute('href')!==href)c.link.href=href;
      c.link.hidden=false;
    }else{
      c.link.hidden=true;
      c.link.removeAttribute('href');
    }
    for(const side of ['up','down']){
      const q=row?.[side], marketMatches=row?.eventSlug===s.toLowerCase()+'-updown-'+p+'-'+start;
      const live=marketMatches&&Number.isFinite(q?.value)&&q.value>0&&Number.isFinite(q?.at)&&q.at>=start*1000&&now-q.at>=-2500&&now-q.at<12500;
      const displayKey=key+':'+side;
      const old=displaySides.get(displayKey)??{};
      const changedMarket=Boolean(marketMatches&&row.condition&&old.condition&&row.condition!==old.condition);
      const prev=changedMarket?{}:old;
      const quote=rememberRoundSample(prev.quote,live?{at:q.at,value:q.value}:null,start,end,now);
      const depthAt=q?.depth?.at;
      const validDepth=marketMatches&&Number.isFinite(depthAt)&&depthAt>=start*1000&&now-depthAt>=-2500&&now-depthAt<12500;
      const depthSample=validDepth?depthView(q.depth,now,start):null;
      const book=rememberRoundSample(prev.book,depthSample&&depthSample.text!=='买盘 —'?{at:depthAt,view:depthSample}:null,start,end,now);
      if(quote!==old.quote||book!==old.book||changedMarket)displaySides.set(displayKey,{quote,book,condition:marketMatches?row.condition:prev.condition});
      const amount=quote?quote.value.toFixed(2):'—';
      const cell=c.nodes[side];
      if(cell.textContent!==amount){
        cell.textContent=amount;
        cell.style.setProperty('--quote-chars',String(Math.max(4,amount.length)));
      }
      const delayed=Boolean(quote&&now-quote.at>=12500);
      const bookDelayed=Boolean(book&&now-book.at>=12500);
      setDelayed(cell,delayed);setDelayed(c.depth[side],bookDelayed);
      const title=quote?(delayed?'上次报价：':'预计到期拿回 ')+amount+' U · '+quoteTimeText(quote.at):'本场尚未收到报价';
      if(cell.title!==title)cell.title=title;
      const bookTitle=book?(bookDelayed?'上次买盘 · ':'近 1¢ 累计买盘 · ')+quoteTimeText(book.at)+' · 点击看实时前三档':'本场尚未收到买盘';
      if(c.depth[side].title!==bookTitle)c.depth[side].title=bookTitle;
      renderDepth(c.depth[side],book?.view??{text:'买盘 —'});
      if(live)coverage[p].live++;
      else{
        const diag=diagnoseQuote({issue:pollIssues[p],bookText:q?.status||row?.status,hasQuote:Number.isFinite(q?.value),currentSnapshot,snapshotReceived:Boolean(data),snapshotFresh});
        const same=omissions.find(x=>x.key===key&&x.code===diag.code);
        if(same)same.sides.push(side.toUpperCase());else omissions.push({key,name:s+' · '+cn(p),sides:[side.toUpperCase()],href,...diag});
      }
    }
  }
  riskHeader.select(marketKey);
  if(marketKey){
    const [s,p]=marketKey.split(':'),end=endsAt(p,now),data=results[p];
    const m=!errors[p]&&data?.end===end&&Number.isFinite(data.sourceAt)&&now-data.sourceAt>=-2500&&now-data.sourceAt<12500?data.bySymbol.get(s):null;
    if(openBook===marketKey&&openSide)depthDetails(marketKey,openSide,m,data?.book,end,now);
    positions.select(s,p,end,currentEventHref(s,p,now));
    positions.mark(m?.condition?{condition:m.condition,up:{price:m.up?.bestBid,at:m.up?.checkedAt},down:{price:m.down?.bestBid,at:m.down?.checkedAt}}:null,now);
  }
  paintQuoteDiagnostic(coverage,omissions);
}
let quoteSignature='', quoteRetryAt=0;
function paintQuoteDiagnostic(coverage,missing){
  const button=$('#connection'), [state]=quoteHealth(coverage,errors,document.hidden);
  const totals=Object.values(coverage).reduce((a,v)=>({live:a.live+v.live,total:a.total+v.total}),{live:0,total:0});
  const copy=quoteCoverageText({state,...totals,missing});
  if(button.dataset.health!==state)button.dataset.health=state;
  if(button.textContent!==copy.badge)button.textContent=copy.badge;
  const tip=missing.length===1?missing[0].name+' '+missing[0].sides.join('/')+'：'+missing[0].reason:copy.summary+' 点击查看明细。';
  if(button.title!==tip){button.title=tip;button.setAttribute('aria-label','报价诊断：'+tip);}
  paintRetryButton();
  const key=JSON.stringify([copy,missing]);if(key===quoteSignature)return;
  quoteSignature=key;
  $('#quoteDiagSummary').textContent=copy.summary;
  $('#quoteDiagHelp').textContent=copy.help;
  const nodes=missing.map(x=>{
    const item=make('li','quoteDiagIssue'),label=make('strong','',x.name+' · '+x.sides.join('/'));
    const why=make('span','quoteDiagReason',x.reason),help=make('p','',x.advice);
    const head=make('div','quoteDiagIssueHead');head.append(label,why);item.append(head,help);
    if(x.href){const link=make('a','quoteDiagLink','打开本场官方盘口 ↗');link.href=x.href;link.target='_blank';link.rel='noopener noreferrer';item.append(link);}
    return item;
  });
  $('#quoteDiagList').replaceChildren(...nodes);
  $('#quoteDiagList').hidden=!nodes.length;
}
function paintRetryButton(){
  const b=$('#quoteDiagRetry'), checking=busy.size>0;
  b.disabled=!shown.length||checking||Date.now()-quoteRetryAt<2400;
  const next=checking?'检查中…':'重新检查';
  if(b.textContent!==next)b.textContent=next;
}
const periodNeeded=()=>new Set(shown.map(k=>k.split(':')[1]));
async function poll(){
  if(document.hidden)return;
  for(const p of periodNeeded()){
    if(busy.has(p))continue;
    busy.add(p);
    const getBook=openBook?.split(':')[1]===p?openBook.split(':')[0]:null;
    const getRef=btcWatchPeriods[0]===p?btcWatchPeriods.join(','):'';
    (async()=>{
      try{
        const r=await fetch('/api/odds?period='+p+(getBook?'&book='+getBook:'')+(getRef?'&btcRef='+encodeURIComponent(getRef):''),{cache:'no-store',signal:AbortSignal.timeout(11000)});
        if(!r.ok)throw Object.assign(Error('HTTP'),{quoteIssue:r.status===429?'rate':'http'});
        const data=await r.json().catch(()=>{throw Object.assign(Error('invalid JSON'),{quoteIssue:'invalid'});});
        if(!Number.isSafeInteger(data?.serverAt)||data.serverAt<=0||!Array.isArray(data.rows))throw Object.assign(Error('invalid data'),{quoteIssue:'invalid'});
        roundClock.observe(data.serverAt);
        if(!snapshotMatches(data,p,roundClock.now())){pollIssues[p]='phase';errors[p]=true;return;}
        results[p]={...data,bySymbol:new Map(data.rows.map(x=>[x.symbol,x]))};
        if(getRef&&getRef===btcWatchPeriods.join(',')&&data.btcReference){
          const prev=btcBoardReference;
          const next=data.btcReference;
          btcBoardReference={targets:{...prev?.targets,...Object.fromEntries(Object.entries(next.targets??{}).filter(([,v])=>v))},tick:(next.tick?.at??0)>=(prev?.tick?.at??0)?next.tick:prev.tick};
          if(marketKey?.startsWith('BTC:'))paintCharts();
        }
        errors[p]=false;delete pollIssues[p];
      }catch(e){errors[p]=true;pollIssues[p]=e.quoteIssue||(e.name==='TimeoutError'?'timeout':'request');}finally{busy.delete(p);render();if(openBook?.split(':')[1]===p&&openBook.split(':')[0]!==getBook)poll();}
    })();
  }
}
const connectedWallet=mountWalletConnect($('#walletDialog'),$('#walletShortcut'));
$('#manage').onclick=()=>{if(!settings.open)settings.showModal()};
const connection=$('#connection'), detail=$('#connectionDetail');
function statusOpen(open){detail.hidden=!open;connection.setAttribute('aria-expanded',String(open));}
connection.onclick=()=>statusOpen(detail.hidden);
$('#quoteDiagRetry').onclick=()=>{if($('#quoteDiagRetry').disabled)return;quoteRetryAt=Date.now();poll();paintRetryButton();};
document.addEventListener('click',e=>{if(!detail.hidden&&!e.target.closest('#connection,#connectionDetail'))statusOpen(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!detail.hidden)statusOpen(false);});
$('#filters').addEventListener('click',e=>{
  const b=e.target.closest('[data-period]');if(!b)return;
  filter=b.dataset.period;for(const x of $('#filters').children)x.setAttribute('aria-pressed',String(x===b));refreshGrid();
});
for(const p of Object.keys(periods)){
  const group=make('fieldset','choices'),legend=make('legend','',periodLabel(p));group.append(legend);
  for(const s of symbolsFor(p)){
    const key=s+':'+p,label=make('label','choice'),input=make('input');input.type='checkbox';input.checked=chosen.includes(key);
    input.onchange=()=>{if(input.checked){if(!chosen.includes(key))chosen=[...chosen,key];}else chosen=chosen.filter(k=>k!==key);saveOrder();refreshGrid();};
    label.append(input,coinLogo(s,'choiceLogo'),document.createTextNode(s));group.append(label);
  }
  $('#choices').append(group);
}
document.addEventListener('visibilitychange',()=>{render();if(!document.hidden){poll();pollCharts();pollTarget();}});
setInterval(poll,3000);setInterval(render,500);

const spans={'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400};
const priceFmt=new Intl.NumberFormat('en-US',{maximumSignificantDigits:8});
const labelPeriod=p=>cn(p);
const chartPeriods=Object.keys(spans), zoomMin=10, zoomMax=120;
const chartPrefs='poly-odds-dual-v1';
let pref={};
try{pref=JSON.parse(localStorage.getItem(chartPrefs))||{};}catch{}
let chartSymbol=null, viewSymbol=pref.symbol, emaOn=pref.ema!==false;
const emaButton=$('#chartEma'),targetButton=$('#chartTarget');
let targetOn=pref.target!==false;
const charts=[], stocks=new Map(), served=new Map(), chartBusy=new Set(), chartRetryTimers=new Map();
const axisClock=chartTime('et');
function crosshairTime(t){return typeof t==='number'?axisClock.stamp(t*1000)+' '+axisClock.label:String(t);}
function tickLabel(t,type){
  if(typeof t!=='number')return null;
  const k=tvLibrary.TickMarkType, ms=t*1000;
  return type===k.Year?axisClock.year(ms):type===k.Month||type===k.DayOfMonth?axisClock.day(ms):axisClock.hour(ms);
}
let ribbonState='';
const ribbon=$('#roundRibbon'), segmentNodes=[...ribbon.querySelectorAll('.ribbonSegment')], stages=[...ribbon.querySelectorAll('.ribbonStages span')];
function paintRoundTime(){
  const text=$('#chartRoundTime');
  if(!marketKey){text.hidden=true;ribbon.hidden=true;return;}
  ribbon.hidden=false;
  const [symbol,p]=marketKey.split(':'),now=roundClock.now(),{start,end}=roundWindow(p,now);
  const ordered=axisClock.range(start,end);
  text.hidden=false;
  if(text.textContent!=='本场 '+ordered)text.textContent='本场 '+ordered;
  text.title='Polymarket 场次时间：'+ordered;
  const left=Math.max(0,Math.ceil(end-now/1000)), passed=Math.min(100,Math.max(0,(1-left/(end-start))*100));
  const phase=Math.min(2,Math.max(0,Math.floor(passed*3/100+1e-9)));
  const key=[marketKey,start,end,left].join(':');if(ribbonState===key)return;ribbonState=key;
  const values={ribbonSymbol:symbol,ribbonPeriod:cn(p),ribbonWindow:ordered,ribbonRemaining:'剩余 '+(left>=3600?pad(Math.floor(left/3600))+':':'')+pad(Math.floor(left/60)%60)+':'+pad(left%60)};
  for(const [id,value] of Object.entries(values))$('#'+id).textContent=value;
  ribbon.dataset.phase=String(phase);
  ribbon.querySelector('[role=progressbar]').setAttribute('aria-valuenow',String(Math.round(passed)));
  const labels=p==='15m'?['盘前看结构','0–5′ 看方向','5–10′ 等确认','10–15′ 检查退出']:['开场','前段','中段','尾段'];
  stages.forEach((node,i)=>{node.textContent=labels[i];node.dataset.current=String(i===phase+1);});
  segmentNodes.forEach((node,i)=>{const pc=Math.min(100,Math.max(0,passed*3-i*100));node.firstElementChild.style.width=pc+'%';node.style.setProperty('--phase-position',Math.min(99,Math.max(1,pc))+'%');node.dataset.current=String(i===phase);});
}
const drawer=$('#positionDrawer'), positionToggle=$('#positionToggle'), positionClose=$('#positionClose'), summary=$('#positionSummary');
function setDrawer(open){
  drawer.hidden=!open;
  positionToggle.setAttribute('aria-expanded',String(open));
  (open?positionClose:positionToggle).focus({preventScroll:true});
}
positionToggle.addEventListener('click',()=>setDrawer(drawer.hidden));
positionClose.addEventListener('click',()=>setDrawer(false));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!drawer.hidden&&!settings.open){setDrawer(false);e.preventDefault();}});
const sharesLabel=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
let summaryKey='';
function mountBookPanel(){
  for(const [key,c] of cards){
    const open=key===openBook;
    c.expanded.hidden=!open;
    for(const [side,b] of Object.entries(c.depth))b.setAttribute('aria-expanded',String(open&&openSide===side));
  }
}
const quickCopy=$('#positionQuickCopy'),copyToast=$('#positionCopyToast');
let quickKey='',quickUntil=0,toastTimer=null,copyVersion=0;
function showCopyToast(text,ok){
  clearTimeout(toastTimer);
  copyToast.dataset.kind=ok?'success':'error';copyToast.textContent=text;
  toastTimer=setTimeout(()=>{copyToast.textContent='';},2600);
}
const liveSession=mountSession($('#positionLive'),connectedWallet,showCopyToast,event=>positions.onFill(event));
const sellRecovery=recoverySeller(connectedWallet,showCopyToast,liveSession);
function positionQuick(state,holdings,until){
  quickUntil=Number.isFinite(until)?until:0;
  const list=state==='active'&&Date.now()<quickUntil?holdings.filter(p=>['up','down'].includes(p.side)&&Number.isFinite(p.size)&&p.size>0):[];
  const k=JSON.stringify(list.map(p=>[p.side,p.recovery,p.trade]));
  if(k===quickKey)return;
  quickKey=k;copyVersion++;quickCopy.hidden=!list.length;
  clearTimeout(toastTimer);copyToast.textContent='';
  quickCopy.replaceChildren(...list.map(({side,recovery,trade})=>{
    const group=make('div','positionCopyPair');group.dataset.side=side;
    for(const quote of recovery){
      const {percent,cents,shares,error,needsGoal}=quote;
      const sell=percent===75;
      const b=make('button','chartTool positionCopyButton');b.type='button';
      const price=cents==null?null:String(cents);
      b.append(make('span','positionCopyLabel',(list.length>1?side.toUpperCase()+' ':'')+(sell?'75% 挂卖':percent+'% 保本')),make('b','positionCopyQty',price!==null?(sell?shares+'份 × ':'')+price+'¢':needsGoal?'填本金':'—'));
      b.title=price!==null?'复制卖出限价（美分）；计划卖 '+shares+' 份，全成才预计回本。':needsGoal?'填写本场还需收回的本金。':error;
      if(sell&&price!==null){
        b.title=trade.symbol+' '+trade.period.toUpperCase()+' '+side.toUpperCase()+' · 75% 保本限价卖出 · '+(trade.manual?'手填':'待收回')+trade.goal+' U。签名即提交，可能立即成交，未成交部分持续挂单。';
      }
      b.onclick=async()=>{
        if(Date.now()>=quickUntil||k!==quickKey){showCopyToast('持仓已过期，请等同步后再操作',false);return;}
        if(needsGoal){setDrawer(true);positions.editRecovery(side,percent);return;}
        if(price===null){showCopyToast(error,false);return;}
        if(sell){
          b.disabled=true;
          try{await sellRecovery(trade,quote,()=>k===quickKey&&Date.now()<quickUntil)}
          finally{b.disabled=false}
          return;
        }
        const n=++copyVersion;
        try{
          await navigator.clipboard.writeText(price);
          if(n===copyVersion&&k===quickKey&&Date.now()<quickUntil)showCopyToast('已复制限价 '+price+'¢',true);
        }catch{
          if(n===copyVersion&&k===quickKey)showCopyToast('复制失败，请手动填写限价 '+price+'¢',false);
        }
      };
      group.append(b);
    }
    return group;
  }));
}
const riskHeader=mountRiskHeader(getChart);
const positions=mountPositionDesk($('#positionDesk'),(state,holdings=[],until)=>{
  positionQuick(state,holdings,until);
  const parts=state==='active'?holdings.map(p=>[p.side,(p.size<.01?'<0.01':sharesLabel.format(p.size))+' 份',p.valuation]):[];
  const k=JSON.stringify([state,parts]);if(k===summaryKey)return;summaryKey=k;
  positionToggle.dataset.position=state;
  if(parts.length){
    summary.setAttribute('aria-live','off');
    summary.replaceChildren(...parts.map(([side,qty,valuation])=>{
      const pill=make('span','positionSummarySide',side.toUpperCase()+' '+qty);
      pill.dataset.side=side;
      pill.append(make('span','positionSummaryValue',' · '+valuation));
      return pill;
    }));
    positionToggle.title='持仓与回本 · 金额为按买一估值，未扣手续费';
  }else{
    summary.setAttribute('aria-live','polite');
    summary.textContent={idle:'持仓',loading:'持仓同步中',empty:'本场无仓',unavailable:'持仓暂不可用'}[state]??'持仓';
    positionToggle.title='展开持仓与回本计算';
  }
});
const priceText=n=>priceFmt.format(n);
const targetStates=new Map(),targetBusy=new Set();
const targetStrip=$('#roundComparison'), deltaLabel=$('#roundDelta');
const comparisonValue=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
const comparisonStatus=$('#roundRefStatus');
function savedTarget(now=roundClock.now()){
  if(!marketKey)return null;
  const [s,p]=marketKey.split(':'),end=endsAt(p,now);
  const row=s==='BTC'?btcCardSpread(btcBoardReference,p,now).target:targetStates.get(marketKey)?.row;
  return row?.start===roundWindow(p,now).start&&row.end===end&&row.eventSlug===s.toLowerCase()+'-updown-'+p+'-'+row.start?row:null;
}
async function pollTarget(){
  if(document.hidden||!marketKey)return;
  const key=marketKey,[s,p]=key.split(':'),now=roundClock.now(),end=endsAt(p,now);
  const slot=key+':'+end, old=targetStates.get(key);
  if(s==='BTC'||savedTarget(now)||targetBusy.has(slot)||(old?.end===end&&performance.now()-old.at<5500))return;
  targetBusy.add(slot);targetStates.set(key,{end,at:performance.now(),row:old?.end===end?old.row:null,tick:old?.end===end?old.tick:null});
  try{
    const q=new URLSearchParams({symbol:s,period:p});
    const r=await fetch('/api/target?'+q,{cache:'no-store',signal:AbortSignal.timeout(7400)});
    if(!r.ok)return;
    const data=await r.json(),row=data.target,start=roundWindow(p,now).start;
    if(!Number.isSafeInteger(data.serverAt)||data.serverAt<=0)return;
    roundClock.observe(data.serverAt);
    if(!snapshotMatches(data,p,roundClock.now()))return;
    if(targetStates.get(key)?.end!==end||data.start!==start||data.end!==end||row?.source!=='polymarket'||
       row.symbol!==s||row.period!==p||row.start!==start||row.end!==end||
       row.eventSlug!==s.toLowerCase()+'-updown-'+p+'-'+start||!Number.isFinite(row.price)||row.price<=0)return;
    const prev=old?.end===end?old.tick:null;
    const tick=validatedTwap(data.tick,start,end,data.serverAt);
    targetStates.set(key,{end,at:performance.now(),row,tick:tick&&(!prev||tick.at>=prev.at)?tick:prev});
  }catch{}finally{targetBusy.delete(slot);paintCharts();}
}
function paintComparison(){
  targetStrip.hidden=!marketKey;
  if(targetStrip.hidden)return;
  const now=roundClock.now(),[s,p]=marketKey.split(':');
  const official=s==='BTC'?visibleBtcQuote(p,now):null;
  const target=official?.target??savedTarget(now);
  const delta=official?.delta??null;
  const {text,sign}=cardSpreadLabel(delta);
  const display=price=>'$'+new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:price<1?6:price<10?4:2}).format(price);
  const delayed=Boolean(official&&now-official.at>=18000);
  if(deltaLabel.dataset.sign!==sign)deltaLabel.dataset.sign=sign;
  if(targetStrip.dataset.sign!==sign)targetStrip.dataset.sign=sign;
  setDelayed(targetStrip,delayed);
  comparisonValue($('#roundMetricLabel'),official?'距目标价':'官方目标价');
  comparisonValue(deltaLabel,official?text:target?display(target.price):'—');
  comparisonValue(comparisonStatus,official?(delayed?'上次报价 · ':'官方均价 · ')+quoteTimeText(official.at):'');
  const title=(target?'官方目标价 '+display(target.price):'本场尚未收到目标价')+
    (official?' · '+(delayed?'上次 Chainlink 60 秒均价 ':'Chainlink 60 秒均价 ')+display(official.tick.price)+' · '+quoteTimeText(official.at):'');
  if(targetStrip.title!==title)targetStrip.title=title;
}
function storeChart(){try{localStorage.setItem(chartPrefs,JSON.stringify({symbol:viewSymbol,upper:charts[0].period,lower:charts[1].period,upperZoom:charts[0].zoom,lowerZoom:charts[1].zoom,ema:emaOn,target:targetOn}));}catch{}}
function chooseMarket(key,user=false){
  const changed=key!==marketKey;
  marketKey=key;
  if(openBook&&openBook!==key){openBook=null;openSide=null;}
  mountBookPanel();
  if(user){preferredKey=key;try{localStorage.setItem('poly-odds-active-market-v1',key)}catch{}}
  for(const [id,c] of cards){c.card.dataset.selected=String(id===key);c.select.setAttribute('aria-pressed',String(id===key));}
  if(!key){chartSymbol=null;positions.select(null);$('#marketTitle').textContent='双周期 K 线';}
  else {
    const [s,p]=key.split(':');chartSymbol=s;viewSymbol=s;
    $('#marketTitle').textContent=s+' · '+cn(p);
    if(user)storeChart();
  }
  $('#chartWorkspace').hidden=!key;$('#chartEmpty').hidden=Boolean(key);
  if(changed){paintCharts();pollCharts();pollTarget();}
  render();
}
let tvLibrary=null,tvLoading=false,tvRetryAt=0;
function loadTv(){
  if(tvLibrary||tvLoading||Date.now()<tvRetryAt)return;
  tvLoading=true;
  import('/vendor/lightweight-charts-5.2.0.mjs').then(lib=>{tvLibrary=lib;tvRetryAt=0;})
    .catch(()=>{tvRetryAt=Date.now()+4500;})
    .finally(()=>{tvLoading=false;paintCharts();});
}
const zoomLimit=n=>Math.min(zoomMax,Math.max(zoomMin,n));
function buildChart(initial,fallback,savedZoom){
  const period=chartPeriods.includes(initial)?initial:fallback, section=make('section','dualChart'),head=make('div','dualChartHead');
  const title=make('strong','dualTitle'), stats=make('span','dualStats'), buttons=make('div','periodButtons');
  buttons.setAttribute('role','group');buttons.setAttribute('aria-label',charts.length?'下图周期':'上图周期');
  const holder=make('div','dualHolder'), empty=make('div','dualEmpty'), surface=make('div','tvSurface');
  const emptyText=make('span','','正在加载 K 线…');
  empty.setAttribute('role','status');empty.dataset.state='loading';empty.append(emptyText);
  surface.setAttribute('role','region');surface.hidden=true;holder.append(surface,empty);
  const zoomButtons=make('div','zoomButtons');
  zoomButtons.setAttribute('role','group');zoomButtons.setAttribute('aria-label',charts.length?'下图缩放':'上图缩放');
  const zoomOut=make('button','','−'),zoomIn=make('button','','+');
  for(const [b,label] of [[zoomOut,'缩小 K 线'],[zoomIn,'放大 K 线']]){
    b.type='button';b.disabled=true;b.title=label;b.setAttribute('aria-label',label);
  }
  zoomButtons.append(zoomOut,zoomIn);
  const zoom=Number.isInteger(savedZoom)&&savedZoom>=zoomMin&&savedZoom<=zoomMax?savedZoom:null;
  const state={period,section,holder,surface,empty,emptyText,title,stats,buttons,zoom,zoomIn,zoomOut};
  zoomOut.onclick=()=>zoomChart(state,false);zoomIn.onclick=()=>zoomChart(state,true);
  for(const p of chartPeriods){
    const b=make('button','',labelPeriod(p));b.type='button';b.dataset.tf=p;
    b.onclick=()=>{if(p===state.period)return;state.period=p;storeChart();paintChart(state);pollCharts();};
    buttons.append(b);
  }
  const timeStatus=make('div','chartTimeStatus');
  timeStatus.title='K 线横轴是每根的开盘时间。数据更新是图表的数据采集时间，并非 Polymarket 最新成交时刻。';
  state.timeStatus=timeStatus;
  const tools=make("div","dualTools");if(!charts.length)tools.append($(".chartActions"));tools.append(buttons,zoomButtons);head.append(title,stats,tools);section.append(head,holder,timeStatus);$('#chartStack').append(section);
  new ResizeObserver(()=>paintChart(state)).observe(holder);
  charts.push(state);
}
function chartKey(ch){return chartSymbol+':'+ch.period;}
function validCandle(k,d,s){return Array.isArray(k)&&k.length===5&&k.every(Number.isFinite)&&k[0]%d===0&&k[0]<=s&&k[0]>=s-147*d&&k.slice(1).every(n=>n>0)&&k[2]>=Math.max(k[1],k[4])&&k[3]<=Math.min(k[1],k[4]);}
// Seed each contiguous series with 20 closes. Do not draw across missing candles.
function ema20(bars,interval){
  const values=new Map(), alpha=2/21;
  let previous=null,count=0,sum=0,ema=0;
  for(const [t,,,,close] of bars){
    if(previous!==null&&t-previous!==interval){count=0;sum=0;ema=0;}
    previous=t;
    if(++count<=20){
      sum+=close;
      if(count<20)continue;
      ema=sum/20;
    }else ema+=(close-ema)*alpha;
    values.set(t,ema);
  }
  return values;
}
function chartPalette(){
  return theme==='light'
    ?{paper:'#ffffff',text:'#586984',grid:'#e9eef6',border:'#dce4f0',up:'#18a87e',down:'#ec627b',live:'#087c59'}
    :{paper:'#141e2f',text:'#a0b0cc',grid:'#202e43',border:'#2b3b56',up:'#31ba92',down:'#ed718b',live:'#35c49b'};
}
function initTv(ch,w,h){
  const {createChart,CandlestickSeries,LineSeries,LineStyle,CrosshairMode}=tvLibrary;
  ch.tv=createChart(ch.surface,{
    width:w,height:h,
    layout:{attributionLogo:true,fontSize:11,fontFamily:'system-ui,-apple-system,sans-serif'},
    rightPriceScale:{scaleMargins:{top:.09,bottom:.10},minimumWidth:w<450?62:79},
    timeScale:{rightOffset:2,minBarSpacing:2,maxBarSpacing:38,timeVisible:true,secondsVisible:false,
      fixLeftEdge:true,tickMarkFormatter:tickLabel},
    localization:{locale:'zh-CN',timeFormatter:crosshairTime},
    crosshair:{mode:CrosshairMode.Normal},
    handleScale:{mouseWheel:true,pinch:true,axisPressedMouseMove:{price:true,time:true},axisDoubleClickReset:{price:true,time:true}},
    handleScroll:{mouseWheel:false,pressedMouseMove:true,horzTouchDrag:true,vertTouchDrag:false},
  });
  ch.k=ch.tv.addSeries(CandlestickSeries,{priceLineVisible:false,lastValueVisible:false,priceLineStyle:LineStyle.Dotted});
  ch.k.applyOptions({autoscaleInfoProvider:base=>{
    const info=base(), target=targetOn?savedTarget():null, range=ch.tv.timeScale().getVisibleLogicalRange();
    // Keep the level in view while following the latest candle, not while browsing history.
    if(target&&info?.priceRange&&range&&ch.rows?.length&&range.to>=ch.rows.length-2){
      info.priceRange.minValue=Math.min(info.priceRange.minValue,target.price);
      info.priceRange.maxValue=Math.max(info.priceRange.maxValue,target.price);
    }
    return info;
  }});
  ch.average=ch.tv.addSeries(LineSeries,{color:'#949aa1',lineWidth:1,lineStyle:LineStyle.Solid,lastValueVisible:false,priceLineVisible:false,crosshairMarkerVisible:false,visible:emaOn});
  ch.tv.subscribeCrosshairMove(e=>{
    ch.picked=e.point?e.seriesData.get(ch.k):null;showChartStats(ch);
  });
  ch.tv.timeScale().subscribeVisibleLogicalRangeChange(range=>updateZoomButtons(ch,range));
}
function updateZoomButtons(ch,range){
  const n=range?range.to-range.from:0;
  ch.zoomIn.disabled=!n||n<=zoomMin+.5;
  ch.zoomOut.disabled=!n||n>=zoomLimit(ch.rows?.length??0)-.5;
}
function zoomChart(ch,closer){
  const timeScale=ch.tv?.timeScale(),range=timeScale?.getVisibleLogicalRange();
  if(!range||!ch.rows?.length)return;
  const n=range.to-range.from,max=zoomLimit(ch.rows.length);
  const next=Math.min(max,Math.max(zoomMin,Math.round(n*(closer ? .8 : 1.25))));
  if(Math.abs(n-next)<.4)return;
  const to=range.to;
  timeScale.setVisibleLogicalRange({from:to-next,to});
  ch.zoom=next;storeChart();
}
function setChartPalette(ch,w){
  const {paper,text,grid,border,up,down,live,filled=false}=chartPalette();
  ch.tv.applyOptions({layout:{background:{type:tvLibrary.ColorType.Solid,color:paper},textColor:text},
    grid:{vertLines:{color:grid,visible:!filled},horzLines:{color:grid}},rightPriceScale:{borderColor:border,minimumWidth:w<450?62:79},
    timeScale:{borderColor:border},crosshair:{vertLine:{color:text},horzLine:{color:text}}});
  ch.k.applyOptions({upColor:up,downColor:down,borderUpColor:up,borderDownColor:down,wickUpColor:up,wickDownColor:down,priceLineColor:live});
}
function showChartStats(ch){
  const k=ch.picked?.open!==undefined?ch.picked:ch.latest;
  const key=k?[k.time,k.open,k.high,k.low,k.close,ch.stale,ch.synced].join('|'):'';
  if(key===ch.statsKey)return;ch.statsKey=key;
  if(!k){ch.stats.textContent='';ch.stats.removeAttribute('title');return;}
  const label='开 '+priceText(k.open)+'　高 '+priceText(k.high)+'　低 '+priceText(k.low)+'　收 '+priceText(k.close);
  ch.stats.textContent=(ch.stale?'行情暂缓 · ':ch.synced?'':'等待新 K 线 · ')+label;
  ch.stats.title=crosshairTime(k.time)+' · '+label;
}
function putChartBars(ch,bars,d,key,w){
  const ts=ch.tv.timeScale(),changed=ch.loadedKey!==key;
  const old=ch.rows??[],range=ts.getVisibleLogicalRange();
  const price=bars.at(-1)[4],precision=price<.1?6:price<1?5:price<10?4:price<100?3:2;
  if(ch.precision!==precision){
    ch.precision=precision;ch.k.applyOptions({priceFormat:{type:'price',precision,minMove:10**(-precision)}});
  }
  const first=bars[0][0],last=bars.at(-1)[0];
  const byTime=new Map(bars.map(k=>[k[0],k])), averages=ema20(bars,d);
  const rows=[],line=[];
  for(let time=first;time<=last;time+=d){
    const k=byTime.get(time),v=averages.get(time);
    rows.push(k?{time,open:k[1],high:k[2],low:k[3],close:k[4]}:{time});
    line.push(v===undefined?{time}:{time,value:v});
  }
  const historyUnchanged=!changed&&old.length===rows.length&&old[0]?.time===first&&
    old.slice(0,-1).every((k,i)=>k.time===rows[i].time&&k.open===rows[i].open&&k.high===rows[i].high&&k.low===rows[i].low&&k.close===rows[i].close);
  if(historyUnchanged&&old.at(-1)?.time===last){
    ch.k.update(rows.at(-1));ch.average.update(line.at(-1));
  }else{
    ch.k.setData(rows);ch.average.setData(line);
    if(changed||!range||!old.length){
      const count=ch.zoom??Math.min(82,Math.max(29,Math.floor((w-75)/7)));
      const to=rows.length+1;
      ts.setVisibleLogicalRange({from:Math.max(0,to-count),to});
      if(changed)ch.tv.priceScale('right').applyOptions({autoScale:true});
    }else{
      // Keep the same candles under the cursor when the API's rolling window advances.
      const following=range.to>=old.length-1.5;
      const shift=(old[0].time-first)/d;
      const to=following?range.to+(last-old.at(-1).time)/d+shift:range.to+shift;
      ts.setVisibleLogicalRange({from:to-(range.to-range.from),to});
    }
  }
  ch.loadedKey=key;ch.rows=rows;ch.latest=rows.at(-1);ch.picked=changed?null:rows.find(k=>k.time===ch.picked?.time);
  updateZoomButtons(ch,ts.getVisibleLogicalRange());
}
function paintChart(ch){
  if(!chartSymbol)return;
  if(!tvLibrary)loadTv();
  const p=ch.period,key=chartKey(ch),d=spans[p],data=stocks.get(key),info=served.get(key);
  if(ch.labelKey!==key){
    ch.labelKey=key;
    ch.title.textContent=chartSymbol+' · '+labelPeriod(p);
    const source='Gate '+chartSymbol+'/USDT 永续，仅供参考，不是 Polymarket 结算价';
    ch.title.title=source;ch.surface.setAttribute('aria-label',source+' · '+labelPeriod(p)+' K 线');
    for(const b of ch.buttons.children)b.setAttribute('aria-pressed',String(b.dataset.tf===p));
  }
  const w=ch.holder.clientWidth,h=ch.holder.clientHeight;
  if(w<150||h<64)return;
  const failures=info?.failures??0,unavailable=failures>=3;
  const stale=Boolean(data&&(unavailable||performance.now()-data.received>16000));
  const liveNow=data?data.serverAt+performance.now()-data.received:Date.now();
  const active=Math.floor(liveNow/1000/d)*d;
  const synced=data?.start===active&&data?.candles.at(-1)?.[0]===active;
  const {bars,signature}=chartSnapshot(data?.candles,active);
  const ready=Boolean(tvLibrary&&bars.length);
  ch.empty.hidden=ready;ch.surface.hidden=!ready;
  if(!ready){
    const unavailableUi=unavailable||(!tvLibrary&&tvRetryAt>0);
    const emptyState=unavailableUi?'unavailable':'loading';
    ch.empty.dataset.state=emptyState;
    const label=info?.limited?'行情源限流，稍后重试…':unavailable?'暂未获取到 K 线，正在重试…':unavailableUi?'图表暂未加载，正在重试…':failures?'K 线暂未取到，正在重试…':'正在加载 K 线…';
    if(ch.emptyText.textContent!==label)ch.emptyText.textContent=label;
    ch.zoomIn.disabled=ch.zoomOut.disabled=true;ch.stats.textContent='';ch.statsKey=undefined;ch.live=false;ch.timeStatus.textContent='K 线开盘 — · 数据更新 —';
    return;
  }
  if(!ch.tv)initTv(ch,w,h);
  if(ch.width!==w||ch.height!==h){ch.width=w;ch.height=h;ch.tv.resize(w,h,true);}
  const paletteKey=theme+':'+(w<450);
  if(ch.paletteKey!==paletteKey){ch.paletteKey=paletteKey;setChartPalette(ch,w);}
  if(key!==ch.loadedKey||signature!==ch.signature){ch.signature=signature;putChartBars(ch,bars,d,key,w);}
  const live=Boolean(synced&&!stale&&failures===0);
  if(ch.live!==live){ch.live=live;ch.k.applyOptions({priceLineVisible:live,lastValueVisible:live});}
  if(ch.emaVisible!==emaOn){ch.emaVisible=emaOn;ch.average.applyOptions({visible:emaOn});}
  const price=targetOn?(savedTarget()?.price??null):null;
  const targetColor=theme==='light'?'#8b550c':'#e7af53';
  const targetOptions={price,color:targetColor,lineWidth:1,lineStyle:tvLibrary.LineStyle.Dashed,axisLabelVisible:true,title:'目标价'};
  if(price===null){
    if(ch.targetLine){ch.k.removePriceLine(ch.targetLine);ch.targetLine=null;}
  }else if(!ch.targetLine)ch.targetLine=ch.k.createPriceLine(targetOptions);
  else if(ch.targetLine.options().price!==price||ch.targetLine.options().color!==targetColor)ch.targetLine.applyOptions(targetOptions);
  ch.stale=stale;ch.synced=synced;showChartStats(ch);
  ch.timeStatus.title=data.via==='local'?'Gate 行情 · 浏览器直连':'Gate 行情 · Cloudflare 备用';
  const timeLabel='K 线开盘 '+axisClock.stamp(ch.latest.time*1000)+' · 数据更新 '+axisClock.sec(data.sourceAt)+' '+axisClock.label+(stale?'（延迟）':'');
  if(ch.timeStatus.textContent!==timeLabel)ch.timeStatus.textContent=timeLabel;
}

function paintCharts(){paintRoundTime();for(const c of charts)paintChart(c);paintComparison();}
function pollCharts(onlyKey){
  const active=new Set(document.hidden||!chartSymbol?[]:charts.map(chartKey));
  for(const [key,timer] of chartRetryTimers)if(!active.has(key)){clearTimeout(timer);chartRetryTimers.delete(key);}
  if(!active.size)return;
  for(const ch of charts){
    const key=chartKey(ch),p=ch.period,s=chartSymbol,d=spans[p], state=served.get(key);
    if((onlyKey&&key!==onlyKey)||chartBusy.has(key)||performance.now()<(state?.next??0))continue;
    chartBusy.add(key);
    let canRetry=true, retryAfter=0, limited=false;
    (async()=>{
      try{
        const {response:r,data:direct,via}=await getChart(s,p);
        if(r&&!r.ok){
          canRetry=r.status===408||r.status>=500;
          const raw=r.headers.get('Retry-After')?.trim();
          if(raw){const seconds=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-Date.now();if(Number.isFinite(seconds))retryAfter=Math.max(0,seconds);}
          if(r.status===429){limited=true;retryAfter=Math.max(retryAfter,5000);}
          throw Error('HTTP '+r.status);
        }
        const data=direct??await r.json();
        if(data.symbol!==s||data.period!==p||!Number.isInteger(data.start)||data.start%d!==0||
           !Number.isFinite(data.sourceAt)||!Number.isFinite(data.serverAt)||data.serverAt<data.sourceAt||
           !Array.isArray(data.candles)||!data.candles.length||data.candles.some((k,i)=>!validCandle(k,d,data.start)||i&&k[0]<=data.candles[i-1][0]))throw Error('K 线数据异常');
        if((stocks.get(key)?.sourceAt??0)<=data.sourceAt)stocks.set(key,{...data,via,received:performance.now()-(data.serverAt-data.sourceAt),serverAt:data.sourceAt});
        served.set(key,{next:performance.now()+1500,failures:0});
      }catch{
        const failures=(served.get(key)?.failures??0)+1;
        const fast=canRetry&&!retryAfter&&!stocks.has(key)&&failures<=2;
        const delay=fast?(failures===1?700:1400)+Math.random()*90:Math.max(retryAfter,4500);
        served.set(key,{next:performance.now()+delay,failures,limited});
        if(delay<2147483600&&!document.hidden&&charts.some(c=>chartKey(c)===key)){
          clearTimeout(chartRetryTimers.get(key));
          chartRetryTimers.set(key,setTimeout(()=>{chartRetryTimers.delete(key);pollCharts(key);},Math.ceil(delay)+5));
        }
      }finally{chartBusy.delete(key);paintCharts();}
    })();
  }
}
const themeKey='poly-odds-theme-v1',themeToggle=$('#themeToggle');
let theme='dark';
try{if(localStorage.getItem(themeKey)==='light')theme='light';}catch{}
function applyTheme(){
  document.documentElement.dataset.theme=theme;
  themeToggle.setAttribute('aria-pressed',String(theme==='light'));
}
applyTheme();
themeToggle.onclick=()=>{
  theme=theme==='dark'?'light':'dark';applyTheme();paintCharts();
  try{localStorage.setItem(themeKey,theme);}catch{}
};
buildChart(pref.upper,'1h',pref.upperZoom);
buildChart(pref.lower,'5m',pref.lowerZoom);
targetButton.setAttribute('aria-pressed',String(targetOn));
targetButton.onclick=()=>{
  targetOn=!targetOn;targetButton.setAttribute('aria-pressed',String(targetOn));
  storeChart();paintCharts();if(targetOn)pollTarget();
};
emaButton.setAttribute('aria-pressed',String(emaOn));
emaButton.onclick=()=>{
  emaOn=!emaOn;emaButton.setAttribute('aria-pressed',String(emaOn));storeChart();paintCharts();
};
setInterval(pollCharts,4500);setInterval(paintCharts,1000);setInterval(pollTarget,2000);
refreshGrid();
