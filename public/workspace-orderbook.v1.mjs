import {bookLevels,saleEstimate} from './orderbook-math.v1.mjs';
const fmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const qtyFmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:6});
const cashFmt=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const price=p=>Number.isFinite(p)?fmt.format(p*100)+'¢':'—';
const qty=n=>qtyFmt.format(n);
const cash=n=>n>0&&n<.01?'< 0.01U':cashFmt.format(n)+'U';
const set=(el,v)=>{if(el.textContent!==v)el.textContent=v;};

export function mountOrderBook(root,toggle){
  const q=s=>root.querySelector(s), sideButtons=[...root.querySelectorAll('[data-book-side]')], sizeButtons=[...root.querySelectorAll('[data-book-size]')];
  const custom=q('#bookCustom'), shares=q('#bookShares'), more=q('#bookMore'), details=q('#bookLevels');
  let selection='', condition=null, roundEnd=0, holding=[], side='up', manualSide=false, mode='custom', snapshot=null, snapshotAt=0, controller=null, nextAt=0, error='', moreOpen=false, renderedLevels=null;
  try{if(localStorage.getItem('odds-book-side-v1')==='down')side='down';}catch{}
  const held=()=>holding.find(x=>x.side===side&&Number.isFinite(x.size)&&x.size>0)?.size??null;
  const syncMode=()=>{
    if(held()&&mode==='custom'&&!custom.value&&!manualSize)mode='50';
    if(!held()&&mode!=='custom')mode='custom';
  };
  let manualSize=false;
  function reset(){
    controller?.abort();controller=null;snapshot=null;nextAt=0;error='';renderedLevels=null;
  }
  function detailsRows(bids,asks){
    if(!moreOpen){renderedLevels=null;return;}
    const key=JSON.stringify([bids.slice(0,5),asks.slice(0,5)]);
    if(key===renderedLevels)return;renderedLevels=key;
    for(const [key,rows] of [['Bids',bids],['Asks',asks]]){
      const list=q('#book'+key);list.replaceChildren(...rows.slice(0,5).map(([p,n])=>{
        const row=document.createElement('div'), px=document.createElement('span'), nEl=document.createElement('span');
        px.textContent=price(p);nEl.textContent=qty(n)+' 份';row.append(px,nEl);return row;
      }));
      if(!rows.length)list.textContent='暂无挂牌';
    }
  }
  function paint(){
    if(root.hidden)return;
    for(const b of sideButtons)b.setAttribute('aria-pressed',String(b.dataset.bookSide===side));
    const owned=held();
    for(const b of sizeButtons){
      b.disabled=b.dataset.bookSize!=='custom'&&!owned;b.setAttribute('aria-pressed',String(b.dataset.bookSize===mode));
    }
    shares.hidden=mode!=='custom';
    const live=snapshot&&performance.now()-snapshotAt<8500;
    const book=live?snapshot.sides[side]:null;
    const bids=book?.bids??[],asks=book?.asks??[];
    const line=arr=>arr.length?price(arr[0][0])+' · '+qty(arr[0][1])+' 份':'—';
    set(q('#bookBid'),line(bids));set(q('#bookAsk'),line(asks));
    set(q('#bookSpread'),bids.length&&asks.length&&asks[0][0]>=bids[0][0]?price(asks[0][0]-bids[0][0]):'—');
    set(q('#bookStatus'),book?(bids.length?'':'当前无买单'):error||(live?'该方向盘口暂不可用':snapshot?'盘口已过期，重试中':'正在读取盘口…'));
    detailsRows(bids,asks);
    const requested=mode==='custom'?Number(custom.value):mode==='100'?owned:Math.floor(owned*(Number(mode)/100)*1e6+1e-7)/1e6;
    const valid=Number.isFinite(requested)&&requested>0&&requested<=1e12;
    const exceeds=valid&&owned&&requested>owned+1e-9;
    const r=book&&valid&&!exceeds?saleEstimate(bids,requested,snapshot.fee):null;
    set(q('#bookValue'),r&&r.filled>0?cash(r.net):'—');
    set(q('#bookNote'),exceeds?'不能超过当前持仓 '+qty(owned)+' 份':!valid?(mode==='custom'?'输入卖出份数':'份数过小，试试自定义'):!book?'等待当前盘口':!r?.filled?'当前无买单可成交':
      [r.partial?'当前盘口只能卖出 '+qty(r.filled)+' / '+qty(requested)+' 份':qty(requested)+' 份',
       ...(r.levels>1?['均价 '+price(r.average)+'（跨 '+r.levels+' 档）']:[]),r.feeKnown?'已估扣吃单费':'未扣费'].join(' · '));
  }
  async function poll(){
    if(root.hidden||document.hidden||!selection||controller||performance.now()<nextAt)return;
    const selected=selection, expected=roundEnd, [symbol,period]=selected.split(':'), c=new AbortController();
    controller=c;nextAt=performance.now()+2850;
    try{
      const params=new URLSearchParams({symbol,period});
      const resp=await fetch('/api/orderbook?'+params,{signal:AbortSignal.any([c.signal,AbortSignal.timeout(6000)]),cache:'no-store'});
      const data=await resp.json();
      if(c.signal.aborted||selection!==selected||roundEnd!==expected)return;
      if(!resp.ok||data.symbol!==symbol||data.period!==period||data.end!==expected||!data.sides||
        (condition&&data.condition!==condition)||!Number.isFinite(data.checkedAt)||!Number.isFinite(data.serverAt)||
        data.serverAt-data.checkedAt>3500||data.checkedAt-data.serverAt>500)throw Error('book');
      for(const s of ['up','down']){
        const b=data.sides[s];data.sides[s]=b&&Array.isArray(b.bids)&&Array.isArray(b.asks)?{bids:bookLevels(b.bids,'bids'),asks:bookLevels(b.asks,'asks')}:null;
      }
      snapshot=data;snapshotAt=performance.now();error='';
    }catch{if(!c.signal.aborted&&selected===selection&&expected===roundEnd){snapshot=null;error='盘口暂不可用，自动重试';nextAt=Math.max(nextAt,performance.now()+1200);}}
    finally{if(controller===c)controller=null;paint();}
  }
  const toggleBook=show=>{
    root.hidden=!show;toggle.setAttribute('aria-expanded',String(show));reset();
    if(show){paint();poll();}
  };
  toggle.onclick=()=>toggleBook(root.hidden);
  q('#bookClose').onclick=()=>{toggleBook(false);toggle.focus({preventScroll:true});};
  root.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();toggleBook(false);toggle.focus({preventScroll:true});}};
  for(const b of sideButtons)b.onclick=()=>{
    side=b.dataset.bookSide;manualSide=true;manualSize=false;custom.value='';mode=held()?'50':'custom';
    try{localStorage.setItem('odds-book-side-v1',side);}catch{}paint();
  };
  for(const b of sizeButtons)b.onclick=()=>{mode=b.dataset.bookSize;manualSize=true;paint();if(mode==='custom')custom.focus({preventScroll:true});};
  custom.oninput=()=>{manualSize=true;paint();};
  more.onclick=()=>{moreOpen=!moreOpen;more.setAttribute('aria-expanded',String(moreOpen));details.hidden=!moreOpen;more.textContent=moreOpen?'收起五档':'更多';paint();};
  setInterval(()=>{if(!root.hidden){paint();poll();}},500);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});
  return {
    select(key,end,id){
      if(key!==selection||end!==roundEnd){
        selection=key;roundEnd=end;condition=id;holding=[];manualSide=false;manualSize=false;mode='custom';custom.value='';
        try{side=localStorage.getItem('odds-book-side-v1')==='down'?'down':'up';}catch{}
        reset();paint();poll();
      }else if(id&&condition!==id){if(snapshot&&snapshot.condition!==id)reset();condition=id;}
      toggle.disabled=!key;
      if(!key&&!root.hidden)toggleBook(false);
    },
    holdings(positions){
      holding=positions;
      if(!manualSide&&!held()&&holding.length)side=holding[0].side;
      syncMode();paint();
    }
  };
}
