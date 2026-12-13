export function quoteHealth(coverage,errors,hidden=false){
  const periods=Object.keys(coverage);
  if(!periods.length)return ['idle','未选择品种'];
  if(hidden)return ['idle','行情刷新暂停'];
  const count=periods.reduce((n,p)=>n+coverage[p].live,0);
  const full=periods.every(p=>coverage[p].total===coverage[p].live);
  const failed=periods.some(p=>errors[p]);
  if(full&&!failed)return ['healthy','实时更新'];
  if(failed)return ['retry',count?'部分行情重连中':'行情暂不可用，重试中'];
  if(count){
    const missing=periods.filter(p=>!coverage[p].live).map(p=>p.toUpperCase());
    return ['partial',missing.length?missing.join(' / ')+' 报价暂缺':'部分报价可用'];
  }
  return ['idle','等待本轮报价'];
}
