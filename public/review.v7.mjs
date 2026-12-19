import {readWallet,openWalletSettings,watchWallet} from './wallet-settings.v2.mjs';
import { escapeHtml, reviewScope, reviewMetrics } from './review-wallet-math.v1.mjs';
const root=document.querySelector('#reviewPage'), watch=document.querySelector('.marketDesk'), header=document.querySelector('.siteHeader'), toggle=document.querySelector('#reviewToggle');
const $=s=>root.querySelector(s);
let view='summary',days=14,wallet='',pack=null,status='',busy=false,seq=0,abort,watchY=0,metric='mean',timingMode='15m',selected=null,scope='all',query='',limit=25;
const fmt=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const cash=x=>x==null?'—':(x>0?'+':x<0?'−':'')+Math.abs(x).toFixed(2)+' U',pct=x=>x.toFixed(1)+'%',tone=n=>n>0?'rvUp':n<0?'rvDown':'';
const labels=['盘前','0–5′','5–10′','10–15′','到期结算'];
const relativeLabels=['开盘前','前 1/3','中 1/3','后 1/3','到期结算'];
const hasSchedule=r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start;
const timeBin=(r,t)=>!hasSchedule(r)||!Number.isFinite(t)||t>=r.end?-1:t<r.start?0:Math.min(3,1+Math.floor(3*(t-r.start)/(r.end-r.start)));
const entry=r=>timeBin(r,r.entry);
const exit=r=>r.exitKind==='settlement'?4:r.exitKind==='sell'?timeBin(r,r.exit):-1;
const amount=x=>x.reduce((s,r)=>s+r.pnl,0);
const stats=rs=>({n:rs.length,mean:rs.length?amount(rs)/rs.length:0,wins:rs.length?100*rs.filter(r=>r.pnl>0).length/rs.length:0});
const priceLabels=['低于 30¢','30–50¢','50–70¢','70¢ 以上'];
const priceBin=r=>r.price==null?-1:r.price<.3?0:r.price<.5?1:r.price<.7?2:3;
const groups={enter:{fn:entry,label:'首次买入'},exit:{fn:exit,label:'首次卖出 / 到期结算'}};
const offset=(t,s)=>t==null?'未核实':((t<s?'开盘前 ':'开盘后 ')+Math.abs((t-s)/60000).toFixed(2)+' 分钟');
const esc=escapeHtml;
const time=t=>Number.isFinite(t)&&t>0?fmt.format(t):'—';
const sourceNames={TRADE:'成交',REDEEM:'赎回',SPLIT:'拆分',MERGE:'合并',CONVERSION:'转换',MIGRATION:'迁移',DEPOSIT:'充值',WITHDRAWAL:'提现',REWARD:'奖励',YIELD:'收益分发',MAKER_REBATE:'挂单返佣',TAKER_REBATE:'吃单返佣',REFERRAL_REWARD:'推荐奖励',TIP:'打赏',DIRECTIONAL_SPLIT:'方向拆分',DIRECTIONAL_MERGE:'方向合并',THRESHOLD_COMPOSE:'组合区间',THRESHOLD_DECOMPOSE:'拆解区间'};
const stateNames={open:'持仓中',settlement:'待结算 / 赎回',closed:'已平仓 / 结算',unknown:'待核实'};
function detailsMarket(r,i){
 const title=esc(r.title), link=/^[a-z0-9][a-z0-9-]*$/.test(r.slug)?'<a target="_blank" rel="noopener noreferrer" href="https://polymarket.com/event/'+esc(r.slug)+'">'+title+' ↗</a>':title;
 return '<details class="rvMarket" '+(selected?.kind==='market'&&selected.i===i?'open':'')+'><summary><span><strong>'+title+'</strong><small>'+esc([r.category,r.symbol,r.period?.toUpperCase(),time(r.at)].filter(Boolean).join(' · '))+'</small></span><span><strong class="'+tone(r.pnl)+'">'+cash(r.pnl)+'</strong><small>'+stateNames[r.stage]+'</small></span></summary><div class="rvMarketBody">'+link+
  '<p class="rvNote">区间已实现 '+cash(r.pnl)+' · 当前未实现 '+cash(r.marked)+' · 待结算价值 '+cash(r.pendingValue)+(r.calculation==='gross'?' · 成交毛口径，费用未核实':r.calculation==='unknown'?' · 成本或生命周期未核实':'')+'</p>'+
  (r.fills.length?'<div class="rvScroll"><table><thead><tr><th>北京时间</th><th>动作</th><th>选项</th><th>份数</th><th>成交价</th><th>金额</th></tr></thead><tbody>'+r.fills.map(f=>'<tr><td>'+time(f.at)+'</td><td>'+esc(f.side==='BUY'?'买入':f.side==='SELL'?'卖出':sourceNames[f.kind]??f.kind)+'</td><td>'+esc(f.outcome||'—')+'</td><td>'+(f.qty==null?'—':f.qty.toFixed(2))+'</td><td>'+(f.price==null?'—':(f.price*100).toFixed(2)+'¢')+'</td><td>'+(f.value==null?'—':f.value.toFixed(2)+' U')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="rvNote">所选时间内没有已读取的成交明细。</p>')+'</div></details>';
}
function curveChart(rows){
 const timed=new Map();
 for(const r of rows)for(const e of r.pnlEvents??[])if(Number.isFinite(e.at)&&Number.isFinite(e.pnl))timed.set(e.at,(timed.get(e.at)??0)+e.pnl);
 const times=[...timed.keys()].sort((a,b)=>a-b);
 if(!times.length)return '<div class="rvChartEmpty">暂未取得可画曲线的已核算事件。</div>';
 const first=times[0],last=times.at(-1), step=Math.max(1,last-first);
 let total=0,peak=0,drawdown=0;
 const pts=times.map(at=>{total+=timed.get(at);peak=Math.max(peak,total);drawdown=Math.max(drawdown,peak-total);return {at,total}});
 const high=Math.max(0,...pts.map(x=>x.total)),low=Math.min(0,...pts.map(x=>x.total)),unit=Math.max((high-low)/4,.01);
 const scale=Math.pow(10,Math.floor(Math.log10(unit))), roundStep=([1,2,2.5,5,10].find(x=>x*scale>=unit)||10)*scale;
 const hi=Math.max(roundStep,Math.ceil(high/roundStep)*roundStep),lo=Math.min(0,Math.floor(low/roundStep)*roundStep),bottom=214;
 const y=n=>bottom-194*(n-lo)/(hi-lo), x=t=>51+((t-first)/step)*650;
 const line='M51 '+y(0)+' '+pts.map(v=>'L'+x(v.at)+' '+y(v.total)).join(' ');
 const area=line+' L'+x(last)+' '+bottom+' H51 Z';
 const ticks=Array.from({length:Math.round((hi-lo)/roundStep)+1},(_,i)=>lo+i*roundStep);
 const tick=n=>Math.abs(n)<1e-8?'0':Number(n.toFixed(3)).toString();
 const span=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',...(step<86400000?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{})});
 const labelTimes=step>1000?[0,.333,.667,1].map(q=>first+q*step):[first];
 const distinct=labelTimes.filter((t,i,rs)=>!i||span.format(rs[i-1])!==span.format(t));
 const svg='<svg class="rvCurve" viewBox="0 0 730 248" role="img" aria-label="累计已实现盈亏；横轴北京时间，纵轴 U"><defs><linearGradient id="rvArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--ui-primary)" stop-opacity=".19"/><stop offset="100%" stop-color="var(--ui-primary)" stop-opacity=".025"/></linearGradient></defs>'+
 ticks.map(n=>'<path class="'+(Math.abs(n)<1e-8?'rvZero':'rvGridLine')+'" d="M51 '+y(n)+'H705"/><text x="43" y="'+(y(n)+3)+'" text-anchor="end">'+tick(n)+' U</text>').join('')+
 distinct.map((t,i)=>'<text class="'+(i>0&&i<distinct.length-1?'rvXMinor':'')+'" x="'+x(t)+'" y="237" text-anchor="'+(i===0?'start':i===distinct.length-1?'end':'middle')+'">'+span.format(t)+'</text>').join('')+
 '<path d="'+area+'" fill="url(#rvArea)"/><path class="rvCurveLine" d="'+line+'"/><circle class="rvCurveEnd" cx="'+x(last)+'" cy="'+y(total)+'" r="4"><title>末值 '+cash(total)+'</title></circle></svg>';
 return svg+'<div class="rvCurveFacts"><span>已核算曲线峰值 <b>'+cash(peak)+'</b></span><span>最大已实现回撤 <b>'+cash(-drawdown)+'</b></span></div>';
}
function overviewWallet(rows){
 const m=reviewMetrics(rows), confirmed=rows.filter(r=>Number.isFinite(r.officialPnl)&&r.officialPnl!==0).length;
 const kpis=[
  ['已核算已实现盈亏',cash(m.pnl),tone(m.pnl),'不等于账户余额'],
  ['完整胜负场胜率',m.winRate===null?'—':pct(m.winRate),'',confirmed+' 场可计胜负'],
  ['已核算 / 涉及市场',m.count+' / '+rows.length,'','待核算 '+(rows.length-m.count)+' 个市场'],
  ['未实现盈亏',cash(m.marked),tone(m.marked),'待结算价值 '+cash(m.pending)]
 ];
 const scale=Math.max(.01,...m.categories.map(r=>Math.abs(r.pnl||0)));
 const categoryChart=m.categories.map(r=>'<button type="button" class="rvCompare rvPrice" data-category="'+esc(r.category)+'" aria-label="筛选'+esc(r.category)+'"><span>'+esc(r.category)+'<small>'+r.n+' 个市场</small></span><span class="rvTrack"><i class="'+tone(r.pnl)+'" data-viz="--h:'+Math.abs(r.pnl||0)/scale*50+'%;--left:'+(r.pnl<0?50-Math.abs(r.pnl)/scale*50:50)+'%"></i></span><strong class="'+tone(r.pnl)+'">'+cash(r.pnl)+'</strong></button>').join('');
 const coverage=rows.length?Math.round(100*m.count/rows.length):0;
 return '<section class="rvKpis" aria-label="核心指标">'+kpis.map(([l,v,c,foot],i)=>'<article class="'+(i===0?'rvPrimary':'')+'"><small>'+l+'</small><strong class="'+c+'">'+v+'</strong><small>'+foot+'</small></article>').join('')+'</section>'+
 '<div class="rvOverviewGrid"><section class="rvPanel rvEquity"><div class="rvHead"><div><h3>累计已实现盈亏</h3><small>区间内已核算事件 · 非账户余额</small></div><span class="rvPill">北京时间</span></div>'+curveChart(rows)+
 '<p class="rvNote">未核算记录不计入曲线；部分成交毛口径可能未扣费。</p></section>'+
 '<aside class="rvOverviewSide"><section class="rvPanel"><div class="rvHead"><div><h3>市场分类贡献</h3><small>点分类筛选当前视图</small></div></div>'+ (categoryChart||'<p class="rvNote">当前筛选无记录</p>')+'</section>'+
 '<section class="rvPanel rvCoverage"><div class="rvHead"><div><h3>核算覆盖</h3><small>当前筛选内的市场</small></div><strong>'+coverage+'%</strong></div><progress max="'+Math.max(1,rows.length)+'" value="'+m.count+'"></progress><p class="rvNote">已核算 '+m.count+' · 待核算 '+(rows.length-m.count)+'</p></section></aside></div>'+
 '<div class="rvNext"><span>想看每笔成交？</span><button type="button" data-view="markets">查看成交明细 →</button></div>'+movements();
}
function movements(){
 const list=pack?.cashMovements??[];
 return scope==='all'&&!query&&list.length?'<details class="rvPanel rvDetails"><summary>资金流动与返佣 · '+list.length+' 条（不计交易盈亏）</summary><div class="rvScroll"><table><thead><tr><th>北京时间</th><th>类型</th><th>金额</th></tr></thead><tbody>'+list.map(e=>'<tr><td>'+time(e.at)+'</td><td>'+esc(sourceNames[e.kind]??e.kind)+'</td><td>'+cash(e.value)+'</td></tr>').join('')+'</tbody></table></div></details>':'';
}
function marketList(rows){
 return '<section class="rvPanel rvLedger"><div class="rvHead"><div><h3>市场与成交明细</h3><small>按市场展开查看真实成交与资金</small></div><span class="rvPill">'+rows.length+' 个市场</span></div><div class="rvLedgerHead"><span>市场 / 周期 / 时间</span><span>已实现 / 状态</span></div>'+
 (rows.length?rows.slice(0,limit).map(detailsMarket).join(''):'<p class="rvNote">该筛选没有市场。</p>')+
 (rows.length>limit?'<button class="rvMore" type="button" data-more>显示更多市场</button>':'')+
 (scope==='all'&&!query&&pack?.unresolved?.length?'<details class="rvDetails"><summary>待归类记录 · '+pack.unresolved.length+' 条</summary><ul>'+pack.unresolved.map(r=>'<li>'+time(r.at)+' · '+esc(sourceNames[r.kind]??r.kind)+' · '+esc(r.side||'未分配到市场')+'</li>').join('')+'</ul></details>':'')+'</section>';
}

function timing(rows){
 const marketSet=rows.filter(r=>Number.isFinite(r.pnl)&&r.stage==='closed');
 const usable=marketSet.filter(hasSchedule),counts=[usable.filter(r=>r.period==='15m').length,usable.filter(r=>r.period!=='15m').length];
 const chosen=usable.filter(r=>timingMode==='15m'?r.period==='15m':r.period!=='15m'), axis=timingMode==='15m'?labels:relativeLabels;
 const by=(key,i)=>stats(chosen.filter(r=>groups[key].fn(r)===i));
 const all=axis.flatMap((_,i)=>['enter','exit'].map(k=>by(k,i)));
 const maxCount=Math.max(2,...all.map(a=>a.n));const cap=metric==='wins'?100:metric==='n'?maxCount:Math.ceil(Math.max(.25,...all.map(a=>Math.abs(a.mean)))*4)/4;
 const zero=metric==='mean'?50:100,y=v=>zero-v/cap*zero;
 const ticks=metric==='mean'?[cap,cap/2,0,-cap/2,-cap]:metric==='wins'?[100,75,50,25,0]:[cap,Math.floor(cap/2),0];
 const unit=metric==='wins'?pct:metric==='mean'?cash:v=>v+' 场';
 const panel=key=>{
  const bars=axis.map((l,i)=>{
   const v=by(key,i),n=v.n,p=y(v[metric]),text=groups[key].label+' · '+l+' · '+n+' 场'+(n?' · '+unit(v[metric]):'');
   return '<div class="tPair tSolo"><button class="tBar '+key+'" data-group="'+key+'" data-i="'+i+'" aria-pressed="'+(selected?.kind===key&&selected.i===i)+'" '+(n?'':'disabled')+' title="'+text+'" aria-label="'+text+'" data-viz="--top:'+Math.min(zero,p)+'%;--size:'+Math.abs(zero-p)+'%">'+(n?'<i></i>':'')+'<small>'+(n?n+(n<6?'*':''):'—')+'</small></button></div>';
  }).join('');
  return '<section class="rvPanel"><div class="rvHead"><div><h3>'+groups[key].label+'</h3><small>'+ (key==='enter'?'按首笔已成交买入时间':'分批卖出按首次卖出归组')+'</small></div></div>'+
  '<div class="rvScroll" tabindex="0" aria-label="'+groups[key].label+'图"><div class="tGrid tGridSplit"><div class="tGuide">'+ticks.map(v=>'<i data-viz="--tick:'+y(v)+'%" class="'+(v===0?'zero':'')+'"></i>').join('')+'</div><div class="tAxis">'+ticks.map(v=>'<span data-viz="--tick:'+y(v)+'%">'+(v===0?'0':unit(v))+'</span>').join('')+'</div>'+bars+'<div></div>'+axis.map(l=>'<div class="tLabel">'+l+'</div>').join('')+'</div></div></section>';
 };
 const missingIn=chosen.filter(r=>entry(r)<0).length,missingOut=chosen.filter(r=>exit(r)<0).length;
 return '<div class="rvSectionTools"><div><h3>进出场时机</h3><p>时间从本场开盘算起。没有准确时间的场次不会猜测归组。</p></div><div class="rvChips" role="group" aria-label="周期样本">'+[['15m','15M',counts[0]],['other','其他周期',counts[1]]].map(([id,l,n])=>'<button data-timing="'+id+'" aria-pressed="'+(id===timingMode)+'">'+l+' · '+n+'</button>').join('')+'</div><div class="rvChips" role="group" aria-label="纵轴指标">'+Object.entries({mean:'场均盈亏',wins:'盈利率',n:'场数'}).map(([k,t])=>'<button data-metric="'+k+'" aria-pressed="'+(k===metric)+'">'+t+'</button>').join('')+'</div></div>'+
 (chosen.length?'<div class="rvTimingGrid">'+panel('enter')+panel('exit')+'</div><p class="rvNote rvAnalysisNote">柱下数字是场数，* 表示少于 6 场。未分组：入场 '+missingIn+' 场、出场 '+missingOut+' 场。'+(timingMode==='15m'?'':'各周期按时长的三等分比较，不混用 15M 分钟分组。')+'</p>'+heatmap(chosen)+priceChart(chosen)+drill(chosen):
 '<section class="rvPanel rvEmpty"><h3>当前筛选没有可分析的该类场次</h3><p>需要已平仓、已核算且有可核实的开盘与截止时间。</p></section>')+
 (marketSet.length!==usable.length?'<p class="rvNote">另有 '+(marketSet.length-usable.length)+' 个已核算市场缺少场次时钟，仍计入盈亏概览。</p>':'');
}
function priceChart(rows){
 const data=priceLabels.map((label,i)=>({label,...stats(rows.filter(r=>priceBin(r)===i))}));
 const cap=Math.max(.25,...data.map(x=>Math.abs(x.mean)));
 return '<section class="rvPanel"><div class="rvHead"><div><h3>买入成交价分布</h3><small>按实际买入份数加权；比较各档场均盈亏</small></div></div>'+
 data.map((r,i)=>'<button type="button" class="rvCompare rvPrice" data-price="'+i+'" aria-pressed="'+(selected?.kind==='price'&&selected.i===i)+'" '+(r.n?'':'disabled')+'><span>'+r.label+'<small>'+r.n+' 场'+(r.n&&r.n<6?' · 样本少':'')+'</small></span><span class="rvTrack"><i class="'+tone(r.mean)+'" data-viz="--h:'+Math.abs(r.mean)/cap*50+'%;--left:'+(r.mean<0?50-Math.abs(r.mean)/cap*50:50)+'%"></i></span><strong class="'+tone(r.mean)+'">'+(r.n?cash(r.mean):'—')+'</strong></button>').join('')+'</section>';
}
function heatmap(rows){
 const axis=timingMode==='15m'?labels:relativeLabels;
 const cells=axis.slice(0,4).flatMap((_,i)=>axis.map((_,j)=>({i,j,...stats(rows.filter(r=>entry(r)===i&&exit(r)===j))})));
 const max=Math.max(.25,...cells.map(c=>Math.abs(c.mean)));
 return '<section class="rvPanel"><div class="rvHead"><div><h3>进出场热力图</h3><small>每格为该组合的平均整场盈亏，点击看明细</small></div></div><div class="rvScroll"><div class="rvHeat rvHeatV3"><span>入场 ↓ / 出场 →</span>'+axis.map(l=>'<span>'+l+'</span>').join('')+
 cells.map(c=>(c.j===0?'<span>'+axis[c.i]+'</span>':'')+'<button data-heat="'+c.i+':'+c.j+'" class="'+tone(c.mean)+'" data-viz="--strength:'+Math.round(9+40*Math.abs(c.mean)/max)+'%" '+(c.n?'':'disabled')+' aria-pressed="'+(selected?.kind==='heat'&&selected.i===c.i&&selected.j===c.j)+'"><strong>'+(c.n?cash(c.mean):'—')+'</strong><small>'+c.n+' 场'+(c.n&&c.n<6?' · 样本少':'')+'</small></button>').join('')+'</div></div></section>';
}
function drill(rows){
 const shownLabels=timingMode==='15m'?labels:relativeLabels;
 let subset=rows,label='场次明细';
 if(selected?.kind==='round'){subset=rows.slice(selected.i,selected.i+1);}
 else if(selected?.kind==='price'){subset=rows.filter(r=>priceBin(r)===selected.i);label+=' · '+priceLabels[selected.i];}
 else if(selected?.kind==='heat'){subset=rows.filter(r=>entry(r)===selected.i&&exit(r)===selected.j);label+=' · '+shownLabels[selected.i]+' → '+shownLabels[selected.j];}
 else if(selected?.kind==='enter'||selected?.kind==='exit'){const g=groups[selected.kind];subset=rows.filter(r=>g.fn(r)===selected.i);label+=' · '+g.label+' '+shownLabels[selected.i];}
 return '<details class="rvPanel rvDetails" '+(selected?'open':'')+'><summary>'+label+' · '+subset.length+' 场</summary>'+subset.map(detailsMarket).join('')+'</details>';
}
function rules(rows){
 const classify=r=>!r.stage||r.stage==='unknown'?'unknown':r.stage==='open'?(r.fills.some(f=>f.side==='SELL'&&f.kind==='TRADE')?'partial':'open'):r.stage==='settlement'?'pending':r.exitKind==='sell'?'sell':r.exitKind==='settlement'?'settlement':r.exitKind==='post'?'post':'unknown';
 const items=[['sell','已记录到期前卖出'],['settlement','已记录到期结算'],['post','到期后卖出'],['partial','区间有卖出 · 仍持仓'],['open','仍持仓 · 区间未见卖出'],['pending','待结算 / 赎回'],['unknown','退出归因待核实']].map(([id,label])=>{const group=rows.filter(r=>classify(r)===id),known=group.filter(r=>Number.isFinite(r.pnl));return {id,label,n:group.length,known:known.length, pnl:known.length?amount(known):null}});
 const max=Math.max(1,...items.map(x=>x.n));
 return '<div class="rvSectionTools"><div><h3>退出结果</h3><p>按真实成交与结算分类，不推断主动止损或止盈。</p></div><span class="rvPill">全部市场类型</span></div>'+
 '<div class="rvExitGrid"><section class="rvPanel"><div class="rvHead"><div><h3>退出与持仓分布</h3><small>柱长表示市场数；右侧为已核算盈利或亏损</small></div></div>'+
 items.map(a=>'<div class="exitResult"><div><strong>'+a.label+'</strong><small>'+a.n+' 个市场 · 已核算 '+a.known+'</small></div><div class="exitTrack"><i data-viz="--h:'+a.n/max*100+'%"></i></div><strong class="'+tone(a.pnl)+'">'+cash(a.pnl)+'</strong></div>').join('')+
 '</section><aside class="rvPanel rvExplanation"><div class="rvHead"><h3>如何读这张图</h3></div><p>提前卖出和到期结算是不同样本，不能当作同一笔交易的策略回测。</p><p>止盈百分比暂不回测。需要历史买盘与深度，不能假设触碰某个成交价就能卖出。</p></aside></div>';
}
const reasons={rate:'数据源限流',source:'部分接口不可用',schema:'数据格式待核实',scope:'有记录无法核实所属地址',identity:'有跨页记录无法去重',cursor:'分页未完整读取',limit:'记录超过单次读取范围'};
function render(){
 root.querySelectorAll('.rvTools [data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
 root.querySelectorAll('[data-days]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.days===days)));
 const state=busy?'正在同步钱包交易…':status||(!pack?'':!pack.available?'历史暂不可用，不能确认有没有交易。':
  !pack.complete?'历史未读全：'+(pack.reasons.map(k=>reasons[k]).join('、')||'部分来源待核对')+'。已读记录可查，数值不是全量。':
  !pack.fresh?'源数据有延迟，以下记录可能不是最新。':'全部市场 · 截至 '+time(pack.to)+'（北京时间）');
 $('#reviewStatus').textContent=state;$('#reviewStatus').hidden=!state;$('#reviewStatus').dataset.state=busy?'loading':status||pack&&!pack.complete?'notice':'ready';
 $('#reviewWallet').textContent=wallet?'Polymarket · …'+wallet.slice(-6):'尚未连接钱包';
 $('#reviewRefresh').hidden=!wallet;$('#reviewRefresh').disabled=busy;
 $('#reviewAddress').textContent=wallet?'更改钱包':'连接钱包';
 const main=$('#reviewBody');
 if(busy||!pack||!pack.available||(!pack.markets.length&&!pack.unresolved.length&&!pack.cashMovements?.length)){
  main.innerHTML='<section class="rvPanel rvEmpty"><div class="rvEmptyIcon">'+(busy?'◌':wallet?'≡':'◇')+'</div><h3>'+(busy?'正在读取钱包历史':!wallet?'连接钱包后查看交易记录':!pack||!pack.available?'暂未取得历史':pack.complete&&pack.fresh?'这段时间没有可分析的交易市场':'历史覆盖不完整，不能确认没有交易')+'</h3><p>'+(!wallet?'只读取公开交易，无需签名或导入 CSV。':busy?'正在同步所有市场。':status||'可切换日期范围，或稍后刷新。')+'</p>'+(!wallet?'<button data-empty-wallet type="button">连接钱包</button>':!busy&&(!pack||!pack.available)?'<button data-empty-refresh type="button">重新读取</button>':'')+'</section>';$('#reviewFilter').hidden=true;return;
 }
 const list=$('#reviewFilter'), scopes=[['all','全部市场'],...[...new Set(pack.markets.map(r=>r.category))].sort().map(x=>[x,x]),...[...new Set(pack.markets.map(r=>r.symbol).filter(Boolean))].sort().map(x=>[x,x]),...['5m','15m','1h','4h','1d'].filter(p=>pack.markets.some(r=>r.period===p)).map(p=>[p,p.toUpperCase()])];
 if(!scopes.some(([s])=>s===scope))scope='all';
 const selector=$('#reviewScope');
 if(selector.dataset.identity!==JSON.stringify(scopes)){
  selector.dataset.identity=JSON.stringify(scopes);
  selector.replaceChildren(...scopes.map(([k,t])=>new Option(t,k)));
 }
 selector.value=scope;list.hidden=false;
 const rows=reviewScope(pack.markets,scope,query);
 if(view==='timing'&&timingMode==='15m'&&!rows.some(r=>r.period==='15m'&&hasSchedule(r))&&rows.some(r=>r.period!=='15m'&&hasSchedule(r)))timingMode='other';
 main.innerHTML=view==='timing'?timing(rows):view==='rules'?rules(rows):view==='markets'?marketList(rows)+movements():overviewWallet(rows);
 for(const n of main.querySelectorAll('[data-viz]'))for(const term of n.dataset.viz.split(';')){
   const parts=/^(--(?:count|h|y|top|size|left|tick|strength)):(-?\d+(?:\.\d+)?%?)$/.exec(term);
   if(parts)n.style.setProperty(parts[1],parts[2]);
 }
}
function valid(p){return p?.source==='polymarket-wallet-v1'&&Array.isArray(p.markets)&&Array.isArray(p.reasons)&&Array.isArray(p.unresolved)&&Number.isFinite(p.to);}
async function load(){
 const token=++seq;abort?.abort();abort=new AbortController();
 wallet=readWallet();pack=null;status='';busy=!!wallet;selected=null;limit=25;render();
 if(!wallet)return;
 try{
  const r=await fetch('/api/wallet-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet,days}),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(20000)])});
  const j=await r.json();if(token!==seq)return;
  if(!r.ok||!valid(j)){status=r.status===429?'历史读取限流，请稍后重试。':'历史暂不可用，请重试。';return;}
  pack=j;
 }catch{if(token===seq)status='历史暂不可用，请重试。';}
 finally{if(token===seq){busy=false;render();}}
}
const boardNav=document.getElementById("boardNav");
const strip=document.getElementById("oddsStatusStrip");
function showReview(show){
 if(show===!root.hidden)return;
 if(show){watchY=scrollY;const d=document.getElementById('positionDrawer');if(d&&!d.hidden)document.getElementById('positionClose')?.click();}
 root.hidden=!show;watch.hidden=show;strip.hidden=show;boardNav.setAttribute("aria-pressed",String(!show));header.classList.toggle('isReview',show);
 toggle.querySelector('.reviewIcon').toggleAttribute('hidden',show);toggle.querySelector('.boardIcon').toggleAttribute('hidden',!show);
 const label='交易复盘';toggle.title=label;toggle.setAttribute('aria-label',label);
 toggle.setAttribute('aria-controls','reviewPage');toggle.setAttribute('aria-pressed',String(show));(show?toggle:boardNav).focus({preventScroll:true});
 window.scrollTo(0,show?0:watchY);
 if(show)void load();else{++seq;abort?.abort();}
}
toggle.addEventListener('click',()=>showReview(true));boardNav.addEventListener('click',()=>showReview(false));
$('#reviewScope').addEventListener('change',e=>{scope=e.target.value;selected=null;limit=25;render();});
$('#reviewQuery').addEventListener('input',e=>{query=e.target.value;selected=null;limit=25;render();});
root.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='reviewRefresh'||b.hasAttribute('data-empty-refresh')){void load();return;}
 if(b.id==='reviewAddress'||b.hasAttribute('data-empty-wallet')){openWalletSettings();return;}
 if(b.dataset.timing){timingMode=b.dataset.timing;selected=null;render();root.querySelector('[data-timing="'+timingMode+'"]')?.focus({preventScroll:true});return;}
 if(b.dataset.days){const d=+b.dataset.days;if(d!==days){days=d;void load();}return;}
 if(b.dataset.view){view=b.dataset.view;selected=null;render();return;}
 if(b.dataset.category){scope=b.dataset.category;limit=25;selected=null;render();$('#reviewScope').focus({preventScroll:true});return;}
 if(b.dataset.more!==undefined){limit+=25;render();return;}
 if(b.dataset.metric){metric=b.dataset.metric;render();root.querySelector('[data-metric="'+metric+'"]')?.focus({preventScroll:true});return;}
 if(b.dataset.group)selected={kind:b.dataset.group,i:+b.dataset.i};
 else if(b.dataset.heat){const [i,j]=b.dataset.heat.split(':').map(Number);selected={kind:'heat',i,j};}
 else if(b.dataset.price!==undefined)selected={kind:'price',i:+b.dataset.price};
 else return;
 render();$('.rvDetails')?.scrollIntoView({block:'nearest'});
});
watchWallet(()=>{if(!root.hidden)void load();});
