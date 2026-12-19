import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chartSnapshot} from '../public/chart-snapshot.v1.mjs';
const input=[[1,10,11,9,10],[2,10,13,9,12],[3,12,15,11,14]];
test('cache preserves window, excludes future bars and invalidates on next active bar',()=>{
 const a=chartSnapshot(input,2);
 assert.equal(a.bars.length,2);
 assert.equal(chartSnapshot(input,2),a);
 const b=chartSnapshot(input,3);
 assert.deepEqual(b.bars,input);assert.equal(chartSnapshot(input,4),b);
 assert.equal(chartSnapshot(input,1).signature,JSON.stringify(input.slice(0,1)));
 assert.notEqual(chartSnapshot([...input.slice(0,2),[3,12,15,11,15]],3).signature,b.signature);
 assert.equal(chartSnapshot(null,3).bars.length,0);
});
