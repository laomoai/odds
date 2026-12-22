import {readWallet,openWalletSettings,watchWallet} from './wallet-settings.v2.mjs';
import { escapeHtml, reviewScope } from './review-wallet-math.v1.mjs';
const root=document.querySelector('#reviewPage'), watch=document.querySelector('.marketDesk'), header=document.querySelector('.siteHeader'), toggle=document.querySelector('#reviewToggle');
const $=s=>root.querySelector(s);
let view='summary',days=14,wallet='',pack=null,status='',busy=false,seq=0,abort,watchY=0,metric='mean',timingMode='15m',selected=null,scope='all';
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

const esc=escapeHtml;
const time=t=>Number.isFinite(t)&&t>0?fmt.format(t):'—';
const sourceNames={TRADE:'成交',REDEEM:'赎回',SPLIT:'拆分',MERGE:'合并',CONVERSION:'转换',MIGRATION:'迁移',DEPOSIT:'充值',WITHDRAWAL:'提现',REWARD:'奖励',YIELD:'收益分发',MAKER_REBATE:'挂单返佣',TAKER_REBATE:'吃单返佣',REFERRAL_REWARD:'推荐奖励',TIP:'打赏',DIRECTIONAL_SPLIT:'方向拆分',DIRECTIONAL_MERGE:'方向合并',THRESHOLD_COMPOSE:'组合区间',THRESHOLD_DECOMPOSE:'拆解区间'};
const stateNames={open:'持仓中',settlement:'待结算 / 赎回',closed:'已平仓 / 结算',unknown:'待核实'};
function detailsMarket(r,i){
 const title=esc(r.title), link=/^[a-z0-9][a-z0-9-]*$/.test(r.slug)?'<a target="_blank" rel="noopener noreferrer" href="https://polymarket.com/event/'+esc(r.slug)+'">'+title+' ↗</a>':title;
 return '<details class="rvMarket" '+(selected?.kind==='market'&&selected.i===i?'open':'')+'><summary><span><strong>'+title+'</strong><small>'+esc([r.category,r.symbol,r.period?.toUpperCase(),time(r.at)].filter(Boolean).join(' · '))+'</small></span><span><strong class="'+tone(r.pnl)+'">'+cash(r.pnl)+'</strong><small>'+stateNames[r.stage]+'</small></span></summary><div class="rvMarketBody">'+link+
  '<p class="rvNote">区间已实现 '+cash(r.pnl)+' · 当前未实现 '+cash(r.marked)+' · 待结算价值 '+cash(r.pendingValue)+(r.calculation==='gross'?' · 成交毛口径，费用未核实':r.calculation==='unknown'?' · 成本或生命周期未核实':'')+'</p>'+
  (r.fills.length?'<div class="rvScroll"><table><thead><tr><th>北京时间</th><th>动作</th><th>选项</th><th>份数</th><th>成交价</th><th>金额</th><th>手续费（估）</th></tr></thead><tbody>'+r.fills.map(f=>'<tr><td>'+time(f.at)+'</td><td>'+esc(f.side==='BUY'?'买入':f.side==='SELL'?'卖出':sourceNames[f.kind]??f.kind)+'</td><td>'+esc(f.outcome||'—')+'</td><td>'+(f.qty==null?'—':f.qty.toFixed(2))+'</td><td>'+(f.price==null?'—':(f.price*100).toFixed(2)+'¢')+'</td><td>'+(f.value==null?'—':f.value.toFixed(6)+' U')+'</td><td>'+(r.key.startsWith('combo:')||feeEstimate(f)==null?'—':feeEstimate(f).toFixed(6)+' U')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="rvNote">所选时间内没有已读取的成交明细。</p>')+'</div></details>';
}
function movements(){
 const list=pack?.cashMovements??[];
 return scope==='all'&&list.length?'<details class="rvPanel rvDetails"><summary>资金流动与返佣 · '+list.length+' 条（不计交易盈亏）</summary><div class="rvScroll"><table><thead><tr><th>北京时间</th><th>类型</th><th>金额</th></tr></thead><tbody>'+list.map(e=>'<tr><td>'+time(e.at)+'</td><td>'+esc(sourceNames[e.kind]??e.kind)+'</td><td>'+cash(e.value)+'</td></tr>').join('')+'</tbody></table></div></details>':'';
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

import {feeEstimate} from './review-model.v1.mjs';
import {pages} from './review-pages.v1.mjs?trend=2';
import {history as journal} from './review-journal.v1.mjs';
const ui=pages(root,detailsMarket);
let orders=[],journalError=false,revision=0;
function render(){
 const main=$('#reviewBody'),extra=$('#reviewExtra'),state=$('#reviewStatus'),selector=$('#reviewScope');
 extra.replaceChildren();
 for(const b of root.querySelectorAll('nav button')){const active=b.dataset.view===view;b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active))}
 $('#reviewWallet').textContent=wallet?'…'+wallet.slice(-6):'';
 $('#reviewAddress').textContent=wallet?'更改钱包':'连接钱包';
 $('#reviewRefresh').hidden=!wallet;$('#reviewRefresh').disabled=busy;
 state.textContent='';selector.disabled=busy||!wallet;
 if(busy||!wallet){
  selector.replaceChildren(new Option('全部市场','all'));
  main.innerHTML='<div class="panel empty">'+(busy?'正在同步钱包历史…':'<h2>连接钱包后查看交易复盘</h2><p>读取公开交易历史，无需下单或签名。</p><button data-empty-wallet>连接钱包</button>')+'</div>';return;
 }
 const available=!!pack?.available;
 const data=available?pack:{markets:[],complete:false,fresh:false,to:Date.now(),from:days?Date.now()-days*86400000:0};
 const current=orders.filter(o=>o.at>=data.from&&o.at<=Date.now()+1000);
 const combined=data.markets.concat(current);
 const opts=[['all','全部市场']];
 for(const prop of ['category','symbol','period'])for(const v of new Set(combined.map(r=>r[prop]).filter(Boolean)))opts.push([v,v.toUpperCase()]);
 const pairs=new Set(combined.filter(r=>r.symbol&&r.period).map(r=>r.symbol+' '+r.period));
 for(const v of pairs)opts.push([v,v.toUpperCase()]);
 if(!opts.some(([k])=>k===scope))scope='all';
 selector.replaceChildren(...opts.map(([v,l])=>new Option(l,v)));selector.value=scope;
 const rows=pairs.has(scope)?data.markets.filter(r=>r.symbol+' '+r.period===scope):reviewScope(data.markets,scope,'');
 const ids=new Set(rows.map(r=>r.key));
 const scoped=current.filter(r=>scope==='all'||ids.has(r.condition)||[r.symbol,r.period,r.symbol+' '+r.period,'加密'].includes(scope));
 const warnings=[];
 if(!available)warnings.push(status||'钱包历史暂不可用');
 else{
  if(!data.complete)warnings.push('历史未读全，以下仅为已读记录 · '+data.reasons.map(k=>reasons[k]||'部分数据缺失').join('、'));
  if(!data.fresh)warnings.push('数据源有延迟');
 }
 if(journalError)warnings.push('本机挂单记录不可用，请核对官网');
 state.textContent=(warnings.length?warnings.join(' · ')+'　':'')+(available?'截至 '+time(data.to)+'（北京时间）':'');
 state.dataset.state=warnings.length?'notice':'ready';
 if(!available&&view!=='orders'){main.innerHTML='<div class="panel empty">无法核实交易记录<br><button data-empty-refresh>重新读取</button></div>';return}
 ui.show(view,rows,scoped,data);
 if(!available)return;
 const timingOpen=selected||keepOpen;
 extra.innerHTML=(view==='summary'?'<details class="rvPanel" id="reviewTiming" '+(timingOpen?'open':'')+'><summary>进出场时机与买入价格分析</summary></details><details class="rvPanel"><summary>退出结果</summary>'+rules(rows)+'</details>':'')+
  (view==='markets'?movements()+(pack.unresolved.length?'<details class="rvPanel"><summary>待归类记录 · '+pack.unresolved.length+'</summary>'+pack.unresolved.map(r=>'<p>'+time(r.at)+' · '+esc(r.kind)+' · '+cash(r.value)+'</p>').join('')+'</details>':''):'');
 const section=$('#reviewTiming');
 if(section){
  const fill=()=>{
   if(!section.open||section.children.length>1)return;
   if(timingMode==='15m'&&!rows.some(r=>r.period==='15m'&&hasSchedule(r)))timingMode='other';
   section.insertAdjacentHTML('beforeend',timing(rows));
   for(const n of section.querySelectorAll('[data-viz]'))for(const term of n.dataset.viz.split(';')){
    const parts=/^(--(?:count|h|y|top|size|left|tick|strength)):(-?\d+(?:\.\d+)?%?)$/.exec(term);
    if(parts)n.style.setProperty(parts[1],parts[2]);
   }
  };
  section.ontoggle=()=>{keepOpen=section.open;fill()};fill();
 }
 for(const n of extra.querySelectorAll('[data-viz^="--h:"]'))n.style.setProperty('--h',n.dataset.viz.slice(4));
}
let keepOpen=false;
async function sync(){
 const id=++revision,account=wallet;
 if(!account)return;
 try{
  const list=await journal(account);
  if(id!==revision||wallet!==account||root.hidden)return;
  orders=list;
 }catch{if(id!==revision||wallet!==account||root.hidden)return;journalError=true}
 if(!busy)render();
}
document.addEventListener('odds-journal-change',()=>{if(!root.hidden)void sync()});
document.addEventListener('odds-journal-error',()=>{journalError=true;if(!root.hidden)render()});
function valid(p){return p?.source==='polymarket-wallet-v1'&&Array.isArray(p.markets)&&Array.isArray(p.reasons)&&Array.isArray(p.unresolved)&&Number.isFinite(p.to);}
async function load(){
 const token=++seq;abort?.abort();abort=new AbortController();
 ui.stop();ui.reset();orders=[];wallet=readWallet();pack=null;status='';busy=!!wallet;selected=null;render();void sync();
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
 if(show)void load();else{++seq;abort?.abort();ui.stop();ui.reset();}
}
toggle.addEventListener('click',()=>showReview(true));boardNav.addEventListener('click',()=>showReview(false));

$('#reviewScope').onchange=e=>{scope=e.target.value;selected=null;ui.reset();render()};
$('#reviewDays').onchange=e=>{days=Number(e.target.value);void load()};
root.addEventListener('input',ui.input);
root.addEventListener('mousemove',ui.hover);
root.addEventListener('mouseleave',()=>$('#jrTip').hidden=true);
function navigate(next){view=next;selected=null;render();window.scrollTo(0,0)}
root.addEventListener('click',e=>{
 const b=e.target.closest('button,[data-market],[data-point],[data-pick]');if(!b)return;
 if(b.id==='reviewRefresh'||b.hasAttribute('data-empty-refresh')){void load();return}
 if(b.id==='reviewAddress'||b.hasAttribute('data-empty-wallet')){openWalletSettings();return}
 if(b.dataset.view){ui.reset();navigate(b.dataset.view);return}
 if(!b.closest('#reviewExtra'))return ui.click(b.dataset,navigate);
 if(b.dataset.timing){timingMode=b.dataset.timing;selected=null;render();return}
 if(b.dataset.metric){metric=b.dataset.metric;render();root.querySelector('[data-metric="'+metric+'"]')?.focus({preventScroll:true});return;}
 if(b.dataset.group)selected={kind:b.dataset.group,i:+b.dataset.i};
 else if(b.dataset.heat){const [i,j]=b.dataset.heat.split(':').map(Number);selected={kind:'heat',i,j};}
 else if(b.dataset.price!==undefined)selected={kind:'price',i:+b.dataset.price};
 else return;
 render();$('.rvDetails')?.scrollIntoView({block:'nearest'});
});
watchWallet(()=>{if(!root.hidden)void load();});
