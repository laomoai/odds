export const netPerShare=(p,f)=>p-f*p*(1-p);
export function estimate(q,bids,rate,goal){
  if(!Number.isFinite(q)||q<=0||!Array.isArray(bids)||!Number.isFinite(rate)||rate<0||rate>1||!Number.isFinite(goal)||goal<=0)return null;
  const book=bids.map(x=>[Number(x[0]),Number(x[1])]).filter(([p,n])=>p>0&&p<1&&Number.isFinite(n)&&n>0).sort((a,b)=>b[0]-a[0]);
  const gross=(size)=>{let total=0,left=Math.min(size,q);for(const [p,n] of book){const used=Math.min(n,left);total+=used*netPerShare(p,rate);left-=used;if(left<=1e-9)break;}return {net:total,filled:Math.min(size,q)-left};};
  let amount=0,left=q,need=null;
  for(const [p,n] of book){const count=Math.min(left,n), one=netPerShare(p,rate);if(amount+count*one>=goal-1e-10){need=q-left+Math.max(0,goal-amount)/one;break;}amount+=count*one;left-=count;if(left<=0)break;}
  const rounded=need===null?null:Math.ceil(Math.max(0,need*100-1e-10))/100;
  const sale=rounded===null?null:gross(rounded);
  const recovery=rounded!==null&&rounded<=q&&sale.filled+1e-8>=rounded&&sale.net+1e-8>=goal?{shares:rounded,net:sale.net,remaining:q-rounded}:null;
  const max=gross(q);
  const options=[.5,.75].map(r=>{
    const shares=Math.floor(q*r*100+1e-10)/100, now=gross(shares);let floor=null;
    if(shares>0)for(let n=1;n<1000;n++){const p=n/1000;if(shares*netPerShare(p,rate)>=goal-1e-8){floor=p;break;}}
    return {r,shares,now,floor};
  });
  return {recovery,max,options,best:book[0]?.[0]??null};
}
