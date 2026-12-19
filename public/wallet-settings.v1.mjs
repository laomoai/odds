const key='odds-recovery-wallet-v1';
export const normalizeWallet=v=>typeof v==='string'&&/^0x[0-9a-f]{40}$/i.test(v.trim())?v.trim().toLowerCase():'';
export function readWallet(){try{return normalizeWallet(localStorage.getItem(key));}catch{return '';}}
export function watchWallet(update){
 document.addEventListener('odds-wallet-change',update);
 window.addEventListener('storage',e=>{if(e.key===key||e.key===null)update();});
}
export function openWalletSettings(){document.dispatchEvent(new Event('odds-open-wallet-settings'));}
export function mountWalletSettings(dialog,button){
 const input=dialog.querySelector('#settingsWalletInput'), form=input.form, clear=dialog.querySelector('#settingsWalletClear'), status=dialog.querySelector('#settingsWalletStatus');
 const sync=()=>{const value=readWallet();input.value=value;clear.hidden=!value;input.setCustomValidity('');};
 function open(focus=false){
   if(!dialog.open){sync();status.textContent='';dialog.showModal();}
   if(focus)input.focus();
 }
 function save(v){
   const last=readWallet();
   try{if(v)localStorage.setItem(key,v);else localStorage.removeItem(key);}
   catch{status.textContent='浏览器未允许保存，地址未更改。';return false;}
   sync();status.textContent=v?'地址已保存 · 尾号 '+v.slice(-6):'地址已移除。';
   if(v!==last)document.dispatchEvent(new CustomEvent('odds-wallet-change',{detail:v}));
   return true;
 }
 form.onsubmit=e=>{
   e.preventDefault();
   const v=normalizeWallet(input.value);
   if(!v){input.setCustomValidity('请输入有效的 0x 公开钱包地址。');input.reportValidity();return;}
   save(v);
 };
 clear.onclick=()=>{if(save(''))input.focus();};
 input.oninput=()=>{input.setCustomValidity('');status.textContent='';};
 button.onclick=()=>open();
 document.addEventListener('odds-open-wallet-settings',()=>open(true));
 window.addEventListener('storage',e=>{if(dialog.open&&(e.key===key||e.key===null))sync();});
}
