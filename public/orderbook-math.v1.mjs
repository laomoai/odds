// The two sides of the book are quoted in USD per outcome share.
export function bookLevels(rows,side){
  if(!Array.isArray(rows))return null;
  const byPrice=new Map();
  for(const row of rows){
    const [rawPrice,rawSize]=Array.isArray(row)?row:[row?.price,row?.size];
    const p=Number(rawPrice),n=Number(rawSize);
    if(p>0&&p<1&&Number.isFinite(n)&&n>0&&n<=1e12){
      const total=(byPrice.get(p)||0)+n;
      if(Number.isFinite(total))byPrice.set(p,total);
    }
  }
  return [...byPrice].sort((a,b)=>side==='bids'?b[0]-a[0]:a[0]-b[0]);
}
export function saleEstimate(bids,requested,fee=null){
  if(!Number.isFinite(requested)||requested<=0||!Array.isArray(bids))return null;
  const feeKnown=Number.isFinite(fee)&&fee>=0&&fee<=1;
  let remaining=requested,gross=0,cost=0,levels=0;
  for(const [price,available] of bids){
    const fill=Math.min(remaining,available);
    if(fill<=0)break;
    remaining-=fill;gross+=fill*price;levels++;
    if(feeKnown)cost+=fill*fee*price*(1-price);
    if(remaining<=1e-9){remaining=0;break;}
  }
  const filled=requested-remaining;
  return {filled,gross,net:gross-cost,feeKnown,levels,partial:remaining>0,average:filled>0?gross/filled:null};
}
