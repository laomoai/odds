const base='https://api.gateio.ws/api/v4/futures/usdt/candlesticks';
const cache=new Map();
const chartBars=44;
const decimal=x=>typeof x==='string'&&/^\d+(\.\d+)?$/.test(x)?Number(x):NaN;
export function gateSide(candles,start){
  if(!Array.isArray(candles))return null;
  const row=candles.find(x=>x?.t===start);
  const open=decimal(row?.o),now=decimal(row?.c);
  if(!Number.isFinite(open)||!Number.isFinite(now)||open<=0||now<=0||!(Number(row?.v)>0))return null;
  return now>open?'up':now<open?'down':'even';
}
export function gateCandles(candles,start,interval,bars=chartBars){
  if(!Array.isArray(candles))return [];
  const byTime=new Map();
  for(const row of candles){
    const t=row?.t;
    if(!Number.isInteger(t)||t>start||t<start-interval*(bars-1)||(start-t)%interval!==0)continue;
    const [o,h,l,c]=[row.o,row.h,row.l,row.c].map(decimal);
    if([o,h,l,c].some(x=>!Number.isFinite(x)||x<=0)||h<Math.max(o,c)||l>Math.min(o,c))continue;
    byTime.set(t,[t,o,h,l,c]);
  }
  return [...byTime.values()].sort((a,b)=>a[0]-b[0]);
}
export async function gateReference(assets,key,start,end){
  const previous=cache.get(key);
  if(previous?.start===start&&Date.now()<end*1000&&Date.now()-previous.sourceAt<2200)return previous;
  const rows=await Promise.all(assets.map(async symbol=>{
    const params=new URLSearchParams({contract:symbol+'_USDT',interval:key,limit:String(chartBars)});
    try{
      const response=await fetch(base+'?'+params,{headers:{'Cache-Control':'no-cache, no-store'},cf:{cacheTtl:0},redirect:'manual',signal:AbortSignal.timeout(2400)});
      if(!response.ok)return null;
      const age=response.headers.get('Age');
      if(age!==null&&(!/^\d+$/.test(age)||Number(age)>2))return null;
      const payload=await response.json();
      const side=gateSide(payload,start), candles=gateCandles(payload,start,end-start);
      const at=Date.now();
      return side&&at<end*1000?{symbol,side,at,candles}:null;
    }catch{return null;}
  }));
  const out={start,end,sourceAt:Date.now(),rows:rows.filter(Boolean)};
  if(!cache.has(key)||cache.get(key).start<=start)cache.set(key,out);
  return out;
}

export const chartIntervals=Object.freeze({'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400});
const seriesCache=new Map();
export async function gateSeries(symbol,period,warmup=false){
  const duration=chartIntervals[period], bars=warmup?148:84;
  const start=Math.floor(Date.now()/1000/duration)*duration;
  const key=symbol+':'+period+':'+bars, old=seriesCache.get(key);
  if(old?.start===start&&Date.now()-old.sourceAt<2800)return {...old,serverAt:Date.now()};
  const params=new URLSearchParams({contract:symbol+'_USDT',interval:period,limit:String(bars)});
  // A second official Gate host keeps 1-minute charts available if one route is unavailable.
  const endpoints=period==='1m'?[base,'https://fx-api.gateio.ws/api/v4/futures/usdt/candlesticks']:[base];
  for(const endpoint of endpoints){
    try{
      const r=await fetch(endpoint+'?'+params,{headers:{'Cache-Control':'no-cache, no-store'},cf:{cacheTtl:0},redirect:'manual',signal:AbortSignal.timeout(period==='1m'?2300:3400)});
      if(!r.ok)throw Error('Gate HTTP '+r.status);
      const age=r.headers.get('Age');
      if(age!==null&&(!/^\d+$/.test(age)||Number(age)>3))throw Error('Old candle response');
      const now=Date.now(), active=Math.floor(now/1000/duration)*duration;
      const candles=gateCandles(await r.json(),active,duration,bars);
      if(!candles.length||candles.at(-1)[0]<active-duration)throw Error('No recent candles');
      const row={symbol,period,start:active,sourceAt:now,candles};
      if((seriesCache.get(key)?.sourceAt??0)<=now)seriesCache.set(key,row);
      return {...row,serverAt:Date.now()};
    }catch{/* try the next official endpoint if available */}
  }
  return null;
}
