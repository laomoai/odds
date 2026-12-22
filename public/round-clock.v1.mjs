import {roundWindow} from './round-window.v1.mjs';
export function mountRoundClock(root,axis){
  const text=document.getElementById('chartRoundTime');
  let last='';
  return function paint(marketKey,now){
    root.hidden=!marketKey;text.hidden=!marketKey;
    if(!marketKey){last='';return}
    const [symbol,p]=marketKey.split(':'),{start,end}=roundWindow(p,now);
    const left=Math.max(0,Math.ceil(end-now/1000)),id=marketKey+':'+end+':'+left;
    if(id===last)return;last=id;
    const range=axis.range(start,end);
    text.textContent='本场 '+range;text.title='Polymarket 场次时间：'+range;
    const passed=1-left/(end-start),phase=Math.max(0,Math.min(2,Math.floor(passed*3+1e-9)));
    const pad=n=>String(n).padStart(2,'0');
    const time=(left>=3600?pad(Math.floor(left/3600))+':':'')+pad(Math.floor(left/60)%60)+':'+pad(left%60);
    const values={ribbonSymbol:symbol,ribbonPeriod:p==='1d'?'D':p.toUpperCase(),ribbonRemaining:time,
      ribbonWindow:axis.hour(start*1000)+' – '+axis.hour(end*1000)+' '+axis.label,
      ribbonDate:axis.day(start*1000)+(axis.day(start*1000)===axis.day(end*1000)?'':' – '+axis.day(end*1000)),
      roundStage:['前段','中段','尾段'][phase]};
    for(const [id,value] of Object.entries(values))document.getElementById(id).textContent=value;
    root.dataset.phase=phase;root.dataset.long=String(time.length>5);
    root.title=range+(p==='15m'?' · '+['0–5′ 看方向','5–10′ 等确认','10–15′ 检查退出'][phase]:'');
    root.querySelector('circle:last-child').setAttribute('stroke-dasharray',(100-passed*100)+' 100');
    const dial=root.querySelector('[role=progressbar]');
    dial.setAttribute('aria-valuenow',String(Math.round(100-passed*100)));
    dial.setAttribute('aria-valuetext','剩余 '+time);
  };
}
