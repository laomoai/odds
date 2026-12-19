const decimal=x=>typeof x==='string'&&/^\d+(\.\d+)?$/.test(x)?Number(x):NaN;
export function gateCandles(candles,start,interval,bars=44){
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
