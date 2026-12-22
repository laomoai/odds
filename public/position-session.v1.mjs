import {userStream} from './position-stream.v1.mjs?review=1';
import {watchWallet} from './wallet-settings.v2.mjs';
const host='https://clob.polymarket.com';
const beaconSlot='0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
const beacon='0x7a18edfe055488a3128f01f563e5b479d92ffc3a';
const exchange='0xe3333700ca9d93003f00f0f71f8515005f6c00aa';
class Halt extends Error {}
function check(ok,message){if(!ok)throw new Halt(message)}
const stages={
  '/api/geoblock':'地区检查','/api/recover':'持仓刷新','/auth/derive-api-key':'交易认证',
  '/data/orders':'挂单查询','/data/wallet-open-orders':'钱包挂单查询','/balance-allowance':'余额与授权查询'
};
async function read(url,options={}){
  const stage=stages[new URL(url,host).pathname]??'交易检查';
  let res;
  try{
    res=await fetch(url,{cache:'no-store',redirect:'error',credentials:'omit',
      signal:AbortSignal.timeout(6500),...options});
  }catch(e){
    throw new Halt(stage+(e?.name==='TimeoutError'?'超时':'网络异常')+'，未提交。');
  }
  if(!res.ok)throw Object.assign(new Halt(stage+'失败（HTTP '+res.status+'），未提交。'),{status:res.status});
  try{return await res.json()}catch{throw new Halt(stage+'返回异常，未提交。')}
}
async function verifyWallet({provider,owner,wallet},initial){
  const rpc=(method,params=[])=>provider.request({method,params});
  const [chain,accounts]=await Promise.all([rpc('eth_chainId'),rpc('eth_accounts')]);
  check(Number(chain)===137,'请在钱包切到 Polygon 主网。');
  check(accounts[0]?.toLowerCase()===owner,'钱包账号已切换，请重新连接。');
  if(!initial)return;
  const [slot,result]=await Promise.all([
    rpc('eth_getStorageAt',[wallet,beaconSlot,'latest']),
    rpc('eth_call',[{to:wallet,data:'0x8da5cb5b'},'latest'])
  ]);
  const address=value=>/^0x0{24}[0-9a-f]{40}$/i.test(value)?'0x'+value.slice(-40).toLowerCase():'';
  check(address(slot)===beacon&&address(result)===owner,'仅支持本人控制的 Polymarket Deposit Wallet。');
}
export {host,exchange,Halt,check,read,verifyWallet};

// One page, one verified account. Never persist credentials or sign orders here.
export function mountSession(button,getWallet,notify,refresh){
  let active=null,pending=null,epoch=0,stop=null,removeListeners=null;
  const status=text=>{
    button.textContent=text;
    button.setAttribute('aria-pressed',String(!!active));
    button.title=active?'关闭实时持仓并清除本页交易凭证':'签名认证一次，实时同步成交。每笔挂卖仍需单独签名。';
  };
  function reset(){
    epoch++;active=null;pending=null;
    stop?.();stop=null;
    removeListeners?.();removeListeners=null;
    status('实时持仓');
  }
  function invalid(){
    reset();notify('实时认证已失效，已恢复定时查询。',false);
  }
  watchWallet(reset);
  window.addEventListener('pagehide',reset);
  document.addEventListener('odds-wallet-detached',reset);
  function authorize(c,guard){
    const generation=epoch;
    const current=()=>{
      const w=getWallet();
      return epoch===generation&&w?.owner===c.owner&&w.wallet===c.wallet&&w.provider===c.provider;
    };
    const assertCurrent=()=>check(current(),'钱包连接已变化，请重新认证。');
    assertCurrent();
    if(active){
      check(active.connection.wallet===c.wallet&&active.connection.owner===c.owner&&
        active.connection.provider===c.provider,'钱包已变化，请先关闭实时持仓。');
      return active;
    }
    if(pending)return pending;
    const {provider,owner,wallet}=c;
    const events=['accountsChanged','disconnect','chainChanged'];
    removeListeners=()=>{for(const name of events)provider.removeListener?.(name,reset)};
    for(const name of events)provider.on?.(name,reset);
    status('认证中');
    pending=(async()=>{
      const {tradingSdk}=await import('./order-sdk.v1.mjs');
      assertCurrent();guard();
      const sdk=tradingSdk(provider,owner,wallet);
      notify('请在钱包签名认证 Polymarket（不转账）',true);
      const headers=await sdk.authenticate();
      assertCurrent();guard();
      const {apiKey,secret,passphrase}=await read(host+'/auth/derive-api-key',{headers});
      check(apiKey&&secret&&passphrase,'缺少交易凭证，未提交。');
      await verifyWallet(c,false);
      assertCurrent();guard();
      active={connection:c,sdk,creds:{key:apiKey,secret,passphrase}};
      status('连接中');
      stop=userStream(active.creds,{current,status,refresh,invalid,onOrder:e=>{
        void import('./review-journal.v1.mjs').then(m=>m.observe(wallet,e)).catch(()=>{});
      }});
      return active;
    })().finally(()=>{
      if(epoch!==generation)return;
      pending=null;
      if(!active)reset();
    });
    return pending;
  }
  button.onclick=async()=>{
    if(active||pending)return reset();
    const c=getWallet(),generation=epoch;
    if(!c)return notify('请先连接并验证浏览器钱包。',false);
    button.disabled=true;
    try{
      await verifyWallet(c,true);
      if(generation===epoch)await authorize(c,()=>{});
    }catch(e){
      notify(e instanceof Halt?e.message:'实时认证已取消或失败，保留定时查询。',false);
    }finally{button.disabled=false}
  };
  status('实时持仓');
  return {authorize,reset,generation:()=>epoch};
}
