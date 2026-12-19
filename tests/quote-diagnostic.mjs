import assert from 'node:assert/strict';
import {diagnoseQuote as d,quoteCoverageText as c} from '../public/quote-diagnostic.v2.mjs';
const origin={currentSnapshot:true,snapshotReceived:true,snapshotFresh:true};
for(const [label,key] of Object.entries({'暂无卖单':'empty','卖盘深度不足':'shallow','等待费率':'fee','等待本轮发布':'publish','盘口暂不可用':'book','本轮已停止接单':'closed','市场资料暂不可用':'market'})){
 assert.equal(d({...origin,bookText:label}).code,key);assert.ok(d({...origin,bookText:label}).advice.length>4);
}
assert.equal(d({...origin,bookText:'暂无卖单',issue:'rate'}).code,'rate');
assert.equal(d({...origin,currentSnapshot:false,bookText:'暂无卖单'}).code,'phase');
assert.equal(d({...origin,snapshotFresh:false,bookText:'暂无卖单'}).code,'stale');
assert.equal(d({...origin,hasQuote:true}).code,'stale');
assert.equal(d({...origin,bookText:'<script>'}).code,'source');
assert.equal(c({state:'partial',live:6,total:8,missing:[{sides:['UP','DOWN']}]}).badge,'缺 2 项');
assert.equal(c({state:'healthy',live:4,total:4,missing:[]}).badge,'LIVE');
assert.equal(c({state:'idle',total:0,missing:[]}).badge,'无自选');
