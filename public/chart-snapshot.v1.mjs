const empty=Object.freeze({bars:Object.freeze([]),signature:''});
const memo=new WeakMap();
// Each successful API response supplies a new, immutable candle array.
export function chartSnapshot(candles,active){
  if(!candles?.length)return empty;
  const cached=memo.get(candles);
  if(cached&&(cached.active===active||cached.full&&candles.at(-1)[0]<=active))return cached;
  const full=candles.at(-1)[0]<=active;
  const bars=full?candles:candles.filter(k=>k[0]<=active);
  const snapshot={active,full,bars,signature:bars.length?JSON.stringify(bars):''};
  memo.set(candles,snapshot);
  return snapshot;
}
