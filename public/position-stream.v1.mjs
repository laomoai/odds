// The authenticated feed is a notification source, never authority to sell.
const endpoint='wss://ws-subscriptions-clob.polymarket.com/ws/user';

export function userStream(creds,{current,status,refresh,invalid,onOrder}){
  let socket,retry,pulse,stopped=false,attempt=0;
  const seen=new Set();
  function close(){
    stopped=true;
    clearTimeout(retry);clearInterval(pulse);
    const old=socket;socket=null;old?.close();
  }
  function later(){
    if(stopped)return;
    status('重连中');
    retry=setTimeout(connect,Math.min(30000,1000*2**Math.min(5,attempt++))+Math.random()*300);
  }
  function connect(){
    if(stopped||!current())return close();
    let ws;
    try{socket=ws=new WebSocket(endpoint)}catch{return later()}
    const valid=()=>!stopped&&socket===ws&&current();
    let heard=Date.now(),ready=false;
    pulse=setInterval(()=>{
      if(!valid())return close();
      if(Date.now()-heard>25000)return ws.close();
      if(ws.readyState===1)ws.send('PING');
    },10000);
    ws.onopen=()=>{
      if(!valid())return ws.close();
      const {key:apiKey,secret,passphrase}=creds;
      ws.send(JSON.stringify({type:'user',auth:{apiKey,secret,passphrase}}));
      ws.send('PING');
      refresh();
    };
    ws.onmessage=({data})=>{
      if(!valid())return;
      if(typeof data!=='string'||data.length>1000000)return;
      let items=[];
      if(data!=='PONG'){
        try{items=JSON.parse(data)}catch{
          if(/invalid|unauthori|auth.*fail/i.test(data))invalid();
          return;
        }
        if(!Array.isArray(items))items=[items];
        if(items.some(e=>e?.error||e?.type==='error'))return invalid();
      }
      heard=Date.now();
      if(!ready){attempt=0;ready=true;status('实时中')}
      for(const e of items){
        if(!e?.market)continue;
        if(e.event_type==='order'&&e.side==='SELL'&&onOrder)queueMicrotask(()=>onOrder(e));
        if(e.event_type==='order'&&Number(e.size_matched)>0 ||
           e.event_type==='trade'&&['MATCHED','MINED','CONFIRMED','FAILED','RETRYING'].includes(e.status)){
          const key=JSON.stringify([e.market,e.event_type,e.id,e.status,e.size_matched]);
          if(e.id&&seen.has(key))continue;
          if(seen.size>=256)seen.delete(seen.values().next().value);
          if(e.id)seen.add(key);
          refresh(e);
        }
      }
    };
    ws.onclose=({code})=>{
      if(socket!==ws||stopped)return;
      clearInterval(pulse);socket=null;
      if([1008,4001,4003,4401,4403].includes(code))return invalid();
      later();
    };
  }
  connect();
  return close;
}

export function fillLabel(event,wallet){
  if(event?.event_type!=='trade'||event.status!=='MATCHED')return '';
  const fills=event.trader_side==='MAKER'
    ? (Array.isArray(event.maker_orders)?event.maker_orders:[]).filter(o=>o?.maker_address?.toLowerCase()===wallet)
    : event.trader_side==='TAKER'?[event]:[];
  if(!fills.length)return '已匹配 · 核对中';
  let size=0,gross=0;
  const side=fills[0].side,outcome=String(fills[0].outcome).toUpperCase();
  for(const f of fills){
    const q=Number(event.trader_side==='MAKER'?f.matched_amount:f.size),p=Number(f.price);
    if(!(q>0&&Number.isFinite(q)&&p>0&&p<1)||side!==f.side||outcome!==String(f.outcome).toUpperCase()||
      !['UP','DOWN'].includes(outcome)||!['BUY','SELL'].includes(side))return '已匹配 · 核对中';
    size+=q;gross+=q*p;
  }
  return '本笔'+(side==='BUY'?'买':'卖')+' '+outcome+' '+Number(size.toFixed(6))+'份 × '+Number((100*gross/size).toFixed(3))+'¢ · 核对中';
}

// Collapse bursts and recheck while settlement and Data API indexing catch up.
export function fillRefresh(label,context,load){
  let timer,expiry,queued=false,round='',step=0,before='',lastRequest=0;
  const signature=x=>JSON.stringify(x?.positions?.map(p=>[p.side,p.size]));
  function clear(){
    clearTimeout(timer);clearTimeout(expiry);round='';queued=false;
    label.hidden=true;label.textContent='';
  }
  function run(){
    clearTimeout(timer);
    const {busy,key}=context();
    if(key!==round)return clear();
    if(busy){queued=true;return}
    const delay=lastRequest+600-Date.now();
    if(delay>0){timer=setTimeout(run,delay);return}
    queued=false;lastRequest=Date.now();
    void load();
  }
  function afterLoad(){
    if(!round)return;
    if(queued)return run();
    const {data,key}=context();
    if(key!==round)return clear();
    if(data&&signature(data)!==before){
      label.hidden=true;
      if(data.positions.every(p=>Number.isFinite(p.principal?.amount)))return clear();
    }
    const wait=[650,1200,2200,3600][step++];
    if(wait){clearTimeout(timer);timer=setTimeout(run,wait);}
  }
  function onFill(e){
    const {data,key,addr,selection,quote}=context();
    if(!addr||!selection||selection.end*1000<=Date.now())return;
    if(!e){if(!document.hidden)void load();return}
    const condition=data?.condition??quote?.condition;
    if(condition&&e.market!==condition)return;
    if(!condition&&document.hidden)return;
    const text=condition?fillLabel(e,addr):'';
    if(text){label.textContent=text;label.hidden=false}
    if(e.status==='FAILED')label.hidden=true;
    before=signature(data);round=key;step=0;
    clearTimeout(expiry);expiry=setTimeout(clear,14000);
    run();
  }
  return {clear,onFill,afterLoad};
}
