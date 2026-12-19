import assert from 'node:assert/strict';
import {test} from 'node:test';
import {latestTwap,validatedTwap} from '../public/official-twap.v1.mjs';
test('official TWAP only accepts fresh, same-round samples and never the Gate substitute',()=>{
 const start=1797479100,end=start+900,now=(start+30)*1000;
 const ok={timestamp:now-3500,value:45052.75};
 const rows=[ok,{timestamp:start*1000-1,value:45076},{timestamp:now+1,value:45076},{timestamp:now-19000,value:45076},{timestamp:now-2000,value:'45076'}];
 const t=latestTwap(rows,start,end,now);
 assert.equal(t.price,45052.75);assert.equal(t.price-45046.75,6);
 assert.equal(latestTwap(rows.slice(1),start,end,now),null);
 assert.equal(validatedTwap({...t,source:'gate'},start,end,now),null);
 assert.equal(validatedTwap(t,end,end+900,end*1000),null);
 assert.equal(validatedTwap(t,start,end,now+18000),null);
});
