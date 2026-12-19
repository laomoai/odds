import assert from 'node:assert/strict';
import {test} from 'node:test';
import {gateSeries} from '../gate.mjs';
test('5m/1h backup is same-source and accepts valid bars when primary fails or stalls',async()=>{
 const saved=globalThis.fetch;
 try{
  const calls=[];
  globalThis.fetch=async (raw,opts)=>{
   const u=new URL(raw);const p=u.searchParams.get('interval');calls.push([u.hostname,p]);
   if(u.hostname==='api.gateio.ws'){
    if(p==='5m')return new Response('{}',{status:503});
    return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
   }
   const d=p==='5m'?300:3600,t=Math.floor(Date.now()/1000/d)*d;
   return Response.json([{t,o:'45000',h:'45008',l:'44995',c:'45001'}]);
  };
  const t=performance.now();
  const [a,b]=await Promise.all([gateSeries('TEST','5m'),gateSeries('TEST','1h')]);
  assert.equal(a.candles.at(-1)[4],45001);assert.equal(b.candles.at(-1)[4],45001);
  assert.ok(performance.now()-t<1900);
  assert.deepEqual(calls.map(([h,p])=>h+' '+p).sort(),['api.gateio.ws 1h','api.gateio.ws 5m','fx-api.gateio.ws 1h','fx-api.gateio.ws 5m']);
 }finally{globalThis.fetch=saved}
});
test('failure records distinguish upstream status and stale data without exposing payloads',async()=>{
 const saved=globalThis.fetch;
 try{
  globalThis.fetch=async raw=>new URL(raw).hostname==='api.gateio.ws'
    ?new Response('arbitrary body',{status:429})
    :Response.json([{secret:'do not log'}],{headers:{Age:'8'}});
  let data;
  assert.equal(await gateSeries('DIAG','1m',true,value=>{data=value}),null);
  assert.deepEqual(Object.keys(data).sort(),['backup','primary']);
  assert.equal(data.primary.reason,'http');
  assert.equal(data.primary.status,429);
  assert.equal(data.backup.reason,'stale_age');
  assert.equal(data.backup.age,8);
  assert.ok(!JSON.stringify(data).includes('arbitrary')&&!JSON.stringify(data).includes('secret'));
 }finally{globalThis.fetch=saved}
});
