import assert from 'node:assert/strict';
import {previewSide} from '../public/recovery-preview.v1.mjs';
import {roundWindow} from '../public/round-window.v1.mjs';
import {assets} from '../worker.mjs';

const now=1797219020000;
for(const symbol of assets)for(const period of symbol==='BTC'?['15m','1h','4h','1d']:['15m','1h']){
  const ctx={symbol,period,condition:'market',budget:10,now};
  const book={checkedAt:now,minOrder:5,tick:.01,asks:[[.73,50]]};
  const snapshot={...roundWindow(period,now),symbol,period,condition:'market',fee:.01,
    sides:{up:book,down:{...book,asks:[[.28,60]]}}};
  const price=(overrides={},change={})=>previewSide({...snapshot,...overrides},{...ctx,...change},'up');
  assert.equal(price().price,.98);
  assert.equal(previewSide(snapshot,ctx,'down').price,.38);
  for(const bad of [{symbol:'OTHER'},{condition:'next'},{period:'other'},{start:0},{end:0}])
    assert.equal(price(bad).ask,undefined);
  assert.equal(price({},{now:now+12500}).ask,undefined);
  assert.equal(price({},{budget:1}).reason,'不足 5 份');
  assert.equal(price({fee:null}).reason,'等待费率');
  book.asks=[[.4,5]];
  assert.equal(price().reason,'深度不足');
  book.asks.push([.5,20]);
  assert.equal(price({fee:0}).held,21);
  assert.ok(price().held<21);
  book.asks=[[.9,100]];
  assert.equal(price().reason,'无法回本');
}
