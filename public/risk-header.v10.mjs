import {readWallet,openWalletSettings,watchWallet} from './wallet-settings.v2.mjs';
import {riskDefaults,validRisk,measureRange,assessRisk} from './risk-math.v1.mjs';
const configKey='odds-risk-prefs-v1', manualKey='odds-risk-manual-global-v1', cacheKey='odds-risk-history-wallet-v2';
const validAddress=s=>typeof s==='string'&&/^0x[0-9a-f]{40}$/i.test(s);
const paths={
  plain:'M3 12h4l3-6 4 12 3-6h4',
  light:'M4 15h4v4H4z M10 11h4v8h-4z M16 6h4v13h-4z M3 21h18',
  watch:'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Zm10 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  half:'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 0v18',
  pause:'M8 5v14m8-14v14'
};
const dollars=x=>'$'+x.toLocaleString('en-US',{maximumFractionDigits:0});
const time=x=>new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai',hourCycle:'h23'}).format(x);
const read=k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}};
const put=(k,v)=>{try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));}catch{}};
const set=(e,v)=>{if(e.textContent!==v)e.textContent=v;};
export function mountRiskHeader(getChart){
  const by=id=>document.getElementById(id);
  const root=by('riskHeader'), badge=by('riskBadge'), dialog=by('riskDialog'), fields=by('riskFields');
  const label=by('riskAction'), reasons=by('riskReasons'), icon=by('riskIconPath'), status=by('riskSync');
  const list=by('riskRounds'), more=by('riskDetails'), override=by('riskManual'), overrideClear=by('riskManualClear'), goWallet=by('riskWallet');
  let cfg=read(configKey);
  if(!validRisk(cfg))cfg=structuredClone(riskDefaults);
  cfg={...cfg,unit:'pct'};
  let selected='', wallet='', snap=null, data=null, waveTask=null, historyBusy=null, nextHistory=0, nextWave=0, manual=null;
  let audio=null, lastGrade='plain', syncFailed=false;
  function ping(){
    if(!audio||audio.state!=='running')return;
    const a=audio.createOscillator(),g=audio.createGain(), t=audio.currentTime;
    a.frequency.value=660;g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.001,t+.16);
    a.connect(g).connect(audio.destination);a.start(t);a.stop(t+.17);
  }
  function paint(){
    if(!selected)return;
    const now=Date.now(), range=measureRange(snap,cfg.minutes,now);
    const cached=data&&now-data.at<900000?data:null;
    const fresh=cached&&!syncFailed&&now-cached.at<105000?cached:null;
    const count=manual?.count??fresh?.streak??null;
    const signal=assessRisk(range,count,cfg);
    const wave=selected+' · '+cfg.minutes+' 分钟波幅 '+(range?range.pct.toFixed(2)+'%':waveTask?'计算中':'暂未取得') ;
    const n=count!==null?'全局连亏 '+(manual?'':fresh?.bounded?'≥':'')+count+' 场'+(manual?'（手动）':''):cached?.streak!=null?'上次全局连亏 '+(cached.bounded?'≥':'')+cached.streak+' 场':'全局连亏 —';
    badge.dataset.grade=signal.grade;
    icon.setAttribute('d',paths[signal.grade]);
    set(label,signal.label||(range?'波幅正常':'波幅待确认'));
    set(reasons,n);
    set(by('riskAmplitudeLabel'),cfg.minutes+' 分钟波幅');
    set(by('riskAmplitudeValue'),range?range.pct.toFixed(2)+'%':'—');
    badge.title=wave+' · '+n+' · 点击查看提醒设置';
    if(signal.grade!==lastGrade&&signal.grade!=='plain'&&cfg.sound)ping();
    lastGrade=signal.grade;
    if(!dialog.open)return;
    goWallet.hidden=Boolean(wallet);
    override.disabled=overrideClear.disabled=!wallet;
    const sync=wallet?(fresh?('最近同步 '+time(fresh.at)+'（北京时间）'+(fresh.pending?' · 有待结算场次':'')+
      (!fresh.rounds.length?' · 尚无可确认场次':fresh.streak===null?' · 连亏暂不可确认':'')+
      (fresh.days<1?' · 本次已核对最近 6 小时':' · 本次已核对最近 '+fresh.days+' 天')):
      cached?'历史同步延迟 · 显示 '+time(cached.at)+' 的记录，旧数据不触发提醒。':
      historyBusy?'正在读取钱包场次…':'钱包历史暂不可用，稍后自动重试。'):'先用右上角钱包入口连接浏览器钱包。';
    set(status,sync+(manual?' 当前显示手动值。':''));
    // Change the history list only when the snapshot changes, so keyboard focus stays put.
    if(list.snapshot!==cached){
      list.snapshot=cached;list.replaceChildren();
      for(const row of cached?.rounds?.slice(0,8)??[]){
        const li=document.createElement('li'), n=document.createElement('span'),p=document.createElement('strong');
        n.textContent=time(row.at??row.end)+' · '+(row.title||[row.symbol,row.period].filter(Boolean).join(' '));p.textContent=(row.pnl>0?'+':'')+row.pnl.toFixed(4)+' U';
        li.append(n,p);list.append(li);
      }
      more.hidden=!list.children.length;
    }
  }
  function setWallet(value){
    const newWallet=validAddress(value)?value.toLowerCase():'';
    if(wallet===newWallet)return;
    historyBusy?.abort();historyBusy=null;wallet=newWallet;nextHistory=0;
    const previous=read(cacheKey);
    data=wallet&&previous?.wallet===wallet&&previous.value?.source==='polymarket-wallet-v1'&&
      Array.isArray(previous.value.rounds)&&Number.isFinite(previous.value.at)&&Date.now()-previous.value.at<900000?previous.value:null;
    syncFailed=Boolean(data);
    if(!wallet||previous&&previous.wallet!==wallet)put(cacheKey,null);
    const row=read(manualKey);
    manual=wallet&&row?.wallet===wallet&&Number.isInteger(row.count)&&row.count>=0&&row.count<=99?row:null;
    override.value=manual?String(manual.count):'';
    paint();tick();
  }
  function checkStored(){setWallet(readWallet());}
  function tick(){
    if(!selected||document.hidden)return;
    const now=Date.now();paint();
    if(!waveTask&&now>=nextWave){
      const ctl=new AbortController(), symbol=selected;waveTask=ctl;nextWave=(Math.floor(now/60000)+1)*60000+1700;paint();
      getChart(symbol,'1m')
        .then(async ({data:j,response:r})=>{
          if(waveTask!==ctl||ctl.signal.aborted)return;
          if(r?.status===429){
            const raw=r.headers.get('Retry-After'), ms=raw?(/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-Date.now()):NaN;
            nextWave=Date.now()+Math.max(6500,Number.isFinite(ms)?ms:0);return;
          }
          if(j?.symbol!==symbol||!measureRange(j,cfg.minutes,Date.now()))throw Error();
          snap=j;
        })
        .catch(()=>{if(waveTask===ctl)nextWave=Math.min(nextWave,Date.now()+6500);})
        .finally(()=>{if(waveTask===ctl){waveTask=null;paint();}});
    }
    if(!wallet||historyBusy||now<nextHistory)return;
    const ctl=new AbortController();historyBusy=ctl;nextHistory=now+60000;
    fetch('/api/wallet-risk',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet}),
      cache:'no-store',signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(18000)])})
      .then(async r=>{
        if(r.status===429)nextHistory=Date.now()+120000;
        const j=await r.json();
        if(ctl.signal.aborted)return;
        if(!r.ok||j.source!=='polymarket-wallet-v1'||!Number.isFinite(j.at)||!Array.isArray(j.rounds)||
          !(j.streak===null||Number.isInteger(j.streak)&&j.streak>=0))throw Error();
        if(!j.fresh||!j.complete){syncFailed=true;if(j.rounds.length&&!data)data=j;return;}
        data=j;syncFailed=false;
        put(cacheKey,{wallet,value:{...j,rounds:j.rounds.slice(0,8)}});
      }).catch(()=>{if(!ctl.signal.aborted)syncFailed=true;})
      .finally(()=>{if(historyBusy===ctl)historyBusy=null;paint();});
  }
  function loadFields(){
    for(const n of ['minutes','unit','warn','pause','sound']){
      const f=fields.elements[n];if(n==='sound')f.checked=cfg[n];else f.value=cfg[n];
    }
    for(const k of ['usd','pct'])cfg[k].forEach((v,i)=>{fields.elements[k+i].value=v;});
    changeMode();
    override.value=manual?String(manual.count):'';
    fields.elements.pct0.setCustomValidity('');fields.elements.usd0.setCustomValidity('');fields.elements.pause.setCustomValidity('');
  }
  function changeMode(){
    for(const k of ['pct','usd']){
      const visible=fields.elements.unit.value===k;
      by('risk_'+k).hidden=!visible;
      for(let i=0;i<3;i++)fields.elements[k+i].disabled=!visible;
    }
  }
  fields.elements.unit.onchange=changeMode;
  fields.oninput=()=>{for(const k of ['pct0','usd0','pause'])fields.elements[k].setCustomValidity('');};
  fields.onsubmit=e=>{
    e.preventDefault();const f=fields.elements;
    const c={minutes:+f.minutes.value,unit:f.unit.value,warn:+f.warn.value,pause:+f.pause.value,sound:f.sound.checked};
    for(const k of ['pct','usd'])c[k]=[0,1,2].map(i=>+f[k+i].value);
    if(!validRisk(c)){
      const target=c.pause<=c.warn?f.pause:f[c.unit+'0'];
      target.setCustomValidity(c.pause<=c.warn?'暂停的场次必须大于减半的场次。':'三个波幅阈值必须由大到小。');target.reportValidity();return;
    }
    cfg=c;put(configKey,cfg);nextWave=0;
    if(cfg.sound){try{audio??=new AudioContext();audio.resume().catch(()=>{});}catch{}}
    dialog.close();paint();
  };
  by('riskManualForm').onsubmit=e=>{
    e.preventDefault();if(!wallet||!override.value)return;
    const n=Number(override.value);
    if(!Number.isInteger(n)||n<0||n>99)return;
    manual={wallet,count:n};put(manualKey,manual);paint();
  };
  overrideClear.onclick=()=>{manual=null;put(manualKey,null);override.value='';paint();};
  goWallet.onclick=()=>{dialog.close();openWalletSettings();};
  badge.onclick=()=>{loadFields();dialog.showModal();paint();};
  dialog.addEventListener('close',()=>{if(!root.hidden&&!by('settings').open)badge.focus();});
  watchWallet(checkStored);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkStored();tick();}});
  setInterval(tick,3500);checkStored();
  return {select(key){const next=(key||'').split(':')[0];if(next===selected)return;waveTask?.abort();waveTask=null;snap=null;nextWave=0;selected=next;root.hidden=!next;if(!next){if(dialog.open)dialog.close();lastGrade='plain';}else{tick();}}};
}
