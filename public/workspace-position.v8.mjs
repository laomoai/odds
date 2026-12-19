import {limitQuote,valueAtBid} from './workspace-math.v2.mjs';

const walletKey='odds-recovery-wallet-v1';
const presetKey='odds-recovery-principal-preset-v1';
const principalValue=s=>/^\d{1,9}(?:\.\d{1,2})?$/.test(s)&&Number(s)>0?String(Number(s)):'';
const isAddress=s=>/^0x[0-9a-f]{40}$/i.test(s);
const fmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4});
const el=(tag,txt,cls)=>{const n=document.createElement(tag);n.textContent=txt||'';if(cls)n.className=cls;return n;};
function button(txt,fn){const b=el('button',txt);b.type='button';b.onclick=fn;return b;}
function field(label,placeholder){const n=el('label',label),i=el('input');i.type='number';i.min='.01';i.step='any';i.inputMode='decimal';i.placeholder=placeholder;n.append(i);return [n,i];}

export function mountPositionDesk(root,onSummary=()=>{}){
  let addr='',preset='';try{addr=localStorage.getItem(walletKey)||'';preset=principalValue(localStorage.getItem(presetKey)||'');}catch{}
  if(!isAddress(addr))addr='';
  const head=el('div','','deskTitle'), title=el('h2','持仓'), edit=button('地址',()=>{editor.hidden=!editor.hidden;if(!editor.hidden)wallet.focus();});
  function paintAddress(){const tail=addr?'…'+addr.slice(-6):'';edit.textContent=tail?'地址 '+tail:'地址';edit.setAttribute('aria-label',tail?'编辑公开钱包地址，尾号 '+addr.slice(-6):'编辑公开钱包地址');}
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
  const editor=el('form','','positionWallet'), walletLabel=el('label','Polymarket 公开地址'),wallet=el('input');
  wallet.type='text';wallet.autocapitalize='off';wallet.autocomplete='off';wallet.spellcheck=false;wallet.maxLength=42;wallet.placeholder='0x…';wallet.value=addr;
  walletLabel.append(wallet);editor.append(walletLabel,el('p','持仓、复盘及连亏共用这个公开地址。无需连接钱包。'));
  const actions=el('div','','positionActions'),save=el('button','保存');save.type='submit';
  const clear=button('清除',()=>{wallet.value='';setAddress('');});actions.append(save,clear);editor.append(actions);
  const msg=el('p','','positionStatus'), cards=el('div','','positionCards');
  editor.hidden=Boolean(addr);msg.setAttribute('role','status');root.append(head,info,presetForm,presetFeedback,editor,msg,cards);
  let selection=null, key='', task=null, last=0, nextRetry=null, retryCount=0, data=null, views=new Map();
  let quote=null, quoteTime=0;
  const money=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const drafts=new Map();
  function valuationLabel(p){
    const value=p&&data&&Date.now()-last<=24000?valueAtBid({size:p.size,side:p.side,condition:data.condition,quote,now:quoteTime}):null;
    return value===null?'—':value<.01?'< 0.01 U':'≈ '+money.format(value)+' U';
  }
  function publishHoldings(){
    if(!data||Date.now()-last>24000)return;
    onSummary(data.positions.length?'active':'empty',data.positions.map(p=>({...p,valuation:valuationLabel(p)})));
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
  function reset(){
    task?.abort();task=null;clearTimeout(nextRetry);nextRetry=null;retryCount=0;last=0;data=null;views.clear();cards.replaceChildren();
  }
  function setAddress(v){
    addr=v;try{if(v)localStorage.setItem(walletKey,v);else localStorage.removeItem(walletKey);}catch{}
    document.dispatchEvent(new CustomEvent('odds-wallet-change',{detail:v}));
    drafts.clear();reset();paintAddress();editor.hidden=Boolean(v);load();
  }
  function syncAddress(v){
    v=typeof v==='string'&&isAddress(v)?v.toLowerCase():'';if(v===addr)return;
    addr=v;wallet.value=v;drafts.clear();reset();paintAddress();editor.hidden=Boolean(v);load();
  }
  document.addEventListener('odds-wallet-change',e=>syncAddress(e.detail));
  window.addEventListener('storage',e=>{if(e.key===walletKey||e.key===null)syncAddress(e.newValue);});
  wallet.oninput=()=>wallet.setCustomValidity('');
  editor.onsubmit=e=>{
    e.preventDefault();const v=wallet.value.trim();
    if(!isAddress(v)){wallet.setCustomValidity('请输入有效的 0x 公开钱包地址。');wallet.reportValidity();return;}
    setAddress(v.toLowerCase());
  };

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
    const principalBlock=el('div','','principalBlock');principalBlock.append(principal,grouped);
    const modes=el('div','','holdingModes');modes.setAttribute('role','group');modes.setAttribute('aria-label','卖出份数');
    const [custom,q]=field('卖出份数','输入份数');q.value=d.custom;
    const result=el('div','','holdingResult'), label=el('span','最低参考挂价'), value=el('strong'), note=el('p');
    result.setAttribute('aria-live','polite');result.append(label,value,note);
    const buttons=['50','75','custom'].map(m=>[m,button(m==='custom'?'自定义':m+'%',()=>{
      d.mode=m;view.paint();if(m==='custom')q.focus();
    })]);
    modes.append(...buttons.map(x=>x[1]));
    const view={card,p:null,paintValue(){
      const label=valuationLabel(view.p);
      if(mark.textContent!==label)mark.textContent=label;
    },paint(){
      const p=view.p;if(!p)return;
      qty.textContent=fmt.format(p.size)+' 份';view.paintValue();
      g.placeholder=p.cost==null?'手动填写':'成本参考 '+fmt.format(p.cost);
      q.max=String(p.size);custom.hidden=d.mode!=='custom';
      quick.hidden=!preset;
      if(preset){quick.textContent=fmt.format(Number(preset))+'U';quick.setAttribute('aria-label','填入 '+fmt.format(Number(preset))+' U 待回本金');}
      for(const [m,b] of buttons)b.setAttribute('aria-pressed',String(d.mode===m));
      function write(v,n){if(value.textContent!==v)value.textContent=v;if(note.textContent!==n)note.textContent=n;}
      if(!data||Date.now()-last>24000){write('—','持仓未核实，暂不算挂价。');return;}
      if(!p.tick||!p.minOrder||!Number.isFinite(data.fee)){write('—','盘口或费率暂不可用，只显示份数。');return;}
      if(!(Number(d.goal)>0)){write('—','填入待回本金后计算。');return;}
      if(d.mode==='custom'&&!(Number(d.custom)>0)){write('—','输入要卖出的份数。');return;}
      const r=limitQuote({held:p.size,ratio:d.mode==='custom'?null:Number(d.mode)/100,custom:Number(d.custom),goal:Number(d.goal),tick:p.tick,minOrder:p.minOrder,fee:data.fee});
      if(!r){write('—','未取到当前价格档位或费率，暂不估算。');return;}
      if(r.error){write('—',r.error);return;}
      write(fmt.format(r.price*100)+'¢',fmt.format(r.shares)+' 份全数成交 · 含吃单费预留');
    }};
    g.oninput=()=>{d.goal=g.value;view.paint();};q.oninput=()=>{d.custom=q.value;view.paint();};
    card.append(cap,priceLine,principalBlock,modes,custom,result);return view;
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
  async function load(){
    if(!selection){say('选择左侧赔率卡片。');onSummary('idle');return;}
    if(!addr){say('填公开地址后自动显示本场持仓。');onSummary('idle');return;}
    if(document.hidden||task)return;
    const active=selection, controller=new AbortController();task=controller;
    if(!data&&!retryCount){say('读取本场链上持仓…');onSummary('loading');}
    try{
      const r=await fetch('/api/recover',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet:addr,symbol:active.s,period:active.p}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(9000)]),cache:'no-store'});
      const x=await r.json();
      if(controller.signal.aborted)return;
      if(!r.ok||x.symbol!==active.s||x.end!==active.end||!Array.isArray(x.positions)||x.ready===false||!x.condition)throw Error('Unavailable');
      last=Date.now();data=x;retryCount=0;clearTimeout(nextRetry);nextRetry=null;
      say(x.positions.length?'链上份数 · 不扣未成交挂单':'本场暂无持仓');
      draw(x);publishHoldings();
    }catch{
      if(controller.signal.aborted)return;
      const old=Boolean(data||views.size);
      data=null;last=0;onSummary('unavailable');
      say(old?'链上查询暂不可用 · 下方为上次份数':rereadMessage(active));
      for(const v of views.values())v.paint();
      if(retryCount<2){clearTimeout(nextRetry);nextRetry=setTimeout(load,2200+1800*retryCount++);}

    }finally{if(task===controller)task=null;}
  }
  setInterval(load,18000);
  setInterval(()=>{if(data&&Date.now()-last>24000){onSummary('unavailable');for(const v of views.values())v.paint();}},1000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  return {mark(q,now){quote=q;quoteTime=now;for(const view of views.values())view.paintValue();publishHoldings();},select(s,p,end,href){
    const k=s?[s,p,end].join(':'):'';
    if(link.getAttribute('href')!==href){if(href)link.href=href;else link.removeAttribute('href');}
    link.hidden=!href;
    if(k===key&&s)return;
    if(k!==key){reset();quote=null;key=k;onSummary(s&&addr?'loading':'idle');}
    selection=s?{s,p,end,startedAt:Date.now()}:null;context.textContent=s?s+' · '+p.toUpperCase():'未选场次';load();
  }};
}
