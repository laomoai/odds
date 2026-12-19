import {gateCandles} from './gate-candles.v1.mjs';
const gateURL='https://fx-api.gateio.ws/api/v4/futures/usdt/candlesticks';
const symbols=new Set(['BTC','ETH','SOL','XRP','HYPE','BNB','DOGE']);
const intervals={'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400};
const history=148;
export function createChartTransport({fetcher=fetch,now=Date.now,utc=Date.now}={}){
  let networkCooldown=0, rateState=null;
  const marketCooldown=new Map(),pending=new Map(),latest=new Map();
  async function cloud(symbol,period){
    const q=new URLSearchParams({symbol,period,warmup:'1'});
    const response=await fetcher('/api/chart?'+q,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(6200)});
    return response.ok?{data:await response.json(),via:'cloud'}:{response,via:'cloud'};
  }
  async function get(symbol,period){
    if(!symbols.has(symbol)||!Object.hasOwn(intervals,period))throw Error('Unsupported Gate market');
    const key=symbol+':'+period, time=now();
    // Respect an explicit Gate cooldown; don't immediately retry via another exit.
    if(rateState&&rateState.until>time)return {response:rateState.response.clone(),via:'local'};
    if(time<networkCooldown||time<(marketCooldown.get(key)??0))return cloud(symbol,period);
    const q=new URLSearchParams({contract:symbol+'_USDT',interval:period,limit:String(history)});
    try{
      const r=await fetcher(gateURL+'?'+q,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',
        cache:'no-store',redirect:'error',signal:AbortSignal.timeout(1700)});
      const checked=now();
      if(r.status===429){
        const raw=r.headers.get('Retry-After')?.trim();
        const parsed=raw?(/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-checked):NaN;
        const ms=Math.max(30000,Number.isFinite(parsed)?parsed:0);
        const response=new Response(null,{status:429,headers:{'Retry-After':String(Math.ceil(ms/1000))}});
        rateState={until:checked+ms,response};
        return {response:response.clone(),via:'local'};
      }
      if(!r.ok){marketCooldown.set(key,checked+60000);return cloud(symbol,period);}
      const rows=await r.json(), serverAt=utc(), d=intervals[period],start=Math.floor(serverAt/1000/d)*d;
      if(!Array.isArray(rows)||rows.length>history+2)throw Error('Invalid Gate candles');
      const candles=gateCandles(rows,start,d,history);
      if(candles.length===0||candles.at(-1)[0]<start-d)throw Error('Stale Gate candles');
      return {data:{symbol,period,start,sourceAt:serverAt,serverAt,candles},via:'local'};
    }catch{
      networkCooldown=now()+45000;
      return cloud(symbol,period);
    }
  }
  return async function shared(symbol,period){
    const key=symbol+':'+period, old=latest.get(key);
    if(old&&now()-old.at<1350&&old.result.data.start===Math.floor(utc()/1000/intervals[period])*intervals[period])return old.result;
    if(!pending.has(key)){
      pending.set(key,get(symbol,period).then(result=>{
        if(result.data){if(latest.size>=32)latest.delete(latest.keys().next().value);latest.set(key,{at:now(),result});}
        return result;
      }).finally(()=>pending.delete(key)));
    }
    const result=await pending.get(key);
    return result.response?{...result,response:result.response.clone()}:result;
  };
}
