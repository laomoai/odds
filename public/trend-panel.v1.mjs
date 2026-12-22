import {frames,loadTrends,entryOf,holdComparison} from './trend-study.v1.mjs?transport=2';
import {metrics,total} from './review-model.v1.mjs';
import {money,pnl,stamp} from './review-chart.v1.mjs';
const labels=['全部','顺势','逆势','震荡','不明确','待核实'];
const pct=(n,d)=>d?(n*100/d).toFixed(1)+'%':'—';
function result(rs){
 const s=metrics(rs),n=s.wins.length+s.losses.length;
 return '<td>'+rs.length+'</td><td>'+pct(s.wins.length,n)+'</td><td>'+pnl(s.net)+'</td><td>'+pnl(rs.length?s.net/rs.length:null,3)+'</td><td>'+pnl(rs.length?-s.drop:null)+'</td>';
}
function compare(o){
 const x=holdComparison(o);
 if(!x)return '<small>原仓持有对照 · 缺少可核实的余仓结算或完整单向交易</small>';
 return '<div class="numbers jrCompare"><span>实际 '+pnl(o.market.pnl,3)+'</span><span>原仓持有到期 '+pnl(x.hold,3)+'</span><span>'+(x.saved<0?'提前卖出少赚 ':'提前卖出多收 ')+money(x.saved,3)+'</span></div>';
}
export function trendPanel(root,redraw){
 let trendFilter='',pullFilter='',frame=0,bucket=0,rows=[],data=new Map(),controller,loading=false,frequency=0,pace=new Map();
 const small=()=>frames[frame][1],big=()=>frames[frame][0];
 const group=r=>data.get(r)?.align||'待核实';
 const span=r=>'<span data-trend-row="'+rows.indexOf(r)+'">'+cell(r)+'</span>';
 function cell(r){
  const x=data.get(r);
  if(!x)return entryOf(r)?loading?'读取中':'待核实':'—';
  return '<b class="trendTag t'+labels.indexOf(x.align)+'">'+x.align+'</b><small>'+big()+' '+x.trend+' · '+small()+' '+x.pull+'</small>';
 }
 function detail(r){
  const x=data.get(r);
  if(!x)return '<p class="jrNote">'+(loading?'正在读取已收盘 K 线':'缺少完整入场历史、单一方向或连续 K 线，无法判定趋势。')+'</p>';
  return '<div class="well"><div class="head"><b>首笔买入 '+stamp(r.entry)+' · '+x.side+'</b>'+cell(r)+'</div>'+
   (x.h1?'<p>确认高点 '+x.h1+' → '+x.h2+'　低点 '+x.l1+' → '+x.l2+'</p>':'')+
   '<small>'+big()+' 截至 '+stamp(x.end*1000)+'　'+small()+' 截至 '+stamp(x.small*1000)+' · Gate 永续已收盘数据</small></div>';
 }
 const eligible=r=>!!entryOf(r)&&r.calculation==='official'&&r.stage==='closed'&&Number.isFinite(r.pnl);
 function stop(){controller?.abort();controller=null;rows=[];data.clear();loading=false;bucket=frequency=0}
 function run(next,force=false){
  if(!force&&controller&&next.length===rows.length&&next.every((r,i)=>rows[i]===r))return;
  controller?.abort();controller=new AbortController();
  const {signal}=controller;rows=next;data=new Map();loading=true;pace=new Map();
  const last=new Map();
  for(const r of rows.filter(entryOf).sort((a,b)=>a.entry-b.entry)){
   const k=r.symbol+':'+r.period,t=last.get(k);
   pace.set(r,t==null?0:r.entry-t<=30*60000?1:2);last.set(k,r.entry);
  }
  loadTrends(rows,frame,signal).then(map=>{
   if(signal.aborted)return;
   loading=false;data=map;
   root.querySelectorAll('[data-trend-row]').forEach(el=>{const r=rows[Number(el.dataset.trendRow)];if(r)el.innerHTML=cell(r)});
   if(root.querySelector('#trendPanel'))redraw();
  });
 }
 function view(orders,draw){
  const base=rows.filter(eligible).sort((a,b)=>b.entry-a.entry);
  const sample=base.filter(r=>(!frequency||pace.get(r)===frequency)&&
   (!trendFilter||data.get(r)?.trend===trendFilter)&&(!pullFilter||data.get(r)?.pull===pullFilter));
  const select=(id,title,list,current)=>'<select aria-label="'+title+'" id="'+id+'"><option value="">'+title+'</option>'+list.map(v=>'<option '+(v===current?'selected':'')+'>'+v+'</option>').join('')+'</select>';
  const filters=select('jrBig','大趋势 · 全部',['上涨','下跌','震荡','不明确'],trendFilter)+select('jrPull','小周期 · 全部',['反弹中','反弹后转弱','回落中','回落后转强','回调待确认','同向延续'],pullFilter);
  const subset=sample.filter(r=>!bucket||labels[bucket]===group(r));
  const missing=base.filter(r=>!data.has(r)).length;
  const comps=orders.filter(o=>subset.includes(o.market)).map(holdComparison).filter(Boolean);
  const gained=comps.filter(x=>x.saved>0),lost=comps.filter(x=>x.saved<0);
  const mode=frames.map(([a,b],i)=>'<button class="'+(i===frame?'on':'')+'" data-frame="'+i+'">'+a+' / '+b+'</button>').join('');
  const buttons=['全部频次','间隔 ≤ 30 分钟','间隔 > 30 分钟'].map((t,i)=>'<button data-pace="'+i+'" class="'+(i===frequency?'on':'')+'">'+t+'</button>').join('');
  const body=labels.map((l,i)=>{
   const list=sample.filter(r=>!i||group(r)===l);
   if(!list.length&&i>3&&i!==bucket)return '';
   return '<tr class="'+(bucket===i?'active':'')+'"><td><button data-group-index="'+i+'" class="link">'+l+' ›</button></td>'+result(list)+'</tr>';
  }).join('');
  return '<div id="trendPanel"><section class="panel"><div class="head"><h2>入场方向与大趋势</h2><div class="seg">'+mode+'</div></div>'+
   '<div class="head"><div class="row">'+filters+'<div class="seg">'+buttons+'</div></div><small>'+(loading?'正在读取历史 K 线…':big()+' 定趋势 · '+small()+' 看回调　已读取 '+(base.length-missing)+' / '+base.length+' 场'+(missing?' <button data-retry-trend class="link">重试</button>':''))+'</small></div>'+
   '<div class="scroll"><table><thead><tr><th>首笔入场</th><th>完整场次</th><th>胜率</th><th>已实现盈亏</th><th>场均盈亏</th><th>组内最大回撤</th></tr></thead><tbody>'+body+'</tbody></table></div>'+
   '<p class="jrNote">只统计本期官方完整的单向涨跌场，胜率排除持平。间隔按所选范围内同品种同预测周期相邻场次的首次买入计算，无前一场只计入全部频次。分组结果仅描述历史，样本少时请谨慎解读。</p>'+
   '<details><summary>如何判定顺势、逆势和回调？</summary><p class="jrNote">使用 Gate USDT 永续行情，仅取首笔买入前已收盘的 K 线，不代表结算价。最近 36 根大周期 K 线中，左右各两根都比它低的高点为波峰，波谷同理。最近两个波峰与波谷一起抬高为上涨，一起降低为下跌，最新收盘突破相反结构则归入震荡。上涨买 UP 或下跌买 DOWN 为顺势，反之为逆势。小周期先逆向收盘，再顺大趋势收盘突破上一根高低点，记为回落后转强或反弹后转弱。回调标签不能确认未来是否反转。</p></details></section>'+
   '<section class="panel trendGap"><div class="head"><h2>'+labels[bucket]+' · 回本卖出与原仓持有到期</h2><small>可核实 '+comps.length+' 场</small></div>'+
   (comps.length?'<div class="numbers jrCompare"><span>提前退出多收 '+money(total(gained,x=>x.saved))+'</span><span>提前退出少赚 '+money(-total(lost,x=>x.saved))+'</span><span>实际减持有 '+pnl(total(comps,x=>x.saved))+'</span></div>':'<small>暂无满足对照条件的记录，缺少余仓结算证据的场次不推算。</small>')+
   '<p class="jrNote">固定买入不变，对照保本挂单后实际退出（含手动卖出）和原仓持有至结算，仅含回本且余仓结算可核实的单向场次。</p></section>'+
   '<section class="panel trendGap"><div class="head"><h2>'+labels[bucket]+' · 场次明细</h2><small>按首笔买入倒序 · 点击查看高低点</small></div>'+draw(subset)+'</section></div>';
 }
 function click(d){
  if('frame'in d||'retryTrend'in d){if('frame'in d)frame=+d.frame;bucket=0;run(rows,true)}
  else if('groupIndex'in d)bucket=+d.groupIndex;
  else if('pace'in d){frequency=+d.pace;bucket=0}
  else return false;
  return true;
 }
 function input(el){
  if(el.id==='jrBig'){trendFilter=el.value;pullFilter=''}
  else if(el.id==='jrPull')pullFilter=el.value;
  else return false;
  bucket=0;return true;
 }
 return {span,detail,compare,view,run,stop,click,input,clear:()=>{bucket=frequency=0;trendFilter=pullFilter=''}};
}
