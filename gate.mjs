import {gateCandles} from './public/gate-candles.v1.mjs';
export {gateCandles};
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

export const chartIntervals=Object.freeze({'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400});
const seriesCache=new Map();
export async function gateSeries(symbol,period,warmup=false,onFailure){
  const duration=chartIntervals[period], bars=warmup?148:84;
  const start=Math.floor(Date.now()/1000/duration)*duration;
  const key=symbol+':'+period+':'+bars, old=seriesCache.get(key);
  if(old?.start===start&&Date.now()-old.sourceAt<2800)return {...old,serverAt:Date.now()};
  const params=new URLSearchParams({contract:symbol+'_USDT',interval:period,limit:String(bars)});
  // Both hosts serve the same Gate futures feed. Start the backup only
  // after a slow primary or its failure; cancel whichever request loses.
  const primary=new AbortController(), secondary=new AbortController();
  const attempts={};
  const attemptError=(type,meta={})=>Object.assign(new Error(type),{kind:type,meta});
  const fetchSeries=async (name,endpoint,ctl,timeout)=>{
    const started=performance.now();
    try{
    const r=await fetch(endpoint+'?'+params,{headers:{'Cache-Control':'no-cache, no-store'},cf:{cacheTtl:0},redirect:'manual',
      signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(timeout)])});
    if(!r.ok){
      const raw=r.headers.get('Retry-After')?.trim();
      const millis=!raw?NaN:/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-Date.now();
      const retryAfter=Number.isFinite(millis)?Math.max(0,Math.ceil(millis/1000)):null;
      throw attemptError('http',{status:r.status,...(retryAfter!==null?{retryAfter}:{})});
    }
    const age=r.headers.get('Age');
    if(age!==null&&!/^\d+$/.test(age))throw attemptError('invalid_age');
    if(age!==null&&Number(age)>3)throw attemptError('stale_age',{age:Number(age)});
    let payload;
    try{payload=await r.json();}catch(e){if(e instanceof SyntaxError)throw attemptError('invalid_json');throw e;}
    const now=Date.now(), active=Math.floor(now/1000/duration)*duration;
    if(!Array.isArray(payload))throw attemptError('invalid_payload');
    const candles=gateCandles(payload,active,duration,bars);
    if(!candles.length)throw attemptError('no_valid_bars',{rows:payload.length});
    if(candles.at(-1)[0]<active-duration)throw attemptError('stale_bars',{lag:active-candles.at(-1)[0]});
    return {symbol,period,start:active,sourceAt:now-Number(age??0)*1000,candles};
    }catch(error){
      attempts[name]={reason:error?.kind??(error?.name==='TimeoutError'?'timeout':error?.name==='AbortError'?'aborted':'network'),
        ...error?.meta,elapsedMs:Math.round(performance.now()-started)};
      throw error;
    }
  };
  let timer, startBackup;
  const backup=new Promise((resolve,reject)=>{
    startBackup=()=>{if(secondary.signal.aborted||startBackup.started)return;startBackup.started=true;clearTimeout(timer);
      fetchSeries('backup','https://fx-api.gateio.ws/api/v4/futures/usdt/candlesticks',secondary,2500).then(resolve,reject);
    };
    timer=setTimeout(startBackup,650);
  });
  const main=fetchSeries('primary',base,primary,3400).catch(error=>{startBackup();throw error;});
  try{
    const row=await Promise.any([main,backup]);
    const latest=seriesCache.get(key);
    if(!latest||latest.start<row.start||latest.start===row.start&&latest.sourceAt<=row.sourceAt)seriesCache.set(key,row);
    return {...row,serverAt:Date.now()};
  }catch{onFailure?.(attempts);return null;}
  finally{clearTimeout(timer);primary.abort();secondary.abort();}
}
