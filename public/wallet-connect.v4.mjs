import { normalizeWallet,readWallet } from './wallet-settings.v2.mjs';
const addressKey='odds-recovery-wallet-v1', linkKey='odds-wallet-link-v1';
const readLink=()=>{try{return JSON.parse(localStorage.getItem(linkKey))??null}catch{return null}};
const elem=(tag,cls,txt)=>{const e=document.createElement(tag);e.className=cls;if(txt)e.textContent=txt;return e};
const tail=x=>x?'…'+x.slice(-6):'—';
const safeIcon=x=>typeof x==='string'&&x.length<65536&&/^data:image\/(?:svg\+xml|png|webp|jpeg|gif)(?:;[a-z\d=+\-]+)*,/i.test(x)?x:null;

export function mountWalletConnect(dialog,shortcut){
 const get=id=>dialog.querySelector('#'+id), options=get('walletOptions'), account=get('walletAccount'),
 status=get('walletDialogStatus'), picker=get('walletPicker'), noProvider=get('walletNoProvider'), alternate=get('walletActions'),
 choose=get('walletChoose'), retry=get('walletRetry'), disconnect=get('walletDisconnect'), copy=get('walletCopy'),
 walletButton=shortcut;
 const providers=new Map();let current=null, pending=null, seq=0, ctrl=null, state='idle', message='', choosing=false, restoreTried=false, storageError=false;
 function register(id,name,provider,tag,icon){
  if(typeof provider?.request!=='function'||providers.size>=16||providers.has(id)||[...providers.values()].some(r=>r.provider===provider))return;
  providers.set(id,{id,name:String(name||'浏览器钱包').slice(0,55),provider,tag:String(tag||'').slice(0,96),icon:safeIcon(icon)});
  paint();
 }
 function publish(value='',meta=null){
  const last=readWallet();
  try{
   if(value){localStorage.setItem(linkKey,JSON.stringify(meta));localStorage.setItem(addressKey,value)}
   else{localStorage.removeItem(addressKey);localStorage.removeItem(linkKey)}
  }catch{storageError=true;try{localStorage.removeItem(addressKey)}catch{}return false}
  if(last!==value)document.dispatchEvent(new CustomEvent('odds-wallet-change',{detail:value}));
  return true;
 }
 function cancel(){seq++;pending=null;ctrl?.abort();ctrl=null}
 function detach(){
  if(!current)return;const c=current;current=null;
  document.dispatchEvent(new Event('odds-wallet-detached'));
  try{c.row.provider.removeListener?.('accountsChanged',c.onAccounts);c.row.provider.removeListener?.('disconnect',c.onDisconnect)}catch{}
 }
 function attach(row,signer){
  detach();
  const c={row,signer,onAccounts:null,onDisconnect:null};
  c.onAccounts=async xs=>{
   if(current!==c)return;const next=normalizeWallet(xs?.[0]);
   if(next===c.signer)return;
   cancel();const cleared=publish();
   if(!cleared){detach();set('error','浏览器不允许更新地址。请检查存储权限后再连接。');return}
   if(!next){detach();set('idle','钱包已断开。');return}
   c.signer=next;await resolve(c);
  };
  c.onDisconnect=()=>{if(current!==c)return;cancel();publish();detach();set('idle','钱包连接已断开。');};
  current=c;
  try{row.provider.on?.('accountsChanged',c.onAccounts);row.provider.on?.('disconnect',c.onDisconnect)}catch{}
  return c;
 }
 function paint(){
  const wallet=readWallet(), valid=state==='ready'&&Boolean(wallet)&&Boolean(current);
  walletButton.dataset.wallet=String(valid);walletButton.dataset.walletState=valid?'connected':wallet?'saved':state;
  walletButton.title=valid?'钱包 · '+tail(wallet):wallet?'查看已保存地址 · '+tail(wallet):'连接钱包';
  walletButton.setAttribute('aria-label',walletButton.title);
  const displayAccount=!choosing&&(valid||!!wallet||!!current);
  get('walletDialogTitle').textContent=displayAccount?'钱包账户':'连接钱包';
  account.hidden=!displayAccount;picker.hidden=displayAccount;
  alternate.hidden=!displayAccount;
  const meta=readLink();get('walletSigner').textContent=tail(current?.signer||normalizeWallet(meta?.signer));
  get('walletTrading').textContent=wallet?tail(wallet):state==='mapping'?'识别中…':'未识别';
  get('walletConnectionStatus').textContent=valid?'已连接 · '+current.row.name:wallet?'已保存地址 · 未验证当前扩展':state==='mapping'?'已连接扩展 · 正在识别':'扩展已连接 · 尚无交易地址';
  status.textContent=message;
  status.dataset.state=state;
  retry.hidden=!(current&&state==='error'&&!choosing);
  copy.hidden=!wallet;
  if(picker.hidden)return;
  const mode=state==='authorizing'||state==='mapping';
  const key=[mode,...providers.keys()].join('|');
  if(options.dataset.rows!==key){
   options.dataset.rows=key; options.replaceChildren();
   for(const row of providers.values()){
    const b=elem('button','walletProviderRow');b.type='button';b.disabled=mode;
    const badge=row.icon?elem('img','walletProviderIcon'):elem('span','walletProviderIcon walletProviderFallback','◇');
    if(row.icon){badge.src=row.icon;badge.alt='';badge.addEventListener('error',()=>badge.remove(),{once:true})}else badge.setAttribute('aria-hidden','true');
    b.append(badge,elem('strong','walletProviderName',row.name),elem('span','walletProviderEnd','›'));b.onclick=()=>void connect(row);options.append(b);
   }
  }
  noProvider.hidden=providers.size!==0;
  const confirm=get('walletReconnectConfirm');
  const back=get('walletReconnectBack');
  confirm.hidden=back.hidden=!pending;
  if(pending)confirm.textContent='连接 '+tail(pending.signer);
 }
 function set(next,detail=''){state=next;message=detail;paint()}
 function discover(){
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  try{
   const injected=window.ethereum;
   if(!providers.size)for(const [i,p] of (Array.isArray(injected?.providers)?injected.providers:[injected]).filter(Boolean).entries()){
    const type=p.isRabby?'rabby':p.isMetaMask?'metamask':p.isCoinbaseWallet?'coinbase':'injected';
    register('legacy-'+i,{rabby:'Rabby',metamask:'MetaMask',coinbase:'Coinbase Wallet',injected:'浏览器钱包 '+(i+1)}[type],p,'legacy-'+type);
   }
  }catch{}
 }
 window.addEventListener('eip6963:announceProvider',e=>{try{
  const {info,provider}=e.detail??{};
  if(typeof info?.uuid==='string'&&typeof info.name==='string'&&typeof info.rdns==='string')register(info.uuid.slice(0,100),info.name,provider,info.rdns,info.icon);
 }catch{}});
 function open(){
  choosing=false;discover();paint();
  if(!dialog.open)dialog.showModal();
 }
 async function resolve(c){
  cancel();const n=seq, signer=c.signer, a=new AbortController();ctrl=a;choosing=false;
  set('mapping','正在识别 Polymarket 交易地址…');
  const alarm=setTimeout(()=>a.abort(),10000);
  try{
   const res=await fetch('/api/wallet-resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet:signer}),signal:a.signal});
   if(n!==seq||current!==c||c.signer!==signer)return;
   if(res.status===404)throw Error('未找到这个地址的 Polymarket 交易账户。请在 Polymarket 核对交易地址，并确认扩展里选的是对应账号。');
   if(res.status===429)throw Error('地址服务暂时限流，请稍后重试。');
   if(!res.ok)throw Error('地址服务暂不可用，请重试。');
   const j=await res.json(),wallet=normalizeWallet(j?.wallet);
   if(!wallet||normalizeWallet(j?.signer)!==signer)throw Error('未能核实 Polymarket 交易地址，请重试。');
   const accounts=await c.row.provider.request({method:'eth_accounts'});
   if(n!==seq||current!==c||c.signer!==signer)return;
   if(normalizeWallet(accounts?.[0])!==signer){detach();set('idle','钱包账号已改变，请重新选择钱包账号。');return;}
   if(!publish(wallet,{signer,tag:c.row.tag,name:c.row.name}))throw Error('浏览器未允许保存地址，请检查存储权限。');
   set('ready'); if(dialog.open)dialog.close();
  }catch(err){
   if(n!==seq||current!==c)return;
   set('error',a.signal.aborted?'地址识别超时，请重试。':typeof err.message==='string'&&/^(未|地址|浏览器)/.test(err.message)?err.message:'暂未识别到交易地址，请重试。');
  }finally{clearTimeout(alarm);if(ctrl===a)ctrl=null;}
 }
 async function connect(row){
  if(state==='authorizing'||state==='mapping')return;
  cancel();const n=seq;
  set('authorizing','正在检查钱包连接权限…');
  try{
   // Previously granted wallet permissions can return immediately, without showing a wallet prompt.
   let existing=null;
   try{const xs=await row.provider.request({method:'eth_accounts'});if(Array.isArray(xs))existing=xs}catch{}
   if(n!==seq)return;
   set('authorizing','如钱包弹出授权，请在扩展里批准连接。');
   const signer=normalizeWallet((await row.provider.request({method:'eth_requestAccounts'}))?.[0]);
   if(n!==seq)return;
   if(!signer)throw Error('没有取得钱包地址');
   if(existing===null||existing.length>0){
    pending={row,signer};
    set('idle','此扩展已授权 Odds。确认连接这个账号，或先在扩展里切换账号后重新选择。');
    return;
   }
   await bind(row,signer);
  }catch(e){
   if(n!==seq)return;
   set('idle',e?.code===4001?'连接已取消。':e?.code===-32002?'钱包里已有一个连接请求，请打开扩展处理。':'未能连接钱包，请解锁扩展后重试。');
  }
 }
 async function bind(row,signer){
  if(!publish()){set('error','浏览器未允许更新地址。请检查存储权限。');return;}
  await resolve(attach(row,signer));
 }
 get('walletReconnectConfirm').onclick=()=>{
  if(!pending)return;
  const {row,signer}=pending;
  pending=null;
  void bind(row,signer);
 };
 get('walletReconnectBack').onclick=()=>{cancel();set('idle');};
 choose.onclick=()=>{
  cancel();detach();restoreTried=true;choosing=true;
  if(!publish()){set('error','浏览器未允许移除旧地址，请清理此站点的存储后重试。');return;}
  set('idle','已断开旧钱包。请选择要连接的钱包。');discover();
 };
 retry.onclick=()=>{if(current)void resolve(current)};
 disconnect.onclick=()=>{cancel();detach();choosing=false;publish();set('idle',storageError?'浏览器未允许移除地址，请清理此站点的存储。':'已断开 Odds 的只读连接。');};
 copy.onclick=async()=>{const w=readWallet();if(!w)return;try{await navigator.clipboard.writeText(w);message='已复制 Polymarket 交易地址。';}catch{message='浏览器未允许复制，可在扩展或 Polymarket 查看。';}paint();};
 walletButton.onclick=open;
 document.addEventListener('odds-open-wallet-settings',open);
 dialog.addEventListener('close',()=>{
  choosing=false;
  if(pending||state==='authorizing'||state==='mapping'){cancel();detach();set('idle');}
  else paint();
 });
 window.addEventListener('storage',event=>{
  if(event.key!==addressKey&&event.key!==null)return;
  if(current&&state==='ready'&&(!readWallet()||readLink()?.signer!==current.signer)){cancel();detach();set('idle');}else paint();
 });
 // A saved public address remains read-only until its extension account is verified.
 async function restore(){
  discover();const saved=readLink(), w=readWallet();
  if(!w||!saved?.tag||!normalizeWallet(saved.signer)||restoreTried||state!=='idle')return;
  const matches=[...providers.values()].filter(r=>r.tag===saved.tag||(/^legacy-\d+$/.test(saved.tag)&&providers.size===1));
  if(matches.length!==1)return;
  restoreTried=true;const n=seq;
  try{
   const row=matches[0], signer=normalizeWallet((await row.provider.request({method:'eth_accounts'}))?.[0]);
   if(n!==seq||current||readWallet()!==w)return;
   if(signer===saved.signer){attach(row,signer);set('ready');}
   else if(signer){publish();detach();set('idle','扩展已切换账号，请重新连接。');}
  }catch{}
 }
 setTimeout(restore,250);setTimeout(restore,1250);paint();
 return ()=>state==='ready'&&current&&readLink()?.signer===current.signer
   ? {provider:current.row.provider,owner:current.signer,wallet:readWallet()} : null;
}

