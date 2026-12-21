import test from 'node:test';
import assert from 'node:assert/strict';
import {fillLabel} from '../public/position-stream.v1.mjs';

test('Only own maker fills contribute to the matched summary',()=>{
  const fill={maker_address:'0xAA',side:'SELL',outcome:'Down',price:'0.62',matched_amount:'2'};
  const event={event_type:'trade',trader_side:'MAKER',status:'MATCHED',maker_orders:[
    {...fill,maker_address:'0xbb'},fill,{...fill,price:'.66'}]};
  assert.equal(fillLabel(event,'0xaa'),'本笔卖 DOWN 4份 × 64¢ · 核对中');
  assert.equal(fillLabel({...event,status:'FAILED'},'0xaa'),'');
  assert.equal(fillLabel(event,'0xcc'),'已匹配 · 核对中');
});
