import {trendPanel} from './trend-panel.v1.mjs?transport=2';
import {escapeHtml as esc} from './review-wallet-math.v1.mjs';
import {total,metrics,fees,amounts,analyze} from './review-model.v1.mjs';
import {money,signed,pnl,chart,breakdown,stamp,tone} from './review-chart.v1.mjs';
const pct=v=>Number.isFinite(v)?(100*v).toFixed(1)+'%':'—';
const duration=s=>s==null?'—':[Math.floor(s/60),Math.floor(s%60)].map(n=>String(n).padStart(2,'0')).join(':');
const dir=r=>[...new Set(r.fills.filter(f=>f.kind==='TRADE'&&f.outcome).map(f=>f.outcome.toUpperCase()))].join(' / ')||'—';
const badge=t=>'<b class="badge '+(t==='DOWN'?'down':'')+'">'+esc(t)+'</b>';
const name=r=>'<span class="jrName">'+esc(r.symbol?r.symbol+' '+(r.period||'').toUpperCase():r.title)+'</span>';
const price=n=>Number.isFinite(n)?Number((100*n).toFixed(4))+'¢':'—';
const fee=v=>v==null?'—':'≈ '+Number(v.toFixed(6))+' U';
const progress=o=>o.progress+(o.cancelled&&o.matched>0?' · 已撤':'');
const stat=o=>o.recovered==null?'待核实':o.recovered?'已回本':'未回本';
const foot='手续费估算基于本期逐笔成交价 × 份数与实际收付款之差，缺数据用 —。费用只展示，不重复扣减。';
const labels=['全部匹配','部分匹配','尚未匹配','撤单未匹配','待核实'];
const colors=['#1563f8','#ffb13d','#96adc9','#a077df','#ced7e6'];
const buttons=(arr,key,v)=>'<div class="seg">'+arr.map((t,i)=>'<button data-'+key+'="'+i+'" class="'+(v===i?'on':'')+'">'+t+'</button>').join('')+'</div>';
function cards(items,active,key){
 return '<div class="cards">'+items.map(([l,v,small,c],i)=>'<button data-'+key+'="'+i+'" class="kpi '+(active===i?'on':'')+'">'+l+'<strong class="'+(c||'')+'">'+v+'</strong><small>'+small+'</small></button>').join('')+'</div>';
}
function table(head,body){
 return body?'<div class="scroll"><table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>':'<div class="empty">当前筛选没有记录</div>';
}
const cells=list=>list.map(x=>'<td>'+x+'</td>').join('');
function timeline(o){
 const r=o.market,entry=r?.fills.filter(f=>f.token===o.asset&&f.side==='BUY').at(-1);
 const steps=[[stamp(entry?.at),'买入','挂单前 '+o.size+' 份'],[stamp(o.at),'75% 挂卖',o.shares+' 份 × '+o.cents+'¢'],
  [o.hit?stamp(o.hit):progress(o),stat(o),'卖出回款 '+money(o.cash,4)],[stamp(o.end),'余仓结算',money(o.tail,4)]];
 return '<div class="steps">'+steps.map(([t,l,v])=>'<div class="step"><div><b>'+t+'</b><p>'+l+'</p><small>'+v+'</small></div></div>').join('')+'</div><div class="formula '+(r?.pnl<0?'negative':'')+'"><span>挂单时待回 '+money(o.goal,4)+'</span><span>已匹配 '+(Number.isFinite(o.matched)?o.matched+' 份':'待核实')+'</span><span>整场已实现 '+pnl(r?.pnl,4)+'</span></div>';
}
function ring(os,bucket){
 let end=0;const arcs=[],parts=[];
 labels.forEach((l,i)=>{
  const n=os.filter(o=>o.progress===l).length;if(!n)return;
  const start=end;end+=n*100/os.length;arcs.push(colors[i]+' '+start+'% '+end+'%');
  parts.push('<button class="legend '+(bucket===i+4?'on':'')+'" data-bucket="'+(bucket===i+4?0:i+4)+'"><span><i data-color="'+i+'"></i>'+l+'</span><b>'+n+' 笔<small>'+pct(n/os.length)+'</small></b></button>');
 });
 return '<div class="donutbox"><div class="donut" data-arcs="'+arcs.join(',')+'"><div>'+os.length+' 笔<small>已受理</small></div></div><div class="legends">'+parts.join('')+'</div></div>';
}
export function pages(root,details){
 const $=id=>root.querySelector('#'+id),body=$('reviewBody'),dialog=$('jrDialog'),tip=$('jrTip');
 let index=new Map(),rows=[],orders=[],page,summary,subset,filtered,selected,range=false;
 let metric=2,bucket=0,kind=0,direction='全部方向',q='',order=0,offset=0;
 const limit=10;
 const trends=trendPanel(root,render);
 const reset=()=>{trends.clear();subset=null;range=false;selected=null;offset=kind=order=bucket=0;q='';direction='全部方向';dialog.close();tip.hidden=true};
 const linked=r=>index.get(r)||[];
 function marketTable(rs,full=false){
  const sort=(text,i)=>'<button class="link" data-sort="'+i+'">'+text+(Math.floor(order/2)===i?order%2?' ↑':' ↓':' ↕')+'</button>';
  return table(['场次',...(full?[sort('最近活动',0)]:[]),'方向','入场趋势','买入均价','买入支出',...(full?['保本单','手续费（估）']:[]),'卖出回款','赎回收入',full?sort('已实现',1):range&&page==='summary'?'区间贡献':'已实现','操作'],
   rs.map(r=>{
    const i=rows.indexOf(r),tag=linked(r).map(a=>a.side.toUpperCase()+' '+progress(a)).join(' / ');
    return '<tr data-market="'+i+'">'+cells([name(r)+'<small>'+(!full?stamp(r.at)+' · ':'')+({open:'持仓中',closed:'已结束',settlement:'待结算'}[r.stage]||'待核实')+'</small>',...(full?[stamp(r.at)]:[]),badge(dir(r)),trends.span(r),price(r.price),money(amounts(r.fills,'BUY'),3),...(full?[tag||'—',fee(fees(r))]:[]),money(amounts(r.fills,'SELL'),3),money(amounts(r.fills,'REDEEM'),3),pnl(!full&&range&&page==='summary'?summary.contribution.get(r):r.pnl,3)+(r.calculation==='gross'?'<small>毛估算</small>':''),'<button class="link" data-market="'+i+'">查看详情 ›</button>'])+'</tr>';
   }).join(''));
 }
 function overview(){
  const s=summary=metrics(rows),n=s.wins.length+s.losses.length;
  range=metric===2;
  filtered=range?s.negatives:metric===3?s.losses:metric===1?s.closed:rows;
  const m=s.losses[0]?.pnl;
  return cards([['已实现盈亏',signed(s.net),'已核算 '+s.known.length+' / '+rows.length+' 个市场',tone(s.net)],
   ['胜率',pct(s.wins.length/n),s.wins.length+' 胜 · '+s.losses.length+' 负 · 官方完整场'],
   ['最大回撤',signed(s.known.length?-s.drop:null),'已实现盈亏从前高至后低的最大跌幅','loss'],
   ['单场最大亏损',signed(m??(s.closed.length?0:null)),'仅统计本期官方完整场','loss']],metric,'metric')+
   '<div class="pair"><section class="panel plot"><div class="head"><h2>累计已实现盈亏</h2><small>按入账事件 · 点击查看场次</small></div>'+chart(s,metric)+'</section><section class="panel breakdown">'+breakdown(s,metric)+'</section></div>'+
   '<section class="panel"><div class="head"><h2>'+['近期交易','完整场胜负','回撤期间的亏损场次','单场亏损排行'][metric]+'</h2>'+(filtered.length?'<button class="link" data-all>查看全部 '+filtered.length+' 场 →</button>':'')+'</div>'+marketTable(filtered.slice(0,3))+'</section>'+
   '<p class="jrNote">曲线按区间已实现事件计算，含标记为毛估算的记录，不含浮盈亏。胜率剔除持平场。未实现 '+signed(totalOrNull(rows,'marked'))+' · 待结算价值 '+money(totalOrNull(rows,'pendingValue'))+'</p>';
 }
 function totalOrNull(rs,key){const a=rs.filter(r=>Number.isFinite(r[key]));return a.length?total(a,r=>r[key]):null}
 function pager(){
  return filtered.length>limit?'<div class="pager"><small>共 '+filtered.length+' 条</small><button data-move="-1" '+(!offset?'disabled':'')+'>上一页</button>'+(offset/limit+1)+' / '+Math.ceil(filtered.length/limit)+'<button data-move="1" '+(offset+limit>=filtered.length?'disabled':'')+'>下一页</button></div>':'';
 }
 function recovery(){
  const ok=orders.filter(o=>o.recovered),valid=orders.filter(o=>o.recovered!=null),times=ok.map(o=>o.delay).sort((a,b)=>a-b),n=times.length;
  const med=n?Math.round((times[Math.floor(n/2)]+times[Math.floor((n-1)/2)])/2):null;
  filtered=orders.filter(o=>[true,o.recovered===true,o.recovered===false,o.recovered==null][bucket]||bucket>=4&&labels[bucket-4]===o.progress);
  if(offset>=filtered.length)offset=0;
  if(!filtered.includes(selected))selected=filtered[offset];
  const o=selected;
  const head=cards([['已挂保本单',orders.length+' 笔','本机本钱包 · 交易所已受理'],['到期前回本率',pct(n/valid.length),n+' / '+valid.length+' 笔可核实 · 待核实 '+(orders.length-valid.length),'gain'],['回本耗时中位数',duration(med),'首次买入至净回款覆盖本金'],['余仓结算收入',money(totalOrNull(ok,'tail'),3),'已核实 '+ok.filter(r=>r.tail!=null).length+' 笔','gain']],-1,'stat');
  const note='<p class="jrNote">仅记录新版在本浏览器受理的 75% 单，清理网站数据会丢失关联。匹配进度取自在线订单推送，离线可能不完整。回本按同方向挂单后至到期前的实际卖出回款核算，含手动卖出。匹配不等于回本，资料不足不计成功率。</p>';
  if(!orders.length)return head+'<section class="panel empty"><h2>当前范围暂无关联保本单</h2><p>首次使用新版 75% 挂卖并获受理后，记录会出现在这里。历史成交可在交易记录中查看。</p><button class="link" data-view="markets">查看交易记录 →</button></section>'+note;
  return head+'<div class="pair recovery"><section class="panel"><div class="head"><h2>保本单匹配情况</h2><small>点击图例筛选</small></div>'+ring(orders,bucket)+'</section><section class="panel timeline">'+(o?'<div class="head"><h2>单场回顾 · '+name(o)+' '+badge(o.side.toUpperCase())+'</h2><small>'+stamp(o.at)+'</small></div>'+timeline(o)+trends.compare(o):'当前筛选无记录')+'</section></div>'+
   '<section class="panel"><div class="head"><h2>保本记录 '+(bucket>=4?'· '+labels[bucket-4]:'')+'</h2>'+buttons(['全部','已回本','未回本','待核实'],'bucket',bucket)+'</div>'+
   table(['场次','方向','待回本金','挂卖价','匹配进度','回本耗时','余仓收入','整场已实现','操作'],filtered.slice(offset,offset+limit).map(a=>{
    const i=orders.indexOf(a);
    return '<tr class="'+(a===o?'active':'')+'" data-pick="'+i+'">'+cells([name(a)+'<small>'+stamp(a.at)+'</small>',badge(a.side.toUpperCase()),money(a.goal,4),Number(a.cents)+'¢',progress(a)+(Number.isFinite(a.matched)?'<small>'+pct(a.matched/a.shares)+'</small>':''),a.delay==null?stat(a):duration(a.delay),money(a.tail,3),pnl(a.market?.pnl,3),'<button class="link" data-order="'+i+'">查看详情 ›</button>'])+'</tr>';
   }).join(''))+pager()+'</section>'+note;
 }
 function records(){
  const base=subset||rows,wins=base.filter(r=>r.pnl>0),losses=base.filter(r=>r.pnl<0);
  return cards([['涉及市场',base.length+' 场','所选范围 · 含未结算'],['盈利场次',wins.length+' 场','合计 '+signed(total(wins)),'gain'],['亏损场次',losses.length+' 场','合计 '+signed(total(losses)),'loss'],['已挂保本单',base.filter(r=>linked(r).length).length+' 场','仅本浏览器已关联场次']],kind,'kind')+
  '<section class="panel">'+(subset?'<div class="numbers">来自概览 · '+['近期交易','完整场胜负','回撤期间亏损场次','单场亏损排行'][metric]+'<button class="link" data-clear>取消限定 ×</button></div>':'')+
  '<div class="head">'+buttons(['全部','盈利','亏损','已挂单','已回本'],'kind',kind)+'<div class="row"><select id="jrDir" aria-label="交易方向">'+['全部方向','UP','DOWN'].map(t=>'<option '+(t===direction?'selected':'')+'>'+t+'</option>').join('')+'</select><input type="search" id="reviewQuery" aria-label="搜索市场" placeholder="搜索品种、市场或日期"></div></div><div id="jrResults"></div><p class="jrNote">'+foot+'</p></section>';
 }
 function results(){
  filtered=(subset||rows).filter(r=>[true,r.pnl>0,r.pnl<0,linked(r).length,linked(r).some(a=>a.recovered)][kind]&&(direction==='全部方向'||dir(r).split(' / ').includes(direction))&&[r.title,r.symbol,r.period,r.slug,stamp(r.at),dir(r)].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  filtered.sort((a,b)=>{const col=order<2?'at':'pnl';return a[col]==null?1:b[col]==null?-1:(order%2?-1:1)*(b[col]-a[col])});
  const ok=filtered.filter(r=>fees(r)!=null);
  $('jrResults').innerHTML='<div class="head"><small>匹配 '+filtered.length+' 场　已实现 '+signed(totalOrNull(filtered,'pnl'),3)+'　手续费估算 '+fee(ok.length?total(ok,r=>fees(r)):null)+'（可核 '+ok.length+' 场）</small><button data-clear class="link">清除记录筛选</button></div>'+marketTable(filtered.slice(offset,offset+limit),true)+pager();
 }

 function open(rs,os){
  tip.hidden=true;
  dialog.innerHTML='<div class="head"><h2>交易详情</h2><button data-close aria-label="关闭">✕</button></div>'+os.map(o=>'<div class="timeline"><h3>'+name(o)+' '+badge(o.side.toUpperCase())+' · '+progress(o)+'</h3>'+timeline(o)+trends.compare(o)+'</div>').join('')+
   rs.map(r=>'<p class="jrNote">'+esc(r.title)+'</p>'+trends.detail(r)+'<div class="tradefacts">'+[['买入费（估）',fee(fees(r,'BUY'))],['卖出费（估）',fee(fees(r,'SELL'))],['手续费合计（估）',fee(fees(r))],['已实现',pnl(r.pnl,4)]].map(([l,v])=>'<div class="fact"><small>'+l+'</small><strong>'+v+'</strong></div>').join('')+'</div><p class="jrNote">'+foot+'</p>'+details(r).replace('<details ','<details open ')).join('')+
   (os.length?'<button class="link" data-jump="'+orders.indexOf(os[0])+'">查看保本分析 →</button>':'');
  dialog.showModal();
 }
 function render(){
  tip.hidden=true;
  body.innerHTML=page==='trend'?trends.view(orders,list=>{
   filtered=list;if(offset>=list.length)offset=0;
   return marketTable(list.slice(offset,offset+limit))+pager();
  }):page==='orders'?recovery():page==='markets'?records():overview();
  if(page==='markets'){$('reviewQuery').value=q;results()}
  for(const b of body.querySelectorAll('[data-width]'))b.style.width=Number(b.dataset.width)+'%';
  for(const b of body.querySelectorAll('[data-color]'))b.style.background=colors[b.dataset.color];
  const ring=body.querySelector('[data-arcs]');if(ring)ring.style.background='conic-gradient('+ring.dataset.arcs+')';
 }
 return {reset,stop:trends.stop,show(view,rs,raw,pack){
  page=view;rows=rs;trends.run(rs);
  const map=new Map(rs.map(r=>[r.key,r])),id=selected?.id;
  orders=raw.map(o=>analyze(o,map.get(o.condition),pack)).sort((a,b)=>b.at-a.at);
  index=new Map();
  for(const o of orders)if(o.market)index.set(o.market,[...linked(o.market),o]);
  selected=orders.find(o=>o.id===id);
  if(subset)subset=subset.filter(r=>rows.includes(r));
  render();
 },input(e){
  if(trends.input(e.target)){offset=0;return render()}
  if(e.target.id==='reviewQuery')q=e.target.value;else if(e.target.id==='jrDir')direction=e.target.value;else return;
  offset=0;results();
 },hover(e){
  const p=summary?.points[e.target.dataset.point];
  if(!p){tip.hidden=true;return}
  tip.textContent=stamp(p.at)+' · 变动 '+signed(p.n)+' · 累计 '+signed(p.net);tip.hidden=false;
  tip.style.left=Math.max(5,Math.min(innerWidth-tip.offsetWidth-5,e.clientX+8))+'px';tip.style.top=Math.max(0,e.clientY-50)+'px';
 },click(d,go){
  if(trends.click(d)){offset=0;return render()}
  if('market'in d){const r=rows[+d.market];return open([r],linked(r))}
  if('point'in d){const a=[...summary.points[d.point].rows];return open(a,a.flatMap(linked))}
  if('order'in d){const o=orders[d.order];return open(o.market?[o.market]:[],[o])}
  if('close'in d)return dialog.close();
  if('jump'in d){const o=orders[d.jump];reset();selected=o;offset=Math.floor(+d.jump/limit)*limit;return go('orders')}
  if('all'in d){const list=filtered;reset();subset=list;return go('markets')}
  if('clear'in d)reset();
  else if('metric'in d)metric=+d.metric;
  else if('kind'in d){kind=+d.kind;offset=0}
  else if('move'in d){offset+=limit*Number(d.move);selected=filtered[offset]}
  else if('sort'in d){order=Math.floor(order/2)===+d.sort?order^1:+d.sort*2;offset=0}
  else if('bucket'in d||'stat'in d){bucket='bucket'in d?+d.bucket:+d.stat?1:0;selected=null;offset=0}
  else if('pick'in d)selected=orders[d.pick];
  else return;
  render();
  if('pick'in d)body.querySelector('.timeline').scrollIntoView({block:'nearest'});
 }};
}
