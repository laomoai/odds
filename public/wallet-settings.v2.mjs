const key='odds-recovery-wallet-v1', bindingKey='odds-wallet-link-v1';
export const normalizeWallet=v=>typeof v==='string'&&/^0x[0-9a-f]{40}$/i.test(v.trim())?v.trim().toLowerCase():'';
export function readWallet(){try{return normalizeWallet(localStorage.getItem(key));}catch{return '';}}
function link(){try{return JSON.parse(localStorage.getItem(bindingKey))??null;}catch{return null;}}
export function watchWallet(update){
 document.addEventListener('odds-wallet-change',update);
 window.addEventListener('storage',e=>{if(e.key===key||e.key===null)update();});
}
export function openWalletSettings(){document.dispatchEvent(new Event('odds-open-wallet-settings'));}
export function mountWalletSettings(dialog,button){
 const menu=dialog.querySelector('#walletProvider'), connect=dialog.querySelector('#walletConnect'), confirm=dialog.querySelector('#walletConfirm'), clear=dialog.querySelector('#settingsWalletClear'), status=dialog.querySelector('#settingsWalletStatus');
 const rows=new Map();
 let current=null, proposed=null, epoch=0,pending=false;
 function add(id,name,provider,tag){
  if(rows.has(id)||!provider||typeof provider.request!=='function')return;
  if([...rows.values()].some(x=>x.provider===provider))return;
  if(rows.size>=12)return;
  rows.set(id,{provider,tag});menu.add(new Option(typeof name==='string'?name.slice(0,64):'浏览器钱包',id));
  if(!menu.value)menu.value=id;
 }
 window.addEventListener('eip6963:announceProvider',e=>{
   const {info,provider}=e.detail??{};
   if(typeof info?.uuid==='string'&&typeof info.rdns==='string')add(info.uuid,info.name,provider,info.rdns.slice(0,80));
 });
 window.dispatchEvent(new Event('eip6963:requestProvider'));
 function discover(){
   window.dispatchEvent(new Event('eip6963:requestProvider'));
   try{
    const eth=window.ethereum, list=Array.isArray(eth?.providers)?eth.providers:[eth];
    if(!rows.size)list.filter(Boolean).slice(0,8).forEach((provider,i)=>add('legacy-'+i,provider.isMetaMask?'MetaMask':provider.isRabby?'Rabby':'浏览器钱包 '+(i+1),provider,'legacy-'+i));
   }catch{}
 }
 const sync=()=>{
  const value=readWallet();clear.hidden=!value;confirm.hidden=!proposed;
  const output=dialog.querySelector('#walletCurrent');
  output.textContent=value?'当前交易地址 · …'+value.slice(-6):'尚未设置交易地址';
  menu.hidden=rows.size<2;
 };
 function open(focus=false){
   discover(); if(!dialog.open){proposed=null;sync();status.textContent='';dialog.showModal();}
   if(focus)connect.focus();
 }
 function save(v,meta){
   const last=readWallet();
   try{
    if(v){localStorage.setItem(key,v);localStorage.setItem(bindingKey,JSON.stringify(meta));}
    else{localStorage.removeItem(bindingKey);localStorage.removeItem(key);}
   }catch{status.textContent='浏览器未允许保存，请检查存储设置。';return false;}
   sync();if(v!==last)document.dispatchEvent(new CustomEvent('odds-wallet-change',{detail:v}));
   return true;
 }
 function attach(row,signer){
   if(current?.provider===row.provider&&current?.signer===signer)return;
   detach();
   const provider=row.provider;
   const onAccounts=value=>{
    if(normalizeWallet(value?.[0])===signer)return;
    epoch++;proposed=null;
    if(link()?.signer===signer)save('',null);sync();
    status.textContent='钱包账号已切换或断开，请重新连接并确认交易地址。';
    detach();
   };
   const onDisconnect=()=>onAccounts([]);
   current={provider,signer,onAccounts,onDisconnect};
   try{provider.on?.('accountsChanged',onAccounts);provider.on?.('disconnect',onDisconnect);}catch{}
 }
 function detach(){
   if(!current)return;
   const x=current;current=null;
   try{x.provider.removeListener?.('accountsChanged',x.onAccounts);x.provider.removeListener?.('disconnect',x.onDisconnect);}catch{}
 }
 connect.onclick=async()=>{
   discover(); sync();
   const row=rows.get(menu.value);
   if(!row){status.textContent='没有检测到浏览器钱包插件。请在装有钱包的浏览器，或钱包 App 内置浏览器打开。';return;}
   if(pending)return;const turn=++epoch;pending=true;connect.disabled=true;proposed=null;sync();
   status.textContent='请在插件中允许读取账号地址。';
   try{
    const signer=normalizeWallet((await row.provider.request({method:'eth_requestAccounts'}))?.[0]);
    if(!signer)throw Error('没有取得钱包地址');
    attach(row,signer);
    status.textContent='正在核对 Polymarket 交易钱包…';
    const res=await fetch('/api/wallet-resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet:signer}),signal:AbortSignal.timeout(9000)});
    const j=await res.json();if(turn!==epoch||!dialog.open)return;
    const wallet=normalizeWallet(j?.wallet);
    if(!res.ok||!wallet||j?.signer!==signer)throw Error(res.status===404?'没有找到这个签名地址的 Polymarket 交易钱包。':'暂未核实到交易钱包，请重试。');
    proposed={wallet,signer,row};
    status.textContent='插件地址 …'+signer.slice(-6)+' → 交易钱包 …'+wallet.slice(-6)+'。确认后用于持仓、复盘和连亏。';
    sync();confirm.focus();
   }catch(e){if(turn===epoch)status.textContent=e?.code===4001?'你取消了连接，原地址未改。':e?.message==='没有取得钱包地址'||(typeof e?.message==='string'&&/^(没|暂)/.test(e.message))?e.message:'连接未完成，原地址未改。';}
   finally{pending=false;connect.disabled=false;}
 };
 confirm.onclick=async()=>{
   const next=proposed;if(!next)return;
   confirm.disabled=true;
   try{
    const accounts=await next.row.provider.request({method:'eth_accounts'});
    if(proposed!==next||!dialog.open)return;
    if(normalizeWallet(accounts?.[0])!==next.signer){proposed=null;sync();status.textContent='钱包账号已改变，请重新连接。';return;}
    if(save(next.wallet,{signer:next.signer,tag:next.row.tag})){
     attach(next.row,next.signer);proposed=null;sync();status.textContent='已确认交易钱包 …'+next.wallet.slice(-6)+'。未请求签名或交易权限。';connect.focus();
    }
   }catch{status.textContent='无法再次核对插件账户，请重新连接。';}
   finally{confirm.disabled=false;}
 };
 menu.onchange=()=>{epoch++;proposed=null;sync();status.textContent='';};
 clear.onclick=()=>{epoch++;proposed=null;detach();if(save('',null)){status.textContent='已在 Odds 移除地址。';connect.focus();}};
 dialog.addEventListener('close',()=>{epoch++;proposed=null;sync();});
 button.onclick=()=>open();
 document.addEventListener('odds-open-wallet-settings',()=>open(true));
 watchWallet(sync);
 // Previously confirmed addresses can keep serving read-only views, with no automatic prompt.
 // If the extension remembers the permission, validate account changes after reload.
 function restore(){
  discover();const b=link();if(!b?.signer||!b?.tag||current)return;
  const row=[...rows.values()].find(x=>x.tag===b.tag);if(!row)return;
  row.provider.request({method:'eth_accounts'}).then(addresses=>{
   if(normalizeWallet(addresses?.[0])===b.signer&&!current&&link()?.signer===b.signer)attach(row,b.signer);
   else if(Array.isArray(addresses)&&addresses.length&&link()?.signer===b.signer){
    save('',null);status.textContent='插件已切换账号，请重新连接。';
   }
  }).catch(()=>{});
 }
 setTimeout(restore,600);
 sync();
}

