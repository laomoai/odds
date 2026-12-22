import {symbolsFor} from './market-scope.v1.mjs';
import {limitQuote} from './workspace-math.v2.mjs';

import {host,exchange,Halt,check,read,verifyWallet} from './position-session.v1.mjs?orders=4';
async function fresh(t){
  const {wallet,symbol,period}=t;
  const x=await read('/api/recover',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({wallet,symbol,period})});
  const p=x.positions?.find(p=>p.side===t.side);
  check(x.condition===t.condition&&x.end===t.end&&x.symbol===symbol&&x.fee===t.fee&&
    p?.asset===t.asset&&p.size===t.size&&p.minOrder===t.minOrder&&p.tick===t.tick&&
    (t.manual?p.principal?.amount===null&&p.principal.reason!=='pending':p.principal?.amount===t.goal),
    '场次、持仓或本金有变化，请刷新后核对。');
}
// Both endpoints require the same condition/asset pair. Their cursor protocols
// differ. Fail closed on an incomplete snapshot rather than approving a partial view.
function verifyPage(page,end,t){
  check(Array.isArray(page?.data)&&page.next_cursor===end,'挂单列表不完整，请到官网核对。');
  for(const order of page.data){
    check(order?.market===t.condition&&order.asset_id===t.asset&&
      order.maker_address?.toLowerCase()===t.wallet,'挂单归属不一致，未提交。');
    check(order.side==='BUY','已有卖单或挂单方向未核实，请到官网核对。');
  }
}
async function available(t,shares,sdk,creds){
  const get=async(path,query)=>read(host+path+'?'+new URLSearchParams(query),
    {headers:await sdk.headers(creds,'GET',path)});
  const filter={market:t.condition,asset_id:t.asset};
  const [page,allSigners,balance]=await Promise.all([
    get('/data/orders',filter),
    get('/data/wallet-open-orders',filter),
    get('/balance-allowance',{asset_type:'CONDITIONAL-V2',token_id:t.asset,signature_type:'3'})
  ]);
  verifyPage(page,'LTE=',t);
  verifyPage(allSigners,'',t);
  const units=Math.round(t.size*1e6);
  check(Number.isSafeInteger(units)&&String(units)===balance?.balance,'交易所余额与持仓不一致，请等同步。');
  const allowance=Object.entries(balance.allowances??{}).find(([k])=>k.toLowerCase()===exchange)?.[1];
  check(typeof allowance==='string'&&/^\d{1,78}$/.test(allowance)&&
    BigInt(allowance)>=BigInt(Math.round(shares*1e6)),'卖出授权不足或未核实，请在官网核对。');
}
async function send(t,quote,connection,guard,notify,key,session){
  const [geo]=await Promise.all([
    read('https://polymarket.com/api/geoblock'),verifyWallet(connection,true),fresh(t)
  ]);
  check(geo.blocked===false,'当前地区不可交易或未能核实。');
  guard();
  const {sdk,creds}=await session.authorize(connection,guard);
  const apiKey=creds.key;
  guard();
  await Promise.all([available(t,quote.shares,sdk,creds),verifyWallet(connection,false)]);
  guard();
  notify('请签名卖出 '+t.symbol+' '+t.period.toUpperCase()+' '+t.side.toUpperCase()+' '+quote.shares+' 份 × '+quote.cents+'¢',true);
  const body=await sdk.sell({...quote,asset:t.asset,price:quote.cents/100,tick:t.tick},apiKey);
  guard();
  await Promise.all([
    fresh(t),available(t,quote.shares,sdk,creds),verifyWallet(connection,false)]);
  guard();
  const headers=await sdk.headers(creds,'POST','/order',body);
  guard();
  // Keep the latch on ambiguous network results. Never retry an order.
  localStorage.setItem(key,String(t.end));
  const unknown='提交结果未知，请在官网核对订单及成交，勿重复提交。';
  const submittedAt=Date.now();
  let response,result;
  try{
    response=await fetch(host+'/order',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
      body,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)});
    result=await response.json();
  }catch{throw new Halt(unknown)}
  if([401,403].includes(response.status))session.reset();
  if(result?.success===false&&response.status<500&&!result.orderID){
    localStorage.removeItem(key);
    throw new Halt('交易所拒单，请在官网核对余额、权限和盘口。');
  }
  check(response.ok&&result?.success===true&&typeof result.orderID==='string'&&result.orderID&&
    result.errorMsg===''&&['live','matched','delayed'].includes(result.status),unknown);
  notify(({live:'已挂卖',matched:'已匹配，请核对成交',delayed:'已受理，等待撮合'})[result.status]||
    '已受理，请到官网核对',true);
  // Best-effort read-side journal only, after the existing success path.
  const {orderID,status}=result;
  void import('./review-journal.v1.mjs').then(m=>m.accepted(t,quote,orderID,status,submittedAt))
    .catch(()=>document.dispatchEvent(new Event('odds-journal-error')));
}

export function recoverySeller(getWallet,notify,session){
  let pending=false;
  return async(t,quote,isCurrent)=>{
    if(pending)return;
    pending=true;
    try{
      check(symbolsFor(t.period).includes(t.symbol)&&['up','down'].includes(t.side)&&
        /^0x[0-9a-f]{64}$/i.test(t.condition)&&/^\d{1,78}$/.test(t.asset)&&t.minOrder>0&&
        [.1,.01,.005,.0025,.001,.0001].includes(t.tick),
        '未核实本场交易信息。');
      const calculated=limitQuote({...t,held:t.size,ratio:.75});
      check(quote.percent===75&&calculated?.price>0&&calculated.shares===quote.shares&&
        Number((calculated.price*100).toFixed(6))===quote.cents,'限价或份数无效，未提交。');
      const c=getWallet(),generation=session.generation();
      check(c&&c.wallet===t.wallet,'请先重新连接持仓对应的钱包。');
      // Preserve the BTC 15m latch across the rollout and any older open tabs.
      // Its value is the round end. Other markets need independent slots.
      const scope=t.symbol==='BTC'&&t.period==='15m'?'':':'+t.symbol+':'+t.period;
      const key='odds-sell75:'+t.wallet+':'+t.side+scope;
      function guard(){
        const w=getWallet();
        check(generation===session.generation()&&w?.owner===c.owner&&w.wallet===c.wallet&&w.provider===c.provider&&
          Date.now()<t.end*1000&&isCurrent(),'账号、场次或报价已变化，已停止。');
        check(Number(localStorage.getItem(key))<t.end,'本场该方向已提交过，请到官网核对。');
      }
      check(navigator.locks,'请使用支持安全锁的 HTTPS 浏览器。');
      await navigator.locks.request('odds-sell75',{ifAvailable:true},async lock=>{
        check(lock,'其他页面正在提交订单。');
        guard();
        notify('正在核对持仓和钱包…',true);
        await send(t,quote,c,guard,notify,key,session);
      });
    }catch(e){
      if([401,403].includes(e.status))session.reset();
      notify(e instanceof Halt?e.message:e?.code===4001||e?.cause?.code===4001?'已取消签名。':'校验或签名失败，未提交。',false);
    }finally{pending=false}
  };
}
