export const durations=Object.freeze({'15m':900,'1h':3600,'4h':14400,'1d':86400});
export const longPeriod=p=>p==='4h'||p==='1d';
const ny=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function pseudo(seconds){
 const parts=Object.fromEntries(ny.formatToParts(seconds*1000).filter(p=>p.type!=='literal').map(p=>[p.type,+p.value]));
 return Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute,parts.second)/1000;
}
function actual(local){
 let u=local+5*3600;
 for(let i=0;i<4;i++){const next=u+local-pseudo(u);if(next===u)return u;u=next;}
 return u;
}
export function roundWindow(p,ms=Date.now()){
 const d=durations[p];if(!d||!Object.hasOwn(durations,p))return null;
 const now=Math.floor(ms/1000);
 if(!longPeriod(p)){const start=Math.floor(now/d)*d;return {start,end:start+d};}
 const local=pseudo(now), offset=p==='1d'?43200:0, start=Math.floor((local-offset)/d)*d+offset;
 return {start:actual(start),end:actual(start+d)};
}

