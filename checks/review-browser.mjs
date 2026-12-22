import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const wallet='0x'+'a'.repeat(40),now=Date.now(),markets=[];
for(let i=0;i<25;i++){
 const end=now-900000*(i+1),at=end-810000,key='0x'+(i+1).toString(16).padStart(64,'0');
 const buy={at,kind:'TRADE',side:'BUY',token:'123',outcome:'Up',price:.5,qty:20,value:10.05};
 const pnl=i===0?5.12:i%7===2?-6.1:i%6===1?-2:i%3+.5;
 markets.push({key,slug:'example',title:'Market '+i,symbol:i%3?'ETH':'BTC',period:'15m',category:'加密',at:end,entry:at,exit:at+61000,start:end-900000,end,price:.5,exitKind:'sell',pnl,stage:'closed',calculation:'official',officialPnl:pnl,pnlEvents:[{at:end,pnl}],fills:[{at:end,kind:'REDEEM',value:5},{...buy,at:at+61000,side:'SELL',price:.68,qty:15,value:10.17},buy]});
}
const pack={source:'polymarket-wallet-v1',fresh:true,available:true,complete:true,from:now-14*86400000,to:now,markets,reasons:[],unresolved:[],cashMovements:[{kind:'YIELD',at:now,value:1}]};
const browser=await chromium.launch({channel:'chrome'});
const p=await browser.newPage({viewport:{width:1520,height:960},colorScheme:'light'});
const issues=[];
p.on('pageerror',e=>issues.push(e.message));
p.on('console',m=>{if(m.type()==='error'&&m.text().includes('Content Security'))issues.push(m.text().slice(0,90))});
const csp=(await readFile('public/_headers','utf8')).split('\n')[1].split(': ')[1];
await p.route('**/*',route=>{
 const u=new URL(route.request().url()),path=u.pathname;
 if(path==='/order'||path.includes('auth/'))issues.push(path);
 if(path==='/api/trend-bars'){
  const {symbol,period,from,to}=Object.fromEntries(u.searchParams),step={'15m':900,'5m':300,'1h':3600}[period];
  assert.equal(u.searchParams.has('wallet'),false);
  const bars=[];
  for(let t=+from;t<+to;t+=step){
   const i=(t-from)/step,c=10000-i+Math.sin(i*.25)*40;
   bars.push([t,c+3,c-3,c]);
  }
  return route.fulfill({json:{symbol,period,bars}});
 }
 if(path==='/api/wallet-review')return route.fulfill({json:pack});
 if(u.hostname==='odds.test'&&/^\/[a-zA-Z0-9_.-]*$/.test(path))return route.fulfill({path:'public'+(path==='/'?'/index.html':path),headers:{'content-security-policy':csp}});
 return route.fulfill({json:{}});
});
p.setDefaultTimeout(3200);
const click=s=>p.locator(s).first().click();
async function snap(n){await p.screenshot({path:'/tmp/jr-'+n+'.png'})}
try{
 await p.goto('https://odds.test/');await click('#reviewToggle');await p.locator('[data-empty-wallet]').waitFor();
 await p.evaluate(async({wallet,r})=>{
  localStorage.setItem('odds-recovery-wallet-v1',wallet);
  const {accepted,observe,history}=await import('/review-journal.v1.mjs');
  const t={wallet,condition:r.key,end:r.end/1000,side:'up',symbol:'BTC',period:'15m',size:20,asset:'123',goal:10.05,manual:false};
  await observe(wallet,{id:'one',market:r.key,asset_id:'123',size_matched:'15',side:'SELL'});
  await accepted(t,{shares:15,cents:68},'one','live',r.entry+10000);
  if((await history('0x'+'b'.repeat(40))).length)throw Error('account isolation');
 },{wallet,r:markets[0]});
 await p.reload();await click('#reviewToggle');
 await p.locator('.kpi').first().waitFor();await snap(0);
 await click('[data-view=trend]');
 await p.locator('#trendPanel [data-trend-row] .trendTag').first().waitFor();
 assert.match(await p.innerText('#trendPanel'),/提前退出少赚 4.83 U/);
 await p.selectOption('#jrBig','下跌');await p.selectOption('#jrPull','反弹中');
 assert.equal(await p.locator('#jrPull').inputValue(),'反弹中');
 await p.selectOption('#jrBig','');assert.equal(await p.locator('#jrPull').inputValue(),'');
 await click('[data-group-index="2"]');await click('#trendPanel [data-market]');
 assert.match(await p.innerText('#jrDialog'),/确认高点/);
 await click('[data-close]');await click('[data-pace="1"]');await click('[data-frame="2"]');
 await p.locator('#trendPanel [data-trend-row] .trendTag').first().waitFor();
 await click('[data-frame="0"]');await click('[data-pace="0"]');
 await p.locator('#trendPanel [data-trend-row] .trendTag').first().waitFor();await snap('trend');
 await click('[data-view=summary]');
 await click('[data-point]');await click('#jrDialog [data-close]');
 await click('#reviewTiming summary');await p.locator('.rvTimingGrid').waitFor();
 await click('[data-all]');await click('[data-clear]');
 await p.fill('#reviewQuery','BTC');await click('[data-sort="1"]');
 assert.match(await p.locator('#jrResults').innerText(),/0.08 U/);
 await click('[data-market="0"]');assert.match(await p.locator('#jrDialog').innerText(),/0.05 U/);await click('[data-jump]');
 await p.locator('#reviewBody .timeline').waitFor();await snap(1);
 assert.match(await p.locator('#reviewBody .cards').innerText(),/100.0%/);
 await click('.legend');await click('[data-view=markets]');await snap(2);
 await click('[data-move="1"]');await p.selectOption('#reviewScope','BTC 15m');await p.selectOption('#reviewDays','7');
 await p.waitForSelector('#jrResults');await click('#themeToggle');
 await p.setViewportSize({width:390,height:840});
 for(const v of ['summary','orders','markets','trend']){
  await click('[data-view='+v+']');await snap('m'+v);
  const width=await p.evaluate(()=>document.documentElement.scrollWidth);assert.ok(width<=391,v+' overflow '+width);
 }
 await click('#boardNav');await p.locator('#oddsStatusStrip').waitFor();
 assert.deepEqual(issues,[]);
 console.log('PASS review screens, scopes, fees, journal race, drawer, CSP, chart, mobile, return');
}finally{console.log(issues.slice(0,3));await browser.close()}
