import {total} from './review-model.v1.mjs';
export const money=(v,d=2)=>Number.isFinite(v)?Math.abs(v).toFixed(d)+' U':'—';
export const signed=(v,d=2)=>Number.isFinite(v)?(v<0?'−':v>0?'+':'')+money(v,d):'—';
export const tone=n=>n<0?'loss':n>0?'gain':'';
export const pnl=(n,d=2)=>'<b class="'+tone(n)+'">'+signed(n,d)+'</b>';
const fmt=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const stamp=t=>Number.isFinite(t)?fmt.format(t):'—';
export function chart(s,metric){
 const pts=s.points;
 if(!pts.length)return '<div class="empty">暂无可核算事件</div>';
 const narrow=innerWidth<700,W=narrow?390:845,H=narrow?225:265,A=narrow?53:78,B=W-32;
 const high=pts.reduce((n,p)=>Math.max(n,p.net),0),low=pts.reduce((n,p)=>Math.min(n,p.net),0);
 const raw=Math.max(.001,(high-low)/6),k=10**Math.floor(Math.log10(raw)),step=k*[1,2,2.5,5,10].find(z=>z*k>=raw);
 const lo=Math.floor(low/step)*step,hi=Math.ceil(high/step)*step||step;
 const y=n=>H-30-(H-56)*(n-lo)/(hi-lo),x=i=>A+(B-A)*(i+1)/pts.length;
 const label=(i,color)=>'<text class="label" text-anchor="middle" x="'+Math.max(A+15,Math.min(B-22,x(i)))+'" y="'+(y(pts[i]?.net??0)-10)+'" fill="var(--'+color+')">'+signed(pts[i]?.net??0)+'</text>';
 let svg='',notes='';
 for(let i=0;i<=Math.round((hi-lo)/step);i++){
  const n=lo+i*step;
  svg+='<path d="M'+A+' '+y(n)+'H'+B+'" stroke="var(--'+(Math.abs(n)<1e-7?'muted':'line')+')"/><text text-anchor="end" x="'+(A-7)+'" y="'+(y(n)+4)+'">'+Number(n.toFixed(4))+'</text>';
 }
 if(metric===2&&s.drop){
  svg+='<rect x="'+x(s.from)+'" y="19" width="'+(x(s.to)-x(s.from))+'" height="'+(H-49)+'" fill="var(--pink)"/>';
  for(const i of [s.from,s.to])svg+='<path d="M'+x(i)+' 19V'+(H-30)+'" stroke="var(--red)" stroke-dasharray="5 4"/>';
  notes=label(s.from,'green')+label(s.to,'red');
 }else notes=label(pts.length-1,pts.at(-1).net<0?'red':'green');
 svg+='<path d="M'+A+' '+y(0)+pts.map((p,i)=>'H'+x(i)+'V'+y(p.net)).join('')+'" fill="none" stroke="var(--blue)" stroke-width="3" stroke-linejoin="round"/>'+notes;
 const same=stamp(pts[0].at).slice(0,5)===stamp(pts.at(-1).at).slice(0,5);
 let last='',pos=-200;
 pts.forEach((p,i)=>{
  const t=same?stamp(p.at).slice(-5):stamp(p.at).slice(0,5);
  if(t!==last&&x(i)-pos>65){svg+='<text text-anchor="middle" x="'+x(i)+'" y="'+(H-5)+'">'+t+'</text>';pos=x(i);last=t}
  svg+='<rect data-point="'+i+'" data-id="'+i+'" x="'+x(i-1)+'" y="0" height="'+(H-27)+'" width="'+(x(i)-x(i-1))+'" fill="transparent"/>';
 });
 return '<svg viewBox="0 0 '+W+' '+H+'" aria-label="按已实现事件顺序绘制的累计盈亏">'+svg+'</svg>';
}
export function breakdown(s,metric){
 const loss=s.losses[0],range=metric===2,values=range?[...s.contribution.values()]:metric===3&&loss?[loss.pnl]:s.known.map(r=>r.pnl);
 const title=['收益构成','完整场胜负','回撤区间分析','单场亏损分析'][metric];
 const positive=total(values.filter(v=>v>0),v=>v),negative=total(values.filter(v=>v<0),v=>v);
 const bar=(l,n)=>'<div class="line">'+l+'<div class="track"><i class="'+tone(n)+'" data-width="'+Math.abs(n)*100/Math.max(positive,-negative,.000001)+'"></i></div>'+pnl(n)+'</div>';
 const avg=rs=>rs.length?total(rs)/rs.length:null;
 const pair=range?[['高点',s.points[s.from]?.net??0],['低点',s.points[s.to]?.net]]:[['平均盈利',avg(s.wins)],['平均亏损',avg(s.losses)]];
 if(!values.length||metric===3&&!loss)return '<h2>'+title+'</h2><div class="empty">暂无对应场次</div>';
 return '<div class="head"><h2>'+title+'</h2><small>'+(range?(s.from<0?'期初':stamp(s.points[s.from].at))+' – '+stamp(s.points[s.to].at):'按市场汇总')+'</small></div><div class="well">'+pair.map(([l,n])=>'<div class="line">'+l+pnl(n)+'</div>').join('')+'</div>'+
 (metric===1?'<div class="line">盈利场次<b>'+s.wins.length+' 场</b></div><div class="line">亏损场次<b>'+s.losses.length+' 场</b></div>':bar('区间亏损',negative)+bar('区间盈利',positive))+
 '<div class="numbers">'+(metric===1?'完整场合计':'净变化')+'<strong>'+pnl(metric===1?s.closed.length?total(s.closed):null:positive+negative)+'</strong></div>';
}
