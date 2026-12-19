import { escapeHtml, reviewScope, reviewMetrics } from './review-wallet-math.v1.mjs';
const root=document.querySelector('#reviewPage'), watch=document.querySelector('.marketDesk'), header=document.querySelector('.siteHeader'), toggle=document.querySelector('#reviewToggle');
const $=s=>root.querySelector(s);
let view='summary',days=14,wallet='',pack=null,status='',busy=false,seq=0,abort,watchY=0,metric='mean',selected=null,scope='all',query='',walletEditing=false,limit=25;
const dbKey='odds-recovery-wallet-v1',fmt=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const cash=x=>x==null?'—':(x>0?'+':x<0?'−':'')+Math.abs(x).toFixed(2)+' U',pct=x=>x.toFixed(1)+'%',tone=n=>n>0?'rvUp':n<0?'rvDown':'';
const labels=['开盘前','0–3 分钟','3–7 分钟','7–12 分钟','12–15 分钟','到期结算'];
const bin=m=>m<0?0:m<3?1:m<7?2:m<12?3:4;
const entry=r=>r.entry==null?-1:bin((r.entry-r.start)/60000);
const exit=r=>r.exitKind==='settlement'?5:r.exitKind==='sell'&&r.exit!=null?bin((r.exit-r.start)/60000):-1;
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
function overviewWallet(rows){
 const m=reviewMetrics(rows), curve=m.curve;
 const hi=Math.max(.01,...curve), lo=Math.min(0,...curve), y=n=>140-120*(n-lo)/(hi-lo), step=720/Math.max(1,curve.length-1);
 const path=curve.map((n,i)=>(i?'L':'M')+(36+step*i)+' '+y(n)).join(' ');
 const kpis=[['涉及市场',rows.length],['已核算盈亏小计',cash(m.pnl)],['完整胜负场胜率',m.winRate===null?'—':pct(m.winRate)],['当前未实现小计',cash(m.marked)]];
 const scale=Math.max(.01,...m.categories.map(r=>Math.abs(r.pnl||0)));
 const categoryChart=m.categories.map(r=>'<button type="button" class="rvCompare rvPrice" data-category="'+esc(r.category)+'" aria-label="筛选'+esc(r.category)+'"><span>'+esc(r.category)+'<small>'+r.n+' 个市场</small></span><span class="rvTrack"><i class="'+tone(r.pnl)+'" data-viz="--h:'+Math.abs(r.pnl||0)/scale*50+'%;--left:'+(r.pnl<0?50-Math.abs(r.pnl)/scale*50:50)+'%"></i></span><strong class="'+tone(r.pnl)+'">'+cash(r.pnl)+'</strong></button>').join('');
 return '<section class="rvKpis">'+kpis.map(([l,v])=>'<div><small>'+l+'</small><strong>'+v+'</strong></div>').join('')+'</section>'+
 (curve.length>1?'<section class="rvPanel"><div class="rvHead"><h3>累计已实现盈亏</h3><small>已核算部分 · 非账户余额</small></div><svg class="rvCurve" viewBox="0 0 780 166" role="img" aria-label="累计已实现盈亏曲线"><path d="M36 '+y(0)+'H757" stroke="var(--line)" stroke-dasharray="5 4"/><text x="0" y="'+(y(0)+4)+'" fill="currentColor" font-size="11">0 U</text><path d="'+path+'" stroke="var(--accent)" stroke-width="2.5" fill="none"/></svg><p class="rvNote">已核算 '+m.count+' 个市场，待核算 '+(rows.length-m.count)+' 个；待结算价值 '+cash(m.pending)+'。成交毛口径可能未扣费，不与账户余额相加。</p></section>':'')+
 (categoryChart?'<section class="rvPanel"><div class="rvHead"><h3>市场分类贡献</h3><small>点击筛选市场</small></div>'+categoryChart+'</section>':'')+marketList(rows);
}
function movements(){
 const list=pack?.cashMovements??[];
 return scope==='all'&&!query&&list.length?'<details class="rvPanel rvDetails"><summary>资金流动与返佣 · '+list.length+' 条（不计交易盈亏）</summary><div class="rvScroll"><table><thead><tr><th>北京时间</th><th>类型</th><th>金额</th></tr></thead><tbody>'+list.map(e=>'<tr><td>'+time(e.at)+'</td><td>'+esc(sourceNames[e.kind]??e.kind)+'</td><td>'+cash(e.value)+'</td></tr>').join('')+'</tbody></table></div></details>':'';
}
function marketList(rows){
 return '<section class="rvPanel"><div class="rvHead"><h3>市场与成交明细</h3><small>'+rows.length+' 个市场</small></div>'+
 (rows.length?rows.slice(0,limit).map(detailsMarket).join(''):'<p class="rvNote">该筛选没有市场。</p>')+
 (rows.length>limit?'<button class="rvMore" type="button" data-more>显示更多市场</button>':'')+
 (scope==='all'&&!query&&pack?.unresolved?.length?'<details class="rvDetails"><summary>待归类记录 · '+pack.unresolved.length+' 条</summary><ul>'+pack.unresolved.map(r=>'<li>'+time(r.at)+' · '+esc(sourceNames[r.kind]??r.kind)+' · '+esc(r.side||'未分配到市场')+'</li>').join('')+'</ul></details>':'')+'</section>';
}

function timing(rows){
 const m0=metric, by=(key,i)=>stats(rows.filter(r=>groups[key].fn(r)===i));
 const all=labels.flatMap((_,i)=>['enter','exit'].map(k=>by(k,i)));
 const cap=m0==='wins'?100:m0==='n'?Math.max(2,...all.map(a=>a.n)):Math.ceil(Math.max(.25,...all.map(a=>Math.abs(a.mean)))*4)/4;
 const zero=m0==='mean'?50:100,y=v=>zero-v/cap*zero;
 const ticks=m0==='mean'?[cap,cap/2,0,-cap/2,-cap]:m0==='wins'?[100,75,50,25,0]:[cap,Math.floor(cap/2),0];
 const unit=m0==='wins'?pct:m0==='mean'?cash:v=>v+' 场';
 const bars=(key,i)=>{
  if(key==='enter'&&i===5)return '<span></span>';
  const v=by(key,i),n=v.n,p=y(v[m0]), text=groups[key].label+' · '+labels[i]+' · '+n+' 场'+(n?' · '+unit(v[m0]):'');
  return '<button class="tBar '+key+'" data-group="'+key+'" data-i="'+i+'" aria-pressed="'+(selected?.kind===key&&selected.i===i)+'" '+(n?'':'disabled')+' title="'+text+'" aria-label="'+text+'" data-viz="--top:'+Math.min(zero,p)+'%;--size:'+Math.abs(zero-p)+'%">'+(n?'<i></i>':'')+'<small>'+(n?n+(n<6?'*':''):'—')+'</small></button>';
 };
 const missingIn=rows.filter(r=>entry(r)<0).length,missingOut=rows.filter(r=>exit(r)<0).length;
 return '<section class="rvPanel"><div class="rvHead"><div><h3>进出场时机</h3><small>相对本轮开盘 · 分批卖出按首次卖出归组，盈亏为区间内已核算结果</small></div><div class="rvChips" role="group" aria-label="纵轴指标">'+Object.entries({mean:'场均盈亏',wins:'胜率',n:'场数'}).map(([k,t])=>'<button data-metric="'+k+'" aria-pressed="'+(k===metric)+'">'+t+'</button>').join('')+'</div></div>'+
 '<div class="rvLegend"><b class="enter"><i></i>首次买入</b><b class="exit"><i></i>首次卖出 / 到期结算</b></div>'+
 '<div class="rvScroll" tabindex="0" aria-label="进出场时间柱状图"><div class="tGrid"><div class="tGuide">'+ticks.map(v=>'<i data-viz="--tick:'+y(v)+'%" class="'+(v===0?'zero':'')+'"></i>').join('')+'</div><div class="tAxis">'+ticks.map(v=>'<span data-viz="--tick:'+y(v)+'%">'+(v===0?'0':unit(v))+'</span>').join('')+'</div>'+
 labels.map((l,i)=>'<div class="tPair">'+bars('enter',i)+bars('exit',i)+'</div>').join('')+'<div></div>'+labels.map(l=>'<div class="tLabel">'+l+'</div>').join('')+'</div></div>'+
 '<p class="rvNote">柱下数字为场数，* 表示少于 6 场。'+((missingIn||missingOut)?' 未纳入时间分组：入场 '+missingIn+' 场、出场 '+missingOut+' 场（时间未核实或到期后卖出）。':'')+'</p></section>'+heatmap(rows)+priceChart(rows)+drill(rows);
}
function priceChart(rows){
 const data=priceLabels.map((label,i)=>({label,...stats(rows.filter(r=>priceBin(r)===i))}));
 const cap=Math.max(.25,...data.map(x=>Math.abs(x.mean)));
 return '<section class="rvPanel"><div class="rvHead"><div><h3>买入成交价分布</h3><small>按实际买入份数加权；比较各档场均盈亏</small></div></div>'+
 data.map((r,i)=>'<button type="button" class="rvCompare rvPrice" data-price="'+i+'" aria-pressed="'+(selected?.kind==='price'&&selected.i===i)+'" '+(r.n?'':'disabled')+'><span>'+r.label+'<small>'+r.n+' 场'+(r.n&&r.n<6?' · 样本少':'')+'</small></span><span class="rvTrack"><i class="'+tone(r.mean)+'" data-viz="--h:'+Math.abs(r.mean)/cap*50+'%;--left:'+(r.mean<0?50-Math.abs(r.mean)/cap*50:50)+'%"></i></span><strong class="'+tone(r.mean)+'">'+(r.n?cash(r.mean):'—')+'</strong></button>').join('')+'</section>';
}
function heatmap(rows){
 const cells=labels.slice(0,5).flatMap((_,i)=>labels.map((_,j)=>({i,j,...stats(rows.filter(r=>entry(r)===i&&exit(r)===j))})));
 const max=Math.max(.25,...cells.map(c=>Math.abs(c.mean)));
 return '<section class="rvPanel"><div class="rvHead"><div><h3>进出场热力图</h3><small>每格为该组合的平均整场盈亏，点击看明细</small></div></div><div class="rvScroll"><div class="rvHeat"><span>入场 ↓ / 出场 →</span>'+labels.map(l=>'<span>'+l+'</span>').join('')+
 cells.map(c=>(c.j===0?'<span>'+labels[c.i]+'</span>':'')+'<button data-heat="'+c.i+':'+c.j+'" class="'+tone(c.mean)+'" data-viz="--strength:'+Math.round(9+40*Math.abs(c.mean)/max)+'%" '+(c.n?'':'disabled')+' aria-pressed="'+(selected?.kind==='heat'&&selected.i===c.i&&selected.j===c.j)+'"><strong>'+(c.n?cash(c.mean):'—')+'</strong><small>'+c.n+' 场'+(c.n&&c.n<6?' · 样本少':'')+'</small></button>').join('')+'</div></div></section>';
}
function drill(rows){
 let subset=rows,label='场次明细';
 if(selected?.kind==='round'){subset=rows.slice(selected.i,selected.i+1);}
 else if(selected?.kind==='price'){subset=rows.filter(r=>priceBin(r)===selected.i);label+=' · '+priceLabels[selected.i];}
 else if(selected?.kind==='heat'){subset=rows.filter(r=>entry(r)===selected.i&&exit(r)===selected.j);label+=' · '+labels[selected.i]+' → '+labels[selected.j];}
 else if(selected?.kind==='enter'||selected?.kind==='exit'){const g=groups[selected.kind];subset=rows.filter(r=>g.fn(r)===selected.i);label+=' · '+g.label+' '+labels[selected.i];}
 return '<details class="rvPanel rvDetails" '+(selected?'open':'')+'><summary>'+label+' · '+subset.length+' 场</summary>'+subset.map(detailsMarket).join('')+'</details>';
}
function rules(rows){
 const subsets=[['实际提前卖出',rows.filter(r=>r.exitKind==='sell')],['实际持有到期',rows.filter(r=>r.exitKind==='settlement')]];
 const max=Math.max(.25,...subsets.map(([,r])=>Math.abs(stats(r).mean)));
 return '<section class="rvPanel"><div class="rvHead"><div><h3>实际退出结果</h3><small>两组是不同场次，只作复盘，不是策略回测</small></div></div>'+
 subsets.map(([label,rs])=>{const a=stats(rs);return '<div class="rvCompare"><span>'+label+'<small>'+a.n+' 场</small></span><div><i class="'+tone(a.mean)+'" data-viz="--h:'+Math.abs(a.mean)/max*50+'%;--left:'+(a.mean<0?50-Math.abs(a.mean)/max*50:50)+'%"></i></div><strong class="'+tone(a.mean)+'">'+(a.n?cash(a.mean):'—')+'</strong></div>'}).join('')+
 '</section><section class="rvPanel"><div class="rvHead"><div><h3>止盈百分比回测</h3><small>暂不出结果</small></div></div><p class="rvNote">缺少当时可成交的买价和深度。不能拿标的的 K 线、现时报价或历史成交价，假设 +10% / +20% / +30% 当时都能卖到。</p></section>';
}
const reasons={rate:'数据源限流',source:'部分接口不可用',schema:'数据格式待核实',scope:'有记录无法核实所属地址',identity:'有跨页记录无法去重',cursor:'分页未完整读取',limit:'记录超过单次读取范围'};
function render(){
 root.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
 root.querySelectorAll('[data-days]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.days===days)));
 const state=busy?'正在同步钱包交易…':status||(!pack?'':!pack.available?'历史暂不可用，不能确认有没有交易。':
  !pack.complete?'历史未读全：'+(pack.reasons.map(k=>reasons[k]).join('、')||'部分来源待核对')+'。已读记录可查，数值不是全量。':
  !pack.fresh?'源数据有延迟，以下记录可能不是最新。':'全部市场 · 截至 '+time(pack.to)+'（北京时间）');
 $('#reviewStatus').textContent=state;
 $('#reviewWallet').textContent=wallet?'地址尾号 '+wallet.slice(-6):'尚未填写地址';
 $('#reviewRefresh').hidden=!wallet;$('#reviewRefresh').disabled=busy;
 $('#reviewAddress').textContent=wallet?'更改地址':'填写地址';
 $('#reviewWalletForm').hidden=!walletEditing;
 const main=$('#reviewBody');
 if(busy||!pack||!pack.available||(!pack.markets.length&&!pack.unresolved.length&&!pack.cashMovements?.length)){
  main.innerHTML='<section class="rvPanel rvEmpty"><h3>'+(busy?'正在读取钱包历史':!wallet?'先填写 Polymarket 公开地址':!pack||!pack.available?'暂未取得历史':pack.complete&&pack.fresh?'这段时间没有可分析的交易市场':'历史覆盖不完整，不能确认没有交易')+'</h3><p>不需要连接钱包、签名或导入 CSV。</p></section>';$('#reviewFilter').hidden=true;return;
 }
 const list=$('#reviewFilter'), scopes=[['all','全部市场'],...[...new Set(pack.markets.map(r=>r.category))].sort().map(x=>[x,x]),...[...new Set(pack.markets.map(r=>r.symbol).filter(Boolean))].sort().map(x=>[x,x]),...['5m','15m','1h','4h'].filter(p=>pack.markets.some(r=>r.period===p)).map(p=>[p,p.toUpperCase()])];
 if(!scopes.some(([s])=>s===scope))scope='all';
 const selector=$('#reviewScope');
 if(selector.dataset.identity!==JSON.stringify(scopes)){
  selector.dataset.identity=JSON.stringify(scopes);
  selector.replaceChildren(...scopes.map(([k,t])=>new Option(t,k)));
 }
 selector.value=scope;list.hidden=false;
 const rows=reviewScope(pack.markets,scope,query);
 const short=rows.filter(r=>r.period==='15m'&&r.start!==null&&r.end<=pack.to&&r.stage==='closed'&&r.pnl!==null&&r.entry!==null&&r.entry<r.end).sort((a,b)=>a.start-b.start);
 main.innerHTML=view==='timing'||view==='rules'?
   '<p class="rvNote">此视图仅分析有可核实进出时间和盈亏的 15M 市场，当前 '+short.length+' 场。其他交易仍在「盈亏概况」中。</p>'+
   (short.length?(view==='timing'?timing(short):rules(short)):'<section class="rvPanel rvEmpty"><h3>该筛选下没有可分析的已平仓 15M 场次</h3></section>'):
   view==='markets'?marketList(rows):overviewWallet(rows);
 for(const n of main.querySelectorAll('[data-viz]'))for(const term of n.dataset.viz.split(';')){
   const parts=/^(--(?:count|h|y|top|size|left|tick|strength)):(-?\d+(?:\.\d+)?%?)$/.exec(term);
   if(parts)n.style.setProperty(parts[1],parts[2]);
 }
}
function readWallet(){try{const s=localStorage.getItem(dbKey)||'';return /^0x[0-9a-f]{40}$/i.test(s)?s.toLowerCase():''}catch{return ''}}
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
function showReview(show){
 if(show===!root.hidden)return;
 if(show){watchY=scrollY;const d=document.getElementById('positionDrawer');if(d&&!d.hidden)document.getElementById('positionClose')?.click();}
 root.hidden=!show;watch.hidden=show;header.classList.toggle('isReview',show);
 toggle.querySelector('.reviewIcon').toggleAttribute('hidden',show);toggle.querySelector('.boardIcon').toggleAttribute('hidden',!show);
 const label=show?'返回赔率看板':'交易复盘';toggle.title=label;toggle.setAttribute('aria-label',label);
 toggle.setAttribute('aria-controls',show?'marketDesk':'reviewPage');toggle.setAttribute('aria-pressed',String(show));toggle.focus({preventScroll:true});
 window.scrollTo(0,show?0:watchY);
 if(show)void load();else{++seq;abort?.abort();walletEditing=false;}
}
toggle.addEventListener('click',()=>showReview(root.hidden));
$('#reviewScope').addEventListener('change',e=>{scope=e.target.value;selected=null;limit=25;render();});
$('#reviewQuery').addEventListener('input',e=>{query=e.target.value;selected=null;limit=25;render();});
const walletForm=$('#reviewWalletForm'), addressInput=$('#reviewWalletInput');
addressInput.oninput=()=>addressInput.setCustomValidity('');
walletForm.onsubmit=e=>{
 e.preventDefault();const v=addressInput.value.trim().toLowerCase();
 if(!/^0x[0-9a-f]{40}$/.test(v)){addressInput.setCustomValidity('请输入有效的公开钱包地址。');addressInput.reportValidity();return;}
 try{localStorage.setItem(dbKey,v);}catch{status='浏览器未允许保存地址。';render();return;}
 walletEditing=false;$('#reviewAddress').focus({preventScroll:true});
 document.dispatchEvent(new CustomEvent('odds-wallet-change',{detail:v}));
};
root.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='reviewRefresh'){void load();return;}
 if(b.id==='reviewAddress'){walletEditing=!walletEditing;if(walletEditing)addressInput.value=wallet;render();if(walletEditing)addressInput.focus();return;}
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
document.addEventListener('odds-wallet-change',()=>{if(!root.hidden)void load();});
window.addEventListener('storage',e=>{if(!root.hidden&&(e.key===dbKey||e.key===null))void load();});

