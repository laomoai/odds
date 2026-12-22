// Public market data only. No wallet inputs or shared trading state.
const steps={'5m':300,'15m':900,'1h':3600};
export async function trendBars(params,assets){
 const symbol=params.get('symbol'),period=params.get('period'),from=Number(params.get('from')),to=Number(params.get('to'));
 const step=Object.hasOwn(steps,period)&&steps[period];
 if(!step||!assets.includes(symbol)||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<1500000000||
   from%step||to%step||to<=from||to-from>1900*step||to*1000>Date.now()+5000)return Response.json({error:'range'},{status:400});
 const q=new URLSearchParams({contract:symbol+'_USDT',interval:period,from,to:to-1});
 for(const host of ['api.gateio.ws','fx-api.gateio.ws']){
  try{
   const res=await fetch('https://'+host+'/api/v4/futures/usdt/candlesticks?'+q,{redirect:'manual',signal:AbortSignal.timeout(4200),cf:{cacheTtl:1800}});
   if(!res.ok)continue;
   const raw=await res.json();
   if(!Array.isArray(raw)||!raw.length||raw.length>2000)continue;
   const bars=new Map();
   for(const r of raw){
    const t=Number(r.t),h=Number(r.h),l=Number(r.l),c=Number(r.c);
    if(t<from||t>=to)continue;
    if(!Number.isSafeInteger(t)||t%step||bars.has(t)||![l,c,h].every(Number.isFinite)||!(0<l&&l<=c&&c<=h))throw Error('invalid bar');
    bars.set(t,[t,h,l,c]);
   }
   if(bars.size)return Response.json({symbol,period,bars:[...bars.values()]},{headers:{'Cache-Control':'public,max-age=1800'}});
  }catch(e){console.warn('trend feed unavailable',host,e.name)}
 }
 return Response.json({error:'unavailable'},{status:503});
}
