import {estimate} from './recover-calc.mjs';
const $=s=>document.querySelector(s);
const storage='odds-recovery-wallet-v1', wallet=$('#wallet'), status=$('#status'), results=$('#results');
const savedGoal=new Map();
try{wallet.value=localStorage.getItem(storage)||'';const t=localStorage.getItem('poly-odds-theme-v1');if(t==='light')document.documentElement.dataset.theme=t;}catch{}
const number=(n)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2}).format(n);
const price=n=>number(n*100)+'¢';
function element(tag,string,classe){const d=document.createElement(tag);if(string!=null)d.textContent=string;if(classe)d.className=classe;return d;}
function output(container,shares,bids,fee,target) {
  container.replaceChildren();const a=estimate(shares,bids,fee,target);
  if(!a){container.append(element('p','填入有效的待回本金，且须有当前买盘和费率。','fine'));return;}
  if(a.recovery){
    const v=a.recovery;
    container.append(element('h3','卖 '+number(v.shares)+' 份 ≈ 净回 '+number(v.net)+' U'),element('p','约占当前持仓 '+number(v.shares/shares*100)+'%，剩余 '+number(v.remaining)+' 份。','fine'));
  }else container.append(element('h3',a.best===null?'当前没有买单':'按当前买盘，暂时无法回本'),element('p','盘口内最多预计净回 '+number(a.max.net)+' U。','fine'));
  const l=element('ul',null,'recoverStats');
  for(const x of a.options){
    l.append(element('li','卖 '+Math.round(x.r*100)+'%（'+number(x.shares)+' 份） · 现约回 '+number(x.now.net)+' U'+(x.now.filled+1e-8<x.shares?'（深度不足）':'')+' · '+(x.floor===null?'不到 100¢ 无法回本':'全按至少 '+price(x.floor)+' 成交才够')));
  }
  container.append(l);
}
let running=0, expiresAt=0, checkedAt=0;
function invalidate(){running++;expiresAt=0;checkedAt=0;results.replaceChildren();status.textContent='';$('#lookup button').disabled=false;}
for(const el of [wallet,$('#coin'),$('#round')])el.addEventListener(el===wallet?'input':'change',invalidate);
$('#lookup').addEventListener('submit',async e=>{
  e.preventDefault();const rn=++running;expiresAt=0;checkedAt=0;results.replaceChildren();status.textContent='正在查询持仓和买盘…';
  const btn=$('#lookup button');btn.disabled=true;
  const addr=wallet.value.trim();try{localStorage.setItem(storage,addr)}catch{}
  try{
    const r=await fetch('/api/recover',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet:addr,symbol:$('#coin').value,period:$('#round').value}),signal:AbortSignal.timeout(10000),cache:'no-store'});const x=await r.json();
    if(rn!==running)return;if(!r.ok)throw new Error('暂时无法读取持仓，请重试。');
    if(!x.positions?.length){status.textContent=x.status;return;}
    checkedAt=Date.now();expiresAt=checkedAt+Math.max(0,x.end*1000-x.at);
    status.textContent='盘口快照 '+new Date(x.at).toLocaleTimeString('zh-CN',{hour12:false})+' · 回款已估算卖出吃单费。';
    for(const p of x.positions){
      const card=element('article',null,'card'), dir=p.side==='up'?'UP':'DOWN';
      card.append(element('h2',x.symbol+' · '+dir+' · '+number(p.size)+' 份',p.side==='up'?'upTag':'downTag'));
      if(x.eventSlug&&/^[a-z0-9-]+$/.test(x.eventSlug)){const a=element('a','打开本轮官方页面 ↗');a.href='https://polymarket.com/event/'+x.eventSlug;a.target='_blank';a.rel='noopener noreferrer';card.append(a);}
      const label=element('label','还想收回多少本金（U）');const input=element('input');input.type='number';input.step='any';input.min='.01';input.placeholder=p.cost==null?'填入待回本金':'持仓成本参考 '+number(p.cost)+' U';const k=addr+'|'+x.condition+'|'+p.side;input.value=savedGoal.get(k)||'';label.append(input);
      const msg=element('p',p.cost==null?'按实际净投入填写。如果之前已部分卖出，请减去已收回金额。':'平台成本参考 '+number(p.cost)+' U，不代表尚未收回的本金；已减仓请按实际待回填写。','fine');
      const out=element('div'), paint=()=>{if(Date.now()-checkedAt>15000){out.replaceChildren(element('p','盘口快照已过期，刷新后再算。','fine'));return;}output(out,p.size,p.bids,x.fee,Number(input.value));};
      label.className='recoverInputs';card.append(label,msg,out);results.append(card);
      input.addEventListener('input',()=>{if(savedGoal.size>40)savedGoal.clear();savedGoal.set(k,input.value);paint();});paint();
    }
  }catch(err){if(rn===running)status.textContent='持仓查询暂不可用，请重试。';}
  finally{if(rn===running)btn.disabled=false;}
});
setInterval(()=>{if(expiresAt&&(Date.now()>=expiresAt||Date.now()-checkedAt>15000)){expiresAt=0;results.querySelectorAll('article > div').forEach(d=>d.replaceChildren());status.textContent='盘口快照已过期，点「查询 / 刷新」重新估算。';}},500);
function manual(){output($('#manualOut'),Number($('#n').value),[[Number($('#p').value)/100,Number($('#n').value)]],Number($('#f').value)/100,Number($('#c').value));}
$('#manual').addEventListener('input',manual);manual();
