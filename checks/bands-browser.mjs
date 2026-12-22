import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {symbolsFor} from '../public/market-scope.v1.mjs';
const browser=await chromium.launch({channel:'chrome'});
try{
 const page=await browser.newPage({viewport:{width:1540,height:1050}});
 const issues=[];
 page.on('pageerror',e=>issues.push(e.message));
 const keys=['15m','1h','4h','1d'].flatMap(p=>symbolsFor(p).map(s=>s+':'+p));
 await page.addInitScript(keys=>{
   localStorage.setItem('poly-odds-watch-v1',JSON.stringify(keys));
   localStorage.setItem('poly-odds-theme-v1','light');
 },keys);
 await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(req.method()==='POST')issues.push(p);
   if(u.hostname==='fx-api.gateio.ws'){
     const d={'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400}[u.searchParams.get('interval')];
     const s=Math.floor(Date.now()/1000/d)*d;
     return route.fulfill({json:Array.from({length:148},(_,i)=>({t:s-(147-i)*d,o:'100',h:'102',l:'99',c:'101'})),headers:{'access-control-allow-origin':'*'}});
   }
   if(u.hostname!=='odds.test'||p.startsWith('/api/'))return route.fulfill({json:{}});
   if(p==='/workspace-board.v37.mjs')return route.fulfill({body:await readFile('public'+p,'utf8')+'\nwindow.testCharts=charts;',contentType:'text/javascript'});
   return route.fulfill({path:'public'+(p==='/'?'/index.html':p)});
 });
 await page.goto('https://odds.test/');
 await page.waitForFunction(()=>window.testCharts?.every(c=>c.rows?.length),null,{timeout:7000}).catch(e=>{throw Error(issues.join()+e)});
 async function check(period){
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
   assert(await page.evaluate(()=>testCharts.every(ch=>{
     const g=ch.tv.options().grid;
     return !g.vertLines.visible&&!g.horzLines.visible;
   })));
   const stats=await page.evaluate(async period=>{
     const {roundWindow,durations}=await import('/round-window.v1.mjs');
     return testCharts.map(ch=>{
       const canvas=ch.surface.querySelector('canvas'),ctx=canvas.getContext('2d');
       const scale=ch.tv.timeScale(),ratio=canvas.width/canvas.clientWidth;
       const step=scale.logicalToCoordinate(1)-scale.logicalToCoordinate(0);
       const v=ctx.getImageData(0,0,canvas.width,24).data;
       let good=0,bad=0;
       for(const row of ch.rows){
         const x=Math.round(scale.timeToCoordinate(row.time)*ratio);
         if(x<2||x>=canvas.width-2)continue;
         const {start}=roundWindow(period,row.time*1000),blue=Math.round(start/durations[period])%2;
         let ok=false;
         for(let dx=-1;dx<=1;dx++)for(let y=1;y<24;y++){
           const i=(canvas.width*y+x+dx)*4;
           if(document.documentElement.dataset.theme==='light'?v[i]>235&&v[i+2]===255&&((v[i]<254)===!!blue):v[i+2]>=47&&v[i+2]<68&&((v[i+2]>47)===!!blue))ok=true;
         }
         if(ok)good++;else bad++;
       }
       return {good,bad,step,rgb:[...v.slice(0,4)]};
     });
   },period);
   for(const row of stats)assert(row.good>8&&row.good>row.bad*4,JSON.stringify({period,stats,issues}));
 }
 for(const key of keys){
   await page.locator('[data-key="'+key+'"]').first().evaluate(e=>e.click());
   await page.waitForFunction(s=>testCharts.every(c=>c.loadedKey?.startsWith(s+':')),key.split(':')[0],{timeout:5000});
   await check(key.split(':')[1]);
 }
 await page.locator('[data-key="BTC:15m"]').first().evaluate(e=>e.click());
 await page.locator('.zoomButtons').first().locator('button').last().click();
 await check('15m');
 await page.mouse.move(780,340);await page.mouse.down();await page.mouse.move(980,340,{steps:6});await page.mouse.up();
 await check('15m');
 await page.locator('#themeToggle').click();
 await check('15m');
 await page.locator('[data-key="BTC:1d"]').first().evaluate(e=>e.click());
 for(const tf of ['1m','5m','15m','1h','4h','1d']){
   await page.locator('.dualChart').first().locator('[data-tf="'+tf+'"]').evaluate(e=>e.click());
   await page.waitForFunction(tf=>testCharts[0].loadedKey==='BTC:'+tf,tf,{timeout:6500});
   await check('1d');
 }
 await page.locator('.dualChart').first().locator('[data-tf="5m"]').evaluate(e=>e.click());
 await page.waitForFunction(()=>testCharts[0].loadedKey==='BTC:5m');
 await page.locator('[data-key="BTC:15m"]').first().evaluate(e=>e.click());
 await page.setViewportSize({width:390,height:844});
 await page.waitForFunction(()=>testCharts.every(c=>c.width<390));
 await check('15m');
 const toggle=page.locator('#chartTarget + #chartBands');
 assert.equal(await toggle.getAttribute('aria-pressed'),'true');
 const box=await toggle.boundingBox();
 assert(box.x>=0&&box.x+box.width<=390);
 const before=await page.locator('#chartEma,#chartTarget').evaluateAll(a=>a.map(b=>b.ariaPressed));
 await toggle.click();
 async function checkPlain(){
   await page.waitForFunction(()=>window.testCharts?.length===2&&testCharts.every(ch=>ch.rows?.length));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await toggle.getAttribute('aria-pressed'),'false');
   assert.deepEqual(await page.locator('#chartEma,#chartTarget').evaluateAll(a=>a.map(b=>b.ariaPressed)),before);
   assert(await page.evaluate(()=>testCharts.every(ch=>{
     const g=ch.tv.options().grid,c=ch.surface.querySelector('canvas');
     const pixels=c.getContext('2d').getImageData(0,2,c.width,5).data;
     return !g.horzLines.visible&&!g.vertLines.visible&&new Set(new Uint32Array(pixels.buffer)).size===1;
   })));
 }
 await checkPlain();
 await page.reload();
 await checkPlain();
 await toggle.click();
 await check('15m');
 assert.deepEqual(issues,[]);
 console.log(keys.length,'markets, dual chart pixel alignment, zoom, drag and dark mode OK');
}finally{await browser.close()}
