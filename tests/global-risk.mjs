import assert from 'node:assert/strict';
import {summarizeHistory} from '../risk-history.mjs';
const start=1797235200, now=(start+5400)*1000;
const row=(sym,period,offset,last,pnl,i)=>{const slug=sym+'-updown-'+period+'-'+(start+offset);return {slug,event_slug:slug,condition_id:'0x'+i.repeat(64),token_id:'1',outcome:'UP',status:'CLOSED',current_size:0,realized_pnl:pnl,last_event_at:start+last}};
const rows=[row('btc','15m',900,1700,1,'a'),row('eth','1h',0,1800,-1,'b'),row('sol','15m',1800,1810,-1,'c'),row('ada','15m',1800,1830,10,'d')];
assert.equal(summarizeHistory(rows,now,14,50,true).streak,2);
assert.deepEqual(summarizeHistory(rows,now,14,50,true).rounds.map(x=>x.symbol),['SOL','ETH','BTC']);
assert.equal(summarizeHistory(rows,now).streak,0);
assert.equal(summarizeHistory([rows[0],{...rows[1],last_event_at:rows[0].last_event_at}],now,14,50,true).streak,null);
