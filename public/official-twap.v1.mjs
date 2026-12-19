export const twapMaxAge=18000;
export function validatedTwap(t,start,end,now){
  return t?.source==='polymarket-chainlink-60s'&&Number.isSafeInteger(t.at)&&
    Number.isFinite(t.price)&&t.price>0&&Number.isFinite(now)&&now>=start*1000&&now<end*1000&&
    t.at>=start*1000&&t.at<end*1000&&t.at<=now&&now-t.at<=twapMaxAge?t:null;
}
export function latestTwap(rows,start,end,now){
  if(!Array.isArray(rows)||rows.length>400)return null;
  return rows.reduce((best,x)=>{
    const t=validatedTwap({source:'polymarket-chainlink-60s',at:x?.timestamp,price:x?.value},start,end,now);
    return t&&(!best||t.at>best.at)?t:best;
  },null);
}
