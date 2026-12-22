import test from 'node:test';
import assert from 'node:assert/strict';
import {bands,attachRoundBands} from '../public/round-bands.v1.mjs';
import {roundWindow,durations} from '../public/round-window.v1.mjs';
import {symbolsFor} from '../public/market-scope.v1.mjs';
test('market boundaries stay aligned across both NY clock changes and all markets',()=>{
  for(const period of Object.keys(durations))for(const symbol of symbolsFor(period)){
    for(const day of ['2026-03-07','2026-10-31']){
      const start=Date.parse(day)/1000,end=start+86400*4;
      const rows=bands(period,start,end);
      let last;
      for(let t=start;t<end;){
        const round=roundWindow(period,t*1000);
        const blue=rows.some(([a,b])=>a===round.start&&b===round.end);
        assert.notEqual(blue,last,symbol+period);
        last=blue;t=round.end;
      }
    }
  }
});
test('bar edges follow pan, zoom, high DPI and period switches without repaint loops',()=>{
  let primitive,updates=0,x=5,step=10;
  const set=attachRoundBands({attachPrimitive(p){primitive=p}});
  primitive.attached({chart:{timeScale:()=>({logicalToCoordinate:i=>x+i*step})},requestUpdate:()=>updates++});
  function draw(period,d){
    set(period,0,d,false);
    const rects=[];
    primitive.paneViews()[0].renderer().draw({useBitmapCoordinateSpace:fn=>fn({
      horizontalPixelRatio:2,bitmapSize:{width:560,height:300},
      context:{save(){},restore(){},fillRect:(...v)=>rects.push(v)}
    })});
    return rects[0];
  }
  assert.deepEqual(draw('15m',300),[60,0,60,300]);
  x=1;assert.equal(draw('15m',300)[0],52);
  assert.equal(updates,1);
  step=8;x=4;
  assert.deepEqual(draw('15m',60),[240,0,240,300]);
  assert.deepEqual(draw('1h',300),[192,0,192,300]);
  primitive.detached();
});
