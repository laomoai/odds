const zones=Object.freeze({
  shanghai:['Asia/Shanghai','UTC+8'],
  et:['America/New_York','ET'],
  utc:['UTC','UTC'],
});
export function chartZone(key='shanghai'){
  return Object.hasOwn(zones,key)?key:'shanghai';
}
export function chartTime(key){
  const [timeZone,label]=zones[chartZone(key)];
  const f=o=>new Intl.DateTimeFormat('en-GB',{timeZone,hourCycle:'h23',...o});
  const hour=f({hour:'2-digit',minute:'2-digit'}), sec=f({hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const day=f({month:'2-digit',day:'2-digit'}), year=f({year:'numeric'});
  function dayText(t){
    const p=Object.fromEntries(day.formatToParts(t).map(x=>[x.type,x.value]));
    return p.month+'/'+p.day;
  }
  const stamp=t=>dayText(t)+' '+hour.format(t);
  const range=(start,end)=>{
    const a=start*1000,b=end*1000;
    return stamp(a)+'–'+(dayText(a)===dayText(b)?hour.format(b):stamp(b))+' '+label;
  };
  return {label,hour:t=>hour.format(t),sec:t=>sec.format(t),day:dayText,year:t=>year.format(t),stamp,range};
}
