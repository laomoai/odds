import test from 'node:test';import assert from 'node:assert/strict';
import {chartTime,chartZone} from '../public/chart-time.v1.mjs';
test('screenshot match: same instant in chart zone and title zone',()=>{
 const a=Date.parse('2026-12-15T14:00:00Z'),b=a+3600000,t=a+2460000;
 assert.equal(chartTime('shanghai').sec(t),'22:41:00');
 assert.equal(chartTime('et').range(a/1000,b/1000),'12/15 09:00–10:00 ET');
 assert.equal(chartTime('shanghai').range(a/1000,b/1000),'12/15 22:00–23:00 UTC+8');
});
test('ET uses summer rules and UTC+8 dates change at local midnight',()=>{
 const a=Date.parse('2026-07-05T14:00:00Z'), w=Date.parse('2026-12-15T15:00:00Z');
 assert.equal(chartTime('et').hour(a),'10:00');assert.equal(chartTime('utc').hour(a),'14:00');
 assert.equal(chartTime('shanghai').range(w/1000,w/1000+3600),'12/15 23:00–12/16 00:00 UTC+8');
 assert.equal(chartZone('constructor'),'shanghai');
});
