import {loadRiskHistory} from '../risk-history.mjs';
import assert from 'node:assert/strict';

const requestNow=Date.now(), t=Math.floor(requestNow/900000)*900-900;
const mk=(wallet, round, pnl)=>{
  const slug='btc-updown-15m-'+round;
  return {proxy_wallet:wallet,slug,event_slug:slug,
    condition_id:'0x'+String(round).padStart(64,'0'),outcome:'Up',token_id:String(round),status:'CLOSED',last_event_at:round+900,current_size:0,realized_pnl:pnl};
};
let scans=[];
globalThis.fetch=async url=>{
  const u=new URL(url);
  if(u.pathname.endsWith('/status'))return Response.json({data:{computed_at:new Date(requestNow).toISOString(),serving:{lag_seconds:1}}});
  const wallet=u.searchParams.get('user'), status=u.searchParams.get('status'), age=requestNow/1000-Number(u.searchParams.get('start'));
  const page=Number(u.searchParams.get('cursor')||0);
  scans.push([wallet,status,age,page]);
  if(status!=='CLOSED')return Response.json({data:[],pagination:{has_more:false}});
  if(wallet.endsWith('9')&&age>40000){
    return Response.json({data:[mk(wallet,t-page*900,-1)],pagination:{has_more:true,next_cursor:String(page+1)}});
  }
  if(wallet.endsWith('9'))return Response.json({data:[mk(wallet,t,-1)],pagination:{has_more:false}});
  return Response.json({data:[mk(wallet,t,-1),mk(wallet,t-900,.25)],pagination:{has_more:false}});
};
const a='0x'+'1'.repeat(40);
const x=await loadRiskHistory(a);
assert.equal(x.streak,1);assert.equal(x.anchored,true);assert.equal(x.days,1);
assert.equal(scans.filter(e=>e[0]===a).length,3);
const y=await loadRiskHistory('0x'+'9'.repeat(40));
assert.equal(y.streak,1);assert.equal(y.bounded,true);assert.equal(y.days,.25);
console.log('Recent winning anchor avoids paging; capped wallet uses explicit lower bound');
