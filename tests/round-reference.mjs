import test from 'node:test';import assert from 'node:assert/strict';
import {roundReference} from '../public/round-reference.v1.mjs';
const e={key:'BTC:15m',start:100,end:1000,now:102000}, a={key:e.key,start:100,end:1000,at:101000,price:45251.6};
test('momentary source failure retains marked quote, recovers, then expires',()=>{
 const live=roundReference(null,a,e);assert.equal(live?.status,'live');
 const held=roundReference(live,null,{...e,now:120000});assert.equal(held?.status,'held');assert.equal(held.price,a.price);
 const resumed=roundReference(held,{...a,at:122000,price:45004},{...e,now:123000});assert.equal(resumed?.status,'live');assert.equal(resumed.price,45004);
 assert.equal(roundReference(held,null,{...e,now:146000}),null);
});
test('no stale settlement range, symbol, or pre-round sample leaks',()=>{
 assert.equal(roundReference(a,null,{...e,key:'ETH:15m'}),null);
 assert.equal(roundReference(a,null,{...e,start:1000,end:1900,now:1001000}),null);
 assert.equal(roundReference(null,{...a,at:99999},e),null);
});
