import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

import {createHmac} from 'node:crypto';
import {roundWindow} from '../public/round-window.v1.mjs';
let condition='0x0198f57cc5cd106693b14506e931a3da1d000000000000000000000000000000';
let up=BigInt(condition).toString(),down=(BigInt(condition)+1n).toString();
const exchange='0xe3333700ca9d93003f00f0f71f8515005f6c00aa';
const browser=await chromium.launch({channel:'chrome'});
try{
  const ctx=await browser.newContext({serviceWorkers:'block'});
  const csp=(await readFile('public/_headers','utf8')).split('\n')[1].split(': ')[1];
  const wallet='0x'+'bb'.repeat(20);
  const page=await ctx.newPage();
  page.on('pageerror',e=>console.error(e.message));
  const orders=[],signatures=[],sockets=[],requests=[],reads=[],issues=[];
  let filled=false,positionFixture=null,market=null;
  await ctx.routeWebSocket('**/*',socket=>{
    assert.equal(socket.url(),'wss://ws-subscriptions-clob.polymarket.com/ws/user');
    socket.onMessage(raw=>{
      if(raw==='PING')return socket.send('PONG');
      const sub=JSON.parse(raw);
      assert.deepEqual(sub,{type:'user',auth:{apiKey:'fixture',secret:'dGVzdA==',passphrase:'mock'}});
      sockets.push(socket);
    });
  });
  let scenario='live',signed=false;
  await page.exposeFunction('signature',t=>{
    const type=t.primaryType;
    assert.equal(t.domain.chainId,137);
    if(type==='TypedDataSign'){
      assert.equal(t.domain.verifyingContract.toLowerCase(),exchange);
      assert.equal(t.domain.version,'3');
      assert.equal(t.message.name,'DepositWallet');
      assert.equal(t.message.verifyingContract.toLowerCase(),wallet);
      assert.equal(t.message.contents.tokenId,scenario==='down'?down:up);
    }else assert.equal(t.domain.name,'ClobAuthDomain');
    signatures.push(type);
    if(type==='TypedDataSign')signed=true;
    return scenario;
  });
  await page.addInitScript(({wallet})=>{
    const signer='0x'+'aa'.repeat(20);
    localStorage.setItem('odds-recovery-wallet-v1',wallet);
    localStorage.setItem('odds-wallet-link-v1',JSON.stringify({signer,tag:'legacy-injected'}));
    const handlers={};
    window.ethereum={
      on:(name,f)=>(handlers[name]??=new Set()).add(f),
      removeListener:(name,f)=>handlers[name]?.delete(f),
      emit:(name,args)=>[...(handlers[name]??[])].forEach(f=>f(args)),
      request:async({method,params})=>{
      if(method==='eth_accounts')return [signer];
      if(method==='eth_chainId')return '0x89';
      if(method==='eth_getStorageAt')return '0x'+'0'.repeat(24)+'7a18edfe055488a3128f01f563e5b479d92ffc3a';
      if(method==='eth_call')return '0x'+'0'.repeat(24)+signer.slice(2);
      if(method==='eth_signTypedData_v4'){
        const t=JSON.parse(params[1]);
        const mode=await window.signature(t);
        if(mode==='cancel')throw Object.assign(Error('Rejected'),{code:4001});
        if(t.primaryType==='TypedDataSign'&&mode==='switch')window.ethereum.request=async({method})=>method==='eth_chainId'?'0x89':['0x'+'cc'.repeat(20)];
        return '0x'+'11'.repeat(65);
      }
      throw Error(method);
    }};
  },{wallet});
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const json=data=>route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
    if(url.hostname==='odds.test'){
      if(path==='/api/recover')requests.push(Date.now());
      if(path==='/api/recover'&&market){
        const {symbol,period}=req.postDataJSON();
        if(symbol!==market.symbol||period!==market.period){
          issues.push([symbol,period]);return route.abort();
        }
        return json({symbol,condition,end:roundWindow(period,market.now).end,fee:market.fee,
          positions:[{asset:scenario==='down'?down:up,side:scenario==='down'?'down':'up',
            size:market.size,tick:.01,minOrder:5,principal:{amount:market.goal},bids:[]}]});
      }
      if(path==='/api/recover')return json({symbol:'BTC',condition,end:(Math.floor(Date.now()/900000)+1)*900,fee:.05,
        positions:positionFixture??(scenario==='ws'&&!filled?[]:[{asset:scenario==='down'?down:up,side:scenario==='down'?'down':'up',size:scenario==='change'&&signed?19:scenario==='screen'?14.08:20,tick:.01,minOrder:5,principal:{amount:scenario==='screen'?10.20:10},bids:[]}])});
      if(path.startsWith('/api/'))return json({});
      if(/^\/[a-zA-Z0-9_.-]*$/.test(path))return route.fulfill({path:'public'+(path==='/'?'/index.html':path),headers:{'content-security-policy':csp}});
    }
    if(url.hostname==='polymarket.com')return json({blocked:scenario==='geo'});
    if(url.hostname==='clob.polymarket.com'){
      const h=req.headers(),asset=scenario==='down'?down:up;
      const bad=()=>route.fulfill({status:400,json:{error:'invalid request fixture'}});
      if(h.poly_address!=='0x'+'aa'.repeat(20)||!h.poly_timestamp)return bad();
      if(path==='/auth/derive-api-key'){
        if(req.method()!=='GET'||h.poly_nonce!=='0'||h.poly_signature!=='0x'+'11'.repeat(65))return bad();
        return json({apiKey:'fixture',secret:'dGVzdA==',passphrase:'mock'});
      }
      const sig=createHmac('sha256','test').update(h.poly_timestamp+req.method()+path+(req.postData()??''))
        .digest('base64').replaceAll('+','-').replaceAll('/','_');
      if(h.poly_signature!==sig||h.poly_api_key!=='fixture'||h.poly_passphrase!=='mock')return bad();
      if(path!=='/order'&&req.method()!=='GET')return bad();
      const q=url.searchParams;
      if(path==='/data/orders'||path==='/data/wallet-open-orders'){
        const wide=path==='/data/wallet-open-orders';
        if(q.size!==2||q.get('market')!==condition||q.get('asset_id')!==asset){
          issues.push('asset_id requires market');return bad();
        }
        reads.push([path,signed]);
        if(!wide&&scenario==='orders401')return route.fulfill({status:401,json:{error:'fixture'}});
        if(!wide&&(scenario==='orders400'||scenario==='after400'&&signed))return bad();
        const existing=wide?scenario==='otherSigner':scenario==='open';
        const row={side:existing?'SELL':'BUY',market:condition,asset_id:asset,maker_address:wallet};
        return json({data:existing||scenario==='buy'?[row]:[],next_cursor:wide?(scenario==='partial'?'more':''):'LTE='});
      }
      if(path==='/balance-allowance'){
        if(q.size!==3||q.get('asset_type')!=='CONDITIONAL-V2'||q.get('signature_type')!=='3'||
          q.get('token_id')!==asset||scenario==='balance400')return bad();
        reads.push([path,signed]);
        return json({balance:market?String(Math.round(market.size*1e6)):scenario==='screen'?'14080000':scenario==='short'?'18000000':'20000000',
          allowances:{[exchange]:scenario==='allowance'?'14999999':'15000000'}});
      }
      if(path==='/order'){
        if(req.method()!=='POST'||url.search||!h['content-type'].includes('application/json'))return bad();
        orders.push(req.postDataJSON());
        if(scenario==='timeout')return route.abort();
        if(scenario==='reject')return json({success:false,errorMsg:'fixture',orderID:''});
        return json({orderID:'fixture',errorMsg:'',status:['matched','delayed','unknown'].includes(scenario)?scenario:'live',success:true});
      }
    }
    return route.abort();
  });
  page.setDefaultTimeout(5000);
  for(const [mode,message] of Object.entries({
    orders400:'挂单查询失败（HTTP 400）',after400:'挂单查询失败（HTTP 400）',otherSigner:'已有卖单',
    partial:'挂单列表不完整',short:'余额与持仓不一致',allowance:'授权不足',screen:'已挂卖',
    buy:'已挂卖',matched:'已匹配',delayed:'已受理',unknown:'结果未知',reject:'交易所拒单',
    balance400:'余额与授权查询失败（HTTP 400）',orders401:'挂单查询失败（HTTP 401）',geo:'地区',open:'已有卖单',cancel:'已取消',switch:'账号已切换',change:'变化',timeout:'结果未知',live:'已挂卖',down:'已挂卖'})){
    scenario=mode;signed=false;reads.length=0;signatures.length=0;
    const before=orders.length;
    await page.goto('https://odds.test/');
    const btn=page.locator('#positionQuickCopy button').last();
    await btn.waitFor();
    await page.waitForFunction(()=>document.querySelector('#walletConnectionStatus').textContent.includes('已连接 ·'));
    assert.match(await btn.textContent(),mode==='screen'?/10.56份 × 97¢/:/75% 挂卖15份 × 68¢/);
    if(mode==='buy')await page.evaluate(()=>{
      window.journalFailure=false;
      document.addEventListener('odds-journal-error',()=>{window.journalFailure=true});
      Object.defineProperty(window,'indexedDB',{value:{open(){throw Error('unavailable')}}});
    });
    await btn.evaluate(b=>{b.click();b.click()});
    const toast=page.locator('#positionCopyToast');
    try{await toast.filter({hasText:message}).waitFor({timeout:2300})}catch(e){console.log(mode,await toast.textContent(),signatures);throw e}
    assert.deepEqual(issues,[]);
    if(mode==='buy')await page.waitForFunction(()=>window.journalFailure);
    if(mode==='orders400')assert.deepEqual(signatures,['ClobAuth']);
    if(mode==='after400')assert.deepEqual(signatures,['ClobAuth','TypedDataSign']);
    const posted=['live','down','timeout','screen','buy','matched','delayed','unknown','reject'].includes(mode);
    assert.equal(orders.length,before+Number(posted));
    if(posted){
      assert.deepEqual(signatures,['ClobAuth','TypedDataSign']);
      for(const path of ['/data/orders','/data/wallet-open-orders','/balance-allowance'])
        assert.deepEqual(reads.filter(r=>r[0]===path).map(r=>r[1]),[false,true]);
      const {order,orderType,owner,deferExec}=orders.at(-1);
      assert.equal(owner,'fixture');assert.equal(deferExec,false);
      assert.equal(order.maker,wallet);assert.equal(order.signer,wallet);
      assert.equal(order.expiration,'0');assert.ok(Number.isSafeInteger(order.salt));
      assert.equal(orderType,'GTC');
      assert.deepEqual([order.tokenId,order.side,order.makerAmount,order.takerAmount,order.signatureType],[mode==='down'?down:up,'SELL',mode==='screen'?'10560000':'15000000',mode==='screen'?'10243200':'10200000',3]);
      if(mode==='reject'){console.log('PASS',mode);continue}
      await page.reload();
      await page.waitForFunction(()=>document.querySelector('#walletConnectionStatus').textContent.includes('已连接 ·'));
      await btn.click();
      await toast.filter({hasText:'已提交过'}).waitFor();
      assert.equal(orders.length,before+1);
      await page.evaluate(()=>localStorage.clear());
    }
    console.log('PASS',mode);
  }
  scenario='ws';signed=false;signatures.length=0;
  await page.goto('https://odds.test/');
  await page.waitForFunction(()=>document.querySelector('#walletConnectionStatus').textContent.includes('已连接 ·'));
  const live=page.locator('#positionLive'),sell=page.locator('#positionQuickCopy button').last();
  const ready=()=>live.filter({hasText:'实时中'}).waitFor();
  assert.equal(signatures.length,0);
  await live.click();await ready();
  assert.deepEqual(signatures,['ClobAuth']);
  const ws=sockets.at(-1);
  await page.locator('#positionSummary').filter({hasText:'本场无仓'}).waitFor();
  const preview=page.locator('#entryPreview'),budget=page.locator('#previewBudget');
  await preview.waitFor();
  await budget.fill('');
  assert.equal(await budget.inputValue(),'');
  await budget.fill('25.50');
  await budget.press('Enter');
  assert.equal(await budget.inputValue(),'25.5');
  const fill={event_type:'trade',market:condition,trader_side:'TAKER',outcome:'Up',price:'0.5',size:'20',side:'BUY',status:'MATCHED',id:'t1'};
  await page.evaluate(()=>Object.defineProperty(document,'hidden',{value:true,configurable:true}));
  const start=Date.now(),count=requests.length;
  ws.send(JSON.stringify({...fill,market:'wrong'}));
  await page.waitForTimeout(125);
  assert.equal(requests.length,count);
  const response=page.waitForResponse(r=>r.url().endsWith('/api/recover'),{timeout:1800});
  const sent=Date.now();
  ws.send(JSON.stringify([fill,fill]));
  await page.locator('#positionFill').filter({hasText:'本笔买 UP 20份 × 50¢'}).waitFor();
  await response;
  assert.ok(requests[count]-sent<1000);
  filled=true;
  await sell.waitFor({timeout:3500});
  assert.ok(await preview.isHidden());
  console.log('PASS fill, delayed balance, first reload ms',requests[count]-sent,'button ms',Date.now()-start);
  await page.evaluate(()=>{delete document.hidden});
  const n=sockets.length;
  await ws.close({code:1001});
  await live.filter({hasText:'重连中'}).waitFor();
  await ready();
  assert.equal(sockets.length,n+1);
  assert.deepEqual(signatures,['ClobAuth']);
  assert.equal(await page.evaluate(()=>[localStorage,sessionStorage].some(s=>JSON.stringify(s).includes('dGVzdA=='))),false);
  await sell.click();
  await page.locator('#positionCopyToast').filter({hasText:'已挂卖'}).waitFor();
  assert.deepEqual(signatures,['ClobAuth','TypedDataSign']);
  console.log('PASS reconnect and session reuse');
  scenario='down';
  sockets.at(-1).send(JSON.stringify({...fill,id:'t2',outcome:'Down'}));
  await page.locator('[data-side=down] .positionCopyButton').last().click();
  await page.locator('#positionCopyToast').filter({hasText:'已挂卖'}).waitFor();
  assert.deepEqual(signatures,['ClobAuth','TypedDataSign','TypedDataSign']);
  assert.equal(orders.at(-1).order.tokenId,down);
  console.log('PASS second side, single authentication');
  const summary=page.locator('#positionSummary');
  const row=(side,size)=>({side,size,asset:side==='down'?down:up,tick:.01,minOrder:5,principal:{amount:10},bids:[]});
  async function update(id,positions,match){
    positionFixture=positions;
    sockets.at(-1).send(JSON.stringify({...fill,id,side:'SELL',status:'MINED'}));
    await summary.filter({hasText:match}).waitFor();
  }
  await update('dust',[row('down',.009999),row('up',.000001)],'本场无仓');
  assert.ok(await preview.isVisible());
  assert.equal(await page.locator('#positionDesk .holding').count(),0);
  assert.equal(await page.locator('#positionQuickCopy button').count(),0);
  assert.ok(await page.locator('#positionQuickCopy').isHidden());
  await update('exact',[row('down',.009999),row('up',.01)],'UP 0.01 份');
  assert.equal(await page.locator('#positionDesk .holding').count(),1);
  assert.equal(await page.locator('#positionQuickCopy button').count(),2);
  await update('normal',[row('down',20),row('up',.000001)],'DOWN 20 份');
  assert.equal(await page.locator('#positionSummary .positionSummarySide').count(),1);
  assert.match(await sell.textContent(),/15份 × 68¢/);
  console.log('PASS dust after sell, exact 0.01, mixed outcomes and reopened position');
  await live.click();
  assert.equal(await live.textContent(),'实时持仓');
  await live.click();await ready();
  assert.deepEqual(signatures,['ClobAuth','TypedDataSign','TypedDataSign','ClobAuth']);
  await page.evaluate(()=>window.ethereum.emit('accountsChanged',[]));
  await live.filter({hasText:'实时持仓'}).waitFor();
  assert.ok(await sell.isHidden());
  console.log('PASS explicit reset and wallet disconnect');
  // All fixtures use the same wallet with no clearing between markets.
  // At 11:52 ET the quarter, hour, four-hour and daily rounds end together.
  const now=Date.parse('2026-12-20T16:52:00Z');
  await page.clock.setFixedTime(now);
  const savedBudget=await page.evaluate(()=>localStorage.getItem('odds-preview-budget-v1'));
  assert.equal(savedBudget,'25.5');
  await page.evaluate(value=>{
    localStorage.clear();
    localStorage.setItem('odds-preview-budget-v1',value);
  },savedBudget);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.copied=v}});
  });
  const symbols=['BTC','ETH','SOL','XRP','HYPE','BNB','DOGE'];
  const markets=['15m','1h','4h','1d'].flatMap(period=>
    (['15m','1h'].includes(period)?symbols:['BTC']).map(symbol=>({symbol,period})));
  for(const [index,{symbol,period}] of markets.entries()){
    const screenshot=symbol==='BTC'&&period==='1h';
    market={symbol,period,now,size:screenshot?19.6078:20,goal:screenshot?10.049:8,
      fee:index===0?.05:.01};
    condition='0x01'+(index+1).toString(16).padStart(32,'0')+'0'.repeat(30);
    up=BigInt(condition).toString();down=(BigInt(condition)+1n).toString();
    scenario=index%2&&!screenshot?'down':'live';signed=false;signatures.length=0;
    const key=symbol+':'+period,before=orders.length;
    await page.evaluate(k=>{
      localStorage.setItem('poly-odds-watch-v1',JSON.stringify([k]));
      localStorage.setItem('poly-odds-watch-btc-long-v1','1');
      localStorage.setItem('poly-odds-active-market-v1',k);
    },key);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#walletConnectionStatus').textContent.includes('已连接 ·'));
    await sell.waitFor();
    assert.ok(await preview.isHidden());
    assert.equal(await budget.inputValue(),'25.5');
    assert.ok(await page.locator('#recoveryCard').getByText('75% 挂卖',{exact:false}).first().isVisible());
    assert.ok((await sell.getAttribute('title')).startsWith(symbol+' '+period.toUpperCase()+' '));
    assert.match(await sell.textContent(),screenshot?/75% 挂卖14.7份 × 69¢/:index===0?/15份 × 55¢/:/15份 × 54¢/);
    if(symbol==='ETH'&&period==='1h'){
      await page.locator('#positionQuickCopy button').first().click();
      assert.equal(await page.evaluate(()=>window.copied),'81');
      assert.equal(signatures.length,0);
    }
    if(screenshot){
      await page.locator('#positionToggle').click();
      await page.locator('#positionDesk .holdingModes button').nth(1).click();
      await page.locator('.recoveryOrderActions button').first().click();
      assert.equal(await page.evaluate(()=>window.copied),'69');
      assert.equal(signatures.length,0);
      await page.locator('#positionClose').click();
    }
    await sell.click();
    await page.locator('#positionCopyToast').filter({hasText:'已挂卖'}).waitFor();
    assert.deepEqual(signatures,['ClobAuth','TypedDataSign']);
    assert.equal(orders.length,before+1);
    const order=orders.at(-1).order;
    await page.waitForFunction(async ({wallet,condition})=>{
      const api=await import('/review-journal.v1.mjs');
      const rows=await api.history(wallet);
      return rows.some(o=>o.condition===condition&&o.status==='live'&&o.id==='fixture');
    },{wallet,condition});
    if(screenshot){
      sockets.at(-1).send(JSON.stringify({event_type:'order',market:condition,asset_id:up,side:'SELL',size_matched:'14.7',id:'fixture',type:'UPDATE'}));
      await page.waitForFunction(async ({wallet,condition})=>{
        const api=await import('/review-journal.v1.mjs');
        const o=(await api.history(wallet)).find(o=>o.condition===condition);
        return o.matched===14.7&&o.cents===69&&o.goal===10.049&&!JSON.stringify(o).includes('dGVzdA==');
      },{wallet,condition});
    }
    assert.equal(order.tokenId,scenario==='down'?down:up);
    assert.equal(order.makerAmount,screenshot?'14700000':'15000000');
    assert.equal(order.takerAmount,screenshot?'10143000':index===0?'8250000':'8100000');
    await sell.click();
    await page.locator('#positionCopyToast').filter({hasText:'已提交过'}).waitFor();
    assert.equal(orders.length,before+1);
    assert.deepEqual(issues,[]);
    console.log('PASS',key,order.makerAmount,order.takerAmount);
  }
}finally{await browser.close()}
