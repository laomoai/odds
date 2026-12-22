import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fees,feeEstimate,analyze,metrics} from '../public/review-model.v1.mjs';
const buy={kind:'TRADE',side:'BUY',token:'123',at:1000,price:.5,qty:20,value:10.05},sell={...buy,at:4000,side:'SELL',price:.68,qty:15,value:10.17};
const r={key:'a',calculation:'official',stage:'closed',pnl:5.12,fills:[{kind:'REDEEM',value:5},sell,buy]};
const o={asset:'123',condition:'a',at:3000,end:6000,size:20,goal:10.05,shares:15,matched:15};
const pack={fresh:true,complete:true,to:8000};
test('cash deltas by side, missing cash, precision, no fee double counting',()=>{
 assert.equal(fees(r),.08);assert.equal(fees(r,'BUY'),.05);assert.equal(fees(r,'SELL'),.03);
 assert.equal(feeEstimate({...buy,value:10}),0);
 for(const value of [null,9,50,NaN])assert.equal(feeEstimate({...buy,value}),null);
 assert.equal(r.pnl,5.12);
});
test('accepted / matched / recovered / redeemed stay separate',()=>{
 const v=analyze(o,r,pack);
 assert.deepEqual([v.recovered,v.delay,v.tail,v.progress],[true,3,5,'全部匹配']);
 for(const changes of [{manual:true},{condition:'b'},{asset:'456'},{size:21},{goal:9}])assert.equal(analyze({...o,...changes},r,pack).recovered,null);
 assert.equal(analyze(o,r,{...pack,complete:false}).recovered,null);
 assert.equal(analyze(o,r,{...pack,fresh:false}).recovered,null);
 assert.equal(analyze(o,{...r,stage:'open',fills:[buy]},pack).recovered,null);
 assert.equal(analyze(o,{...r,fills:[buy]},pack).recovered,false);
 assert.equal(analyze(o,{...r,fills:[buy,sell,{...buy,at:4500}]},pack).recovered,null);
 assert.equal(analyze(o,{...r,fills:[buy,{...sell,at:o.end}]},pack).recovered,false);
 assert.equal(analyze(o,{...r,fills:[...r.fills,{...buy,token:'other'}]},pack).tail,null);
});
test('drawdown groups simultaneous events, counts only their contribution in range',()=>{
 const a=[5,5,-8,3,-10,20].map((pnl,at)=>({...r,pnl,pnlEvents:[{at,pnl}]}));
 const s=metrics(a);assert.deepEqual([s.net,s.drop,s.losses[0].pnl],[15,15,-10]);
 assert.equal(metrics([{...r,pnl:0,pnlEvents:[{at:1,pnl:-10},{at:1,pnl:10}]}]).drop,0);
 assert.equal(metrics([]).net,null);
});
