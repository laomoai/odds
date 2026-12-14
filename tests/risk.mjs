import assert from 'node:assert/strict';
import {measureRange,assessRisk,riskDefaults,validRisk} from '../public/risk-math.v1.mjs';
import {summarizeHistory} from '../risk-history.mjs';
const now=1797234000000,minute=now/1000;
const candles=Array.from({length:46},(_,i)=>[minute-(45-i)*60,47200,i===45?49600:47265,47200,47200]);
const sample={period:'1m',sourceAt:now,candles};
const range=measureRange(sample,45,now);
assert.equal(range.usd,65);
assert.equal(measureRange({...sample,candles:candles.filter((_,i)=>i!==17)},45,now),null);
assert.equal(measureRange({...sample,sourceAt:now-96000},45,now),null);
assert.equal(assessRisk(range,null,riskDefaults).grade,'pause');
assert.equal(assessRisk({pct:.17},null,riskDefaults).grade,'watch');
assert.equal(assessRisk({pct:.32},2,riskDefaults).grade,'half');
assert.equal(assessRisk({pct:.30},2,riskDefaults).grade,'pause');
assert.equal(assessRisk(null,3,riskDefaults).grade,'pause');
assert.equal(assessRisk({pct:.55},0,riskDefaults).grade,'plain');
assert.equal(assessRisk({usd:80},null,{...riskDefaults,unit:'usd'}).grade,'watch');
assert.equal(validRisk({...riskDefaults,pct:[1,1,.3]}),false);
const base=Math.floor(minute/900)*900;
function row(i,pnl,side='Up',extra={}){
  const slug='btc-updown-15m-'+(base-i*900);
  return {event_slug:slug,slug,condition_id:'0x'+String(i).padStart(64,'0'),
    token_id:String(20*i+(side==='Up'?1:2)),outcome:side,realized_pnl:pnl,current_size:0,status:'CLOSED',...extra};
}
const loss=row(1,-.25,'Up',{redeemable:true,current_price:0,current_size:1,total_cost_usdc:.25,last_event_at:100});
const same={...loss,status:'REDEEMABLE',realized_pnl:.08,total_cost_usdc:.33};
const rows=[loss,same,same,row(1,.04,'Down'),row(2,0),row(3,-1),row(4,.9),row(5,-2),
  row(6,0,'Down',{status:'REDEEMABLE',redeemable:true,current_price:1,current_size:1,total_cost_usdc:.52}),
  row(0,0,'Up',{status:'OPEN',current_size:1}),{...row(1,-100),slug:'btc-updown-1h-'+base}];
let out=summarizeHistory(rows,now);
assert.equal(out.streak,2);
assert.equal(out.rounds[0].pnl,-.21);
assert.equal(out.rounds[5].pnl,.48);
assert.equal(summarizeHistory([...rows,row(1,0,'Down',{status:'OPEN',current_size:1,last_event_at:300}),].filter(r=>r!==rows[3]),now).streak,null);
assert.equal(summarizeHistory([],now).streak,null);
assert.equal(summarizeHistory([row(1,-1),row(2,-1)],now).bounded,true);
console.log('Risk thresholds, finished candle window, pending and duplicate position accounting OK');
