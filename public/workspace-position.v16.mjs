import {fillRefresh} from './position-stream.v1.mjs';
import {readWallet,openWalletSettings,watchWallet} from './wallet-settings.v2.mjs';
import {limitQuote,valueAtBid} from './workspace-math.v2.mjs';
import {netPerShare} from './recover-calc.mjs';

// Apply the display threshold per outcome before rounding. Keep API balances intact.
const minimumDisplayedShares=0.01;
const presetKey='odds-recovery-principal-preset-v1';
const principalValue=s=>/^\d{1,9}(?:\.\d{1,2})?$/.test(s)&&Number(s)>0?String(Number(s)):'';
const missingPrincipal={pending:'正在同步实际成交，不需要先填。',legacy:'持仓接口版本未同步，请刷新页面。',rate:'成交记录暂时限流，可先手填。',sync:'成交记录还没同步，可先手填。',balance:'成交记录与链上份数尚未对齐，可先手填。',complex:'本场有转入、拆分或合并等记录，无法自动核对净投入。',fee:'费率暂未核实，可先手填本金。',scope:'本场成交记录未核实，可先手填。',records:'成交记录暂不完整，可先手填。'};
const waitsForPrincipal=p=>!p?.principal||p.principal.reason==='pending';
const retryablePrincipal=p=>!p?.principal||['balance','sync','records','source'].includes(p.principal.reason);
const autoGoal=p=>Number.isFinite(p?.principal?.amount)&&p.principal.amount>=0?p.principal.amount:null;
const fmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4});
const el=(tag,txt,cls)=>{const n=document.createElement(tag);n.textContent=txt||'';if(cls)n.className=cls;return n;};
function button(txt,fn){const b=el('button',txt);b.type='button';b.onclick=fn;return b;}
function field(label,placeholder){const n=el('label',label),i=el('input');i.type='number';i.min='.01';i.step='any';i.inputMode='decimal';i.placeholder=placeholder;n.append(i);return [n,i];}

export function mountPositionDesk(root,onSummary=()=>{}){
  let addr=readWallet(),preset='';try{preset=principalValue(localStorage.getItem(presetKey)||'');}catch{}
  const head=el('div','','deskTitle'), title=el('h2','持仓'), edit=button('设置地址',openWalletSettings);
  function paintAddress(){const tail=addr?'…'+addr.slice(-6):'';edit.textContent=tail?'地址 '+tail:'设置地址';edit.setAttribute('aria-label',tail?'编辑公开钱包地址，尾号 '+addr.slice(-6):'编辑公开钱包地址');}
  paintAddress();

  const headActions=el('div','','positionHeadActions');
  const setPreset=button('本金',()=>{presetForm.hidden=!presetForm.hidden;setPreset.setAttribute('aria-expanded',String(!presetForm.hidden));if(!presetForm.hidden){presetInput.value=preset;presetInput.focus();}});
  setPreset.setAttribute('aria-label','设置本金快捷值');setPreset.setAttribute('aria-expanded','false');setPreset.setAttribute('aria-controls','principalPresetForm');
  headActions.append(setPreset,edit);head.append(title,headActions);
  const presetForm=el('form','','positionWallet');presetForm.id='principalPresetForm';presetForm.hidden=true;
  const [presetLabel,presetInput]=field('本金快捷值（U）','例如 100');presetInput.step='.01';presetInput.max='999999999.99';
  const presetActions=el('div','','positionActions');const presetSave=el('button','保存');presetSave.type='submit';
  const presetClear=button('移除',()=>savePreset(''));
  const presetFeedback=el('p','','presetFeedback');presetFeedback.setAttribute('role','status');
  presetActions.append(presetSave,presetClear);presetForm.append(presetLabel,presetActions);
  const info=el('div','','positionMeta'), context=el('span'), link=el('a','官方盘口 ↗');
  link.target='_blank';link.rel='noopener noreferrer';link.hidden=true;info.append(context,link);
  const msg=el('p','','positionStatus'), cards=el('div','','positionCards');
  msg.setAttribute('role','status');root.append(head,info,presetForm,presetFeedback,msg,cards);
  let selection=null, key='', task=null, last=0, nextRetry=null, retryCount=0, principalRetry=0, data=null, views=new Map();
  let quote=null, quoteTime=0;
  const money=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const drafts=new Map();
  function valuationLabel(p){
    const value=p&&data&&Date.now()-last<=24000?valueAtBid({size:p.size,side:p.side,condition:data.condition,quote,now:quoteTime}):null;
    return value===null?'—':value<.01?'< 0.01 U':'≈ '+money.format(value)+' U';
  }
  function publishHoldings(){
    if(!data||Date.now()-last>24000||Date.now()>=data.end*1000)return;
    onSummary(data.positions.length?'active':'empty',data.positions.map(p=>{
      const auto=autoGoal(p), goal=auto??Number(drafts.get(data.condition+'|'+p.side)?.goal);
      const recovery=[50,75].map(percent=>{
        if(auto===0)return {percent,error:'本场本金已回收。'};
        if(!(goal>0))return waitsForPrincipal(p)?{percent,error:'正在同步实际成交。'}:{percent,needsGoal:true};
        if(!p.tick||!p.minOrder||!Number.isFinite(data.fee))return {percent,error:'价格档位、最小份数或费率未同步。'};
        const r=limitQuote({held:p.size,ratio:percent/100,goal,tick:p.tick,minOrder:p.minOrder,fee:data.fee});
        return r&&!r.error?{percent,cents:Number((r.price*100).toFixed(6)),shares:r.shares}:{percent,error:r?.error||'暂无法计算限价。'};
      });
      return {...p,valuation:valuationLabel(p),recovery,
        trade:{wallet:addr,symbol:data.symbol,period:selection.p,condition:data.condition,end:data.end,
          side:p.side,asset:p.asset,size:p.size,tick:p.tick,minOrder:p.minOrder,fee:data.fee,goal,manual:auto===null}};
    }),Math.min(last+24000,data.end*1000));
  }
  function savePreset(value){
    preset=value;
    let saved=true;
    try{if(value)localStorage.setItem(presetKey,value);else localStorage.removeItem(presetKey);}catch{saved=false;}
    presetForm.hidden=true;setPreset.setAttribute('aria-expanded','false');setPreset.focus();
    presetFeedback.textContent=saved?(value?'已保存本金快捷值':'已移除本金快捷值'):'本金快捷值只在本次打开时有效';
    for(const view of views.values())view.paint();
  }
  presetInput.oninput=()=>presetInput.setCustomValidity('');
  presetForm.onsubmit=e=>{
    e.preventDefault();
    const val=principalValue(presetInput.value.trim());
    if(!val){presetInput.setCustomValidity('请输入大于 0 的金额，最多两位小数。');presetInput.reportValidity();return;}
    savePreset(val);
  };
  function say(s){if(msg.textContent!==s)msg.textContent=s;}
  const stream=fillRefresh(document.getElementById('positionFill'),
    ()=>({addr,key,selection,data,quote,busy:!!task}),()=>load(true));
  function reset(){
    stream.clear();
    task?.abort();task=null;clearTimeout(nextRetry);nextRetry=null;retryCount=0;principalRetry=0;last=0;data=null;views.clear();cards.replaceChildren();
  }
  watchWallet(()=>{
    const v=readWallet();if(v===addr)return;
    addr=v;drafts.clear();reset();onSummary('idle');paintAddress();load();
  });

  function build(side,k){
    if(!drafts.has(k)){if(drafts.size>=48)drafts.delete(drafts.keys().next().value);drafts.set(k,{goal:'',custom:'',mode:'75'});}
    const d=drafts.get(k), card=el('section','','holding'), cap=el('div','','holdingTop'), tag=el('strong',side==='up'?'UP 涨':'DOWN 跌',side);
    const qty=el('span');cap.append(tag,qty);
    const priceLine=el('div','','holdingValuation'), mark=el('strong','—');
    priceLine.title='按当前最优买价 × 链上持仓份数计算，未扣手续费，不代表整笔可成交金额。';
    priceLine.append(el('span','按买一估值'),mark);

    const [principal,g]=field('待回本金（U）','手动填写');
    g.title='若已减仓，从总净投入减去已回收的净额。';g.value=d.goal;
    const quick=button('',()=>{if(!preset)return;g.value=preset;g.dispatchEvent(new Event('input',{bubbles:true}));});
    quick.className='principalQuick';
    const grouped=el('div','','principalEntry');grouped.append(g,quick);principal.htmlFor='principal-'+side;g.id=principal.htmlFor;
    const principalBlock=el('div','','principalBlock'), principalHint=el('p','','presetFeedback');
    principalBlock.append(principal,grouped,principalHint);
    const modes=el('div','','holdingModes');modes.setAttribute('role','group');modes.setAttribute('aria-label','卖出份数');
    const [custom,q]=field('卖出份数','输入份数');q.value=d.custom;
    const result=el('div','','holdingResult'), label=el('span','回本最低限价'), value=el('strong'), note=el('p');
    result.setAttribute('aria-live','polite');result.append(label,value,note);
    let draftOrder=null;
    const orderActions=el('div','','positionActions recoveryOrderActions');
    const copyStatus=el('p','','presetFeedback');copyStatus.setAttribute('role','status');
    async function copyOrder(key,what){
      if(!draftOrder||!data||Date.now()-last>24000||Date.now()>=data.end*1000)return;
      try{await navigator.clipboard.writeText(String(draftOrder[key]));copyStatus.textContent='已复制'+what+'。请在官方盘口核对后提交。';}
      catch{copyStatus.textContent='复制失败，可按上方显示值手动填写。';}
    }
    orderActions.append(button('复制限价（¢）',()=>void copyOrder('cents','限价')),button('复制份数',()=>void copyOrder('shares','份数')));
    orderActions.hidden=true;orderActions.style.display='none';
    const buttons=['50','75','custom'].map(m=>[m,button(m==='custom'?'自定义':m+'% 保本',()=>{
      d.mode=m;view.paint();if(m==='custom')q.focus();
    })]);
    modes.append(...buttons.map(x=>x[1]));
    const view={card,p:null,choose(percent){d.mode=String(percent);view.paint();if(!g.readOnly)g.focus();},paintValue(){
      const label=valuationLabel(view.p);
      if(mark.textContent!==label)mark.textContent=label;
    },paint(){
      const p=view.p;if(!p)return;
      qty.textContent=fmt.format(p.size)+' 份';view.paintValue();
      const auto=autoGoal(p), goal=auto??Number(d.goal);
      g.readOnly=auto!==null||waitsForPrincipal(p);g.min=auto===null?'.01':'0';
      const shown=auto===null?d.goal:String(auto);if(g.value!==shown)g.value=shown;
      g.placeholder=waitsForPrincipal(p)?'正在同步成交…':'手动填写';
      const hint=auto===null?(missingPrincipal[p.principal?.reason]??(!p.principal?missingPrincipal.legacy:missingPrincipal.records)):auto===0?'自动计算 · 本场本金已回收':'自动计算 · 本场实付减已收回';
      if(principalHint.textContent!==hint)principalHint.textContent=hint;
      q.max=String(p.size);custom.hidden=d.mode!=='custom';
      quick.hidden=g.readOnly||!preset;
      if(preset){quick.textContent=fmt.format(Number(preset))+'U';quick.setAttribute('aria-label','填入 '+fmt.format(Number(preset))+' U 待回本金');}
      for(const [m,b] of buttons)b.setAttribute('aria-pressed',String(d.mode===m));
      function write(v,n,o=null){
        if(value.textContent!==v)value.textContent=v;
        if(note.textContent!==n)note.textContent=n;
        if(draftOrder?.cents!==o?.cents||draftOrder?.shares!==o?.shares)copyStatus.textContent='';
        draftOrder=o;orderActions.hidden=!o;orderActions.style.display=o?'':'none';
      }
      if(!data||Date.now()-last>24000||Date.now()>=data.end*1000){write('—','持仓未核实，暂不算挂价。');return;}
      if(!p.tick||!p.minOrder||!Number.isFinite(data.fee)){write('—','盘口或费率暂不可用，只显示份数。');return;}
      if(auto===0){write('已回本','按已同步的本场成交记录。');return;}
      if(!(goal>0)){write('—',waitsForPrincipal(p)?'等待本场成交同步。':'可手动输入待回本金。');return;}
      if(d.mode==='custom'&&!(Number(d.custom)>0)){write('—','输入要卖出的份数。');return;}
      const r=limitQuote({held:p.size,ratio:d.mode==='custom'?null:Number(d.mode)/100,custom:Number(d.custom),goal,tick:p.tick,minOrder:p.minOrder,fee:data.fee});
      if(!r){write('—','未取到当前价格档位或费率，暂不估算。');return;}
      if(r.error){write('—',r.error);return;}
      const cents=Number((r.price*100).toFixed(6));
      const net=r.shares*netPerShare(r.price,data.fee), left=Math.max(0,p.size-r.shares);
      write(fmt.format(cents)+'¢','卖 '+fmt.format(r.shares)+' 份 · 全成约回 '+money.format(net)+' U · 剩 '+fmt.format(left)+' 份（预留吃单费）',{cents,shares:r.shares});
    }};
    g.oninput=()=>{d.goal=g.value;view.paint();publishHoldings();};q.oninput=()=>{d.custom=q.value;view.paint();};
    card.append(cap,priceLine,principalBlock,modes,custom,result,orderActions,copyStatus);return view;
  }
  function draw(x){
    const keep=new Set();
    for(const p of x.positions){
      const k=x.condition+'|'+p.side;keep.add(k);
      if(!views.has(k)){const v=build(p.side,k);views.set(k,v);cards.append(v.card);}
      const v=views.get(k);v.p=p;v.paint();
    }
    for(const [k,v] of views)if(!keep.has(k)){v.card.remove();views.delete(k);}
  }
  function rereadMessage(active){return Date.now()<active.startedAt+12000?'正在同步当前场次…':'链上持仓暂不可用，稍后重试';}
  async function load(fromFill=false){
    if(!selection){say('选择左侧赔率卡片。');onSummary('idle');return;}
    if(!addr){say('连接钱包后自动显示本场持仓。');onSummary('idle');return;}
    if((document.hidden&&fromFill!==true)||task)return;
    const active=selection, controller=new AbortController();task=controller;
    if(!data&&!retryCount){say('读取本场链上持仓…');onSummary('loading');}
    try{
      const r=await fetch('/api/recover',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet:addr,symbol:active.s,period:active.p}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(9000)]),cache:'no-store'});
      const x=await r.json();
      if(controller.signal.aborted)return;
      if(!r.ok||x.symbol!==active.s||x.end!==active.end||!Array.isArray(x.positions)||x.ready===false||!x.condition)throw Error('Unavailable');
      const visible=x.positions.filter(p=>p.size>=minimumDisplayedShares);
      last=Date.now();data={...x,positions:visible};retryCount=0;clearTimeout(nextRetry);nextRetry=null;
      say(visible.length?'链上份数未扣挂单；请在官方盘口核对可卖份数':'本场暂无持仓');
      const retry=visible.some(retryablePrincipal);
      if(!retry)principalRetry=0;
      if(retry&&principalRetry<2&&Date.now()+6500<x.end*1000){
        principalRetry++;
        data={...x,positions:visible.map(p=>retryablePrincipal(p)?{...p,principal:{amount:null,reason:'pending'}}:p)};
        nextRetry=setTimeout(load,principalRetry===1?4500:6500);
      }
      draw(data);publishHoldings();
    }catch{
      if(controller.signal.aborted)return;
      const old=Boolean(data||views.size);
      data=null;last=0;onSummary('unavailable');
      say(old?'链上查询暂不可用 · 下方为上次份数':rereadMessage(active));
      for(const v of views.values())v.paint();
      if(retryCount<2){clearTimeout(nextRetry);nextRetry=setTimeout(load,2200+1800*retryCount++);}

    }finally{if(task===controller){task=null;stream.afterLoad();}}
  }
  setInterval(load,18000);
  setInterval(()=>{if(data&&(Date.now()-last>24000||Date.now()>=data.end*1000)){onSummary('unavailable');for(const v of views.values())v.paint();}},1000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  return {onFill:stream.onFill,editRecovery(side,percent){if(data)views.get(data.condition+'|'+side)?.choose(percent);},mark(q,now){quote=q;quoteTime=now;for(const view of views.values())view.paintValue();publishHoldings();},select(s,p,end,href){
    const k=s?[s,p,end].join(':'):'';
    if(link.getAttribute('href')!==href){if(href)link.href=href;else link.removeAttribute('href');}
    link.hidden=!href;
    if(k===key&&s)return;
    if(k!==key){reset();quote=null;key=k;onSummary(s&&addr?'loading':'idle');}
    selection=s?{s,p,end,startedAt:Date.now()}:null;context.textContent=s?s+' · '+p.toUpperCase():'未选场次';load();
  }};
}
