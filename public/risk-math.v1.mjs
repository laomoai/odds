export const riskDefaults=Object.freeze({minutes:45,unit:'pct',pct:[.55,.32,.17],usd:[250,150,80],warn:2,pause:3,sound:false});
export function validRisk(c){
  return Number.isInteger(c?.minutes)&&c.minutes>=10&&c.minutes<=75&&['pct','usd'].includes(c.unit)
    &&['pct','usd'].every(k=>Array.isArray(c[k])&&c[k].length===3&&c[k].every((n,i,a)=>Number.isFinite(n)&&n>0&&(!i||a[i-1]>n)))
    &&Number.isInteger(c.warn)&&Number.isInteger(c.pause)&&c.warn>=1&&c.pause>c.warn&&c.pause<=30&&typeof c.sound==='boolean';
}
export function measureRange(snapshot,minutes,now){
  const minute=Math.floor(now/60000)*60;
  if(snapshot?.period!=='1m'||!Array.isArray(snapshot?.candles)||!Number.isFinite(snapshot.sourceAt)||now-snapshot.sourceAt>95000||snapshot.sourceAt-now>3000)return null;
  const rows=snapshot.candles.filter(k=>Array.isArray(k)&&k[0]>=minute-minutes*60&&k[0]<minute);
  if(rows.length!==minutes||rows.some(([t,,h,l],i)=>t!==minute-(minutes-i)*60||!Number.isFinite(h)||!Number.isFinite(l)||l<=0||h<l))return null;
  const high=Math.max(...rows.map(k=>k[2])),low=Math.min(...rows.map(k=>k[3]));
  return {usd:high-low,pct:(high-low)/((high+low)/2)*100,at:minute*1000};
}
export function assessRisk(range,count,c){
  const level=range?c[c.unit].reduce((n,v,i)=>range[c.unit]<v?i+1:n,0):0;
  if((level>=2&&count>=c.warn)||level===3||count>=c.pause)return {grade:'pause',label:'建议暂停开单',level};
  if(level===2)return {grade:'watch',label:'建议本场先观望',level};
  if(count>=c.warn)return {grade:'half',label:'建议下一笔减半',level};
  if(level===1)return {grade:'light',label:'小仓位，别追价',level};
  return {grade:'plain',label:null,level};
}
