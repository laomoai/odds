
const root=document.querySelector('#reviewPage'), watch=document.querySelector('.marketDesk'), header=document.querySelector('.siteHeader'), toggle=document.querySelector('#reviewToggle');
const $=s=>root.querySelector(s);
let view='summary',days=14,wallet='',pack=null,status='',busy=false,seq=0,abort,watchY=0,metric='mean',selected=null;
const dbKey='odds-recovery-wallet-v1',fmt=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const cash=x=>(x>0?'+':x<0?'−':'')+Math.abs(x).toFixed(2)+' U',pct=x=>x.toFixed(1)+'%',tone=n=>n>0?'rvUp':n<0?'rvDown':'';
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
function detailRows(rows){
 if(!rows.length)return '<p class="rvNote">这组没有已核实的场次。</p>';
 return '<div class="rvScroll"><table><thead><tr><th>本轮开盘 · 北京时间</th><th>首次买入</th><th>首次卖出</th><th>平均成交买入价</th><th>场次盈亏</th></tr></thead><tbody>'+[...rows].reverse().map(r=>'<tr><td><a target="_blank" rel="noopener noreferrer" href="https://polymarket.com/event/'+r.slug+'">'+fmt.format(r.start)+' ↗</a></td><td>'+offset(r.entry,r.start)+'</td><td>'+(r.exitKind==='settlement'?'到期结算':r.exitKind==='unknown'?'未核实':offset(r.exit,r.start)+(r.exitKind==='post'?'（到期后）':''))+'</td><td>'+(r.price===null?'—':(r.price*100).toFixed(1)+'¢')+'</td><td class="'+tone(r.pnl)+'">'+cash(r.pnl)+'</td></tr>').join('')+'</tbody></table></div>';
}
function overview(rows){
 const v=stats(rows);let total=0,peak=0,dd=0;const curve=[0,...rows.map(r=>{total+=r.pnl;peak=Math.max(peak,total);dd=Math.max(dd,peak-total);return total;})];
 const hi=Math.max(.01,...curve),lo=Math.min(0,...curve),y=n=>140-120*(n-lo)/(hi-lo),step=720/rows.length;
 const path=curve.map((n,i)=>(i?'L':'M')+(36+step*i)+' '+y(n)).join(' ');
 const zero=y(0);
 return '<section class="rvKpis">'+[['已核实场次',v.n],['整场盈亏合计',cash(total)],['胜率',pct(v.wins)],['最大回撤',cash(-dd)]].map(([l,v])=>'<div><small>'+l+'</small><strong>'+v+'</strong></div>').join('')+'</section>'+
 '<section class="rvPanel"><div class="rvHead"><h3>累计盈亏</h3><small>按场次时间顺序 · 0 U 为起点</small></div><svg class="rvCurve" viewBox="0 0 780 166" role="img" aria-label="整场累计盈亏曲线"><path d="M36 '+zero+'H757" stroke="var(--line)" stroke-dasharray="5 4"/><text x="0" y="'+(zero+4)+'" fill="currentColor" font-size="11">0 U</text><path d="'+path+'" stroke="var(--accent)" stroke-width="2.5" fill="none"/><circle cx="756" cy="'+y(total)+'" r="4" fill="var(--accent)"/></svg><p class="rvNote">'+fmt.format(rows[0].start)+' → '+fmt.format(rows.at(-1).start)+'</p></section>'+
 '<section class="rvPanel"><div class="rvHead"><h3>逐场盈亏</h3><small>点击一根柱查看该场</small></div>'+roundChart(rows)+'</section>'+drill(rows);
}
function roundChart(rows){
 const max=Math.max(.01,...rows.map(r=>Math.abs(r.pnl)));
 return '<div class="rvRoundScroll"><div class="rvRounds" data-viz="--count:'+rows.length+'">'+rows.map((r,i)=>'<button data-round="'+i+'" title="'+fmt.format(r.start)+' · '+cash(r.pnl)+'" aria-label="'+fmt.format(r.start)+' · '+cash(r.pnl)+'" aria-pressed="'+(selected?.kind==='round'&&selected.i===i)+'" class="'+tone(r.pnl)+'"><i data-viz="--h:'+Math.abs(r.pnl)/max*45+'%;--y:'+(r.pnl>0?50-r.pnl/max*45:50)+'%"></i></button>').join('')+'</div></div><div class="rvRange"><span>较早</span><span>最近</span></div>';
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
 return '<section class="rvPanel"><div class="rvHead"><div><h3>进出场时机</h3><small>相对本轮开盘 · 分批卖出按首次卖出归组，盈亏仍算整场</small></div><div class="rvChips" role="group" aria-label="纵轴指标">'+Object.entries({mean:'场均盈亏',wins:'胜率',n:'场数'}).map(([k,t])=>'<button data-metric="'+k+'" aria-pressed="'+(k===metric)+'">'+t+'</button>').join('')+'</div></div>'+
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
 return '<details class="rvPanel rvDetails" '+(selected?'open':'')+'><summary>'+label+' · '+subset.length+' 场</summary>'+detailRows(subset)+'</details>';
}
function rules(rows){
 const subsets=[['实际提前卖出',rows.filter(r=>r.exitKind==='sell')],['实际持有到期',rows.filter(r=>r.exitKind==='settlement')]];
 const max=Math.max(.25,...subsets.map(([,r])=>Math.abs(stats(r).mean)));
 return '<section class="rvPanel"><div class="rvHead"><div><h3>实际退出结果</h3><small>两组是不同场次，只作复盘，不是策略回测</small></div></div>'+
 subsets.map(([label,rs])=>{const a=stats(rs);return '<div class="rvCompare"><span>'+label+'<small>'+a.n+' 场</small></span><div><i class="'+tone(a.mean)+'" data-viz="--h:'+Math.abs(a.mean)/max*50+'%;--left:'+(a.mean<0?50-Math.abs(a.mean)/max*50:50)+'%"></i></div><strong class="'+tone(a.mean)+'">'+(a.n?cash(a.mean):'—')+'</strong></div>'}).join('')+
 '</section><section class="rvPanel"><div class="rvHead"><div><h3>止盈百分比回测</h3><small>暂不出结果</small></div></div><p class="rvNote">没有核实到这些场次的历史可成交买价和深度。不能拿 BTC 的 K 线、现时报价或历史成交价，假设 +10% / +20% / +30% 当时都能卖到。</p></section>';
}
function render(){
 root.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
 root.querySelectorAll('[data-days]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.days===days)));
 $('#reviewStatus').textContent=busy?'正在同步交易历史…':status||('历史按 BTC 15M 整场统计'+(pack?.pending?' · '+pack.pending+' 场待核实，未计入':''));
 $('#reviewWallet').textContent=wallet?'地址尾号 '+wallet.slice(-6):'尚未填写地址';
 $('#reviewRefresh').hidden=!wallet;$('#reviewRefresh').disabled=busy;
 $('#reviewAddress').hidden=!!wallet;
 const main=$('#reviewBody');
 if(busy||!pack||!pack.rounds.length){
  main.innerHTML='<section class="rvPanel rvEmpty"><h3>'+(busy?'正在读取真实历史':!wallet?'先在持仓填写公开地址':!pack?'暂未取得历史':'这段时间没有已核实的 BTC 15M 场次')+'</h3><p>不需要连接钱包、签名或导入 CSV。</p></section>';return;
 }
 main.innerHTML=(view==='timing'?timing:view==='rules'?rules:overview)(pack.rounds);
 // Cloudflare's CSP forbids style attributes. Set numeric chart geometry through CSSOM.
 for(const n of main.querySelectorAll('[data-viz]')){
  for(const term of n.dataset.viz.split(';')){
   const parts=/^(--(?:count|h|y|top|size|left|tick|strength)):(-?\d+(?:\.\d+)?%?)$/.exec(term);
   if(parts)n.style.setProperty(parts[1],parts[2]);
  }
 }

}
function readWallet(){try{const s=localStorage.getItem(dbKey)||'';return /^0x[0-9a-f]{40}$/i.test(s)?s.toLowerCase():''}catch{return ''}}
function valid(p){return p?.source==='polymarket-v2'&&Array.isArray(p.rounds)&&p.rounds.every(r=>/^btc-updown-15m-\d{10}$/.test(r.slug)&&Number.isFinite(r.pnl)&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&['sell','settlement','post','unknown'].includes(r.exitKind));}
async function load(){
 const token=++seq;abort?.abort();abort=new AbortController();
 wallet=readWallet();pack=null;status='';busy=!!wallet;selected=null;render();
 if(!wallet)return;
 try{
  const r=await fetch('/api/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet,days}),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(22000)])});
  const j=await r.json();if(token!==seq)return;
  if(!r.ok||!valid(j)){status=r.status===429?'历史读取限流，请稍后重试。':(j?.error||'历史暂不可用，请重试。');return}
  pack=j;if(j.timingAvailable===false)status='盈亏已同步；成交时间未完整读取，时间图不会用估算补齐。';
 }catch{if(token===seq)status='历史暂不可用，请重试。';}
 finally{if(token===seq){busy=false;render();}}
}
function showReview(show){
 if(show===!root.hidden)return;
 if(show)watchY=scrollY;
 root.hidden=!show;watch.hidden=show;header.classList.toggle('isReview',show);
 toggle.querySelector('.reviewIcon').toggleAttribute('hidden',show);toggle.querySelector('.boardIcon').toggleAttribute('hidden',!show);
 const label=show?'返回赔率看板':'交易复盘';toggle.title=label;toggle.setAttribute('aria-label',label);
 toggle.setAttribute('aria-controls',show?'marketDesk':'reviewPage');toggle.setAttribute('aria-pressed',String(show));
 window.scrollTo(0,show?0:watchY);
 if(show)void load();else{++seq;abort?.abort();}
}
toggle.addEventListener('click',()=>showReview(root.hidden));
root.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.id==='reviewRefresh'){void load();return;}
 if(b.id==='reviewAddress'){showReview(false);const t=document.getElementById('positionToggle');if(t?.getAttribute('aria-expanded')!=='true')t?.click();return;}
 if(b.dataset.days){const d=+b.dataset.days;if(d!==days){days=d;void load();}return;}
 if(b.dataset.view){view=b.dataset.view;selected=null;render();return;}
 if(b.dataset.metric){metric=b.dataset.metric;render();root.querySelector('[data-metric="'+metric+'"]')?.focus({preventScroll:true});return;}
 if(b.dataset.group)selected={kind:b.dataset.group,i:+b.dataset.i};
 else if(b.dataset.heat){const [i,j]=b.dataset.heat.split(':').map(Number);selected={kind:'heat',i,j};}
 else if(b.dataset.price!==undefined)selected={kind:'price',i:+b.dataset.price};
 else if(b.dataset.round!==undefined)selected={kind:'round',i:+b.dataset.round};
 else return;
 render();$('.rvDetails')?.scrollIntoView({block:'nearest'});
});
window.addEventListener('storage',e=>{if(!root.hidden&&(e.key===dbKey||e.key===null))void load();});

