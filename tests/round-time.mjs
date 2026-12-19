import test from 'node:test';
import assert from 'node:assert/strict';
import {roundWindow,verifiedRound,createRoundClock,snapshotMatches} from '../public/round-time.v1.mjs';
const t=Date.parse('2026-12-15T06:00:00Z');
test('1h and 15m exact UTC boundary, including last millisecond',()=>{
  for(const [p,d] of [['1h',3600],['15m',900]]){
    assert.deepEqual(roundWindow(p,t-1),{start:t/1000-d,end:t/1000});
    assert.deepEqual(roundWindow(p,t),{start:t/1000,end:t/1000+d});
  }
});
test('ET DST, date rollover and repeated hour are different UTC instants',()=>{
  for(const [a,b] of [['2026-11-01T01:30:00-04:00','2026-11-01T01:30:00-05:00'],['2026-03-08T01:59:59-05:00','2026-03-08T03:00:00-04:00'],['2026-12-31T23:59:59-05:00','2027-01-01T00:00:00-05:00']])assert.equal(roundWindow('1h',Date.parse(b)).start-roundWindow('1h',Date.parse(a)).start,3600);
});
test('official eventStartTime fallback, no listing date substitution or conflicting fields',()=>{
  const start=t/1000,end=start+3600,m={eventStartTime:'2026-12-15T01:00:00-05:00',endDate:'2026-12-15T07:00:00Z'};
  assert(verifiedRound({},m,start,end));assert(verifiedRound({startTime:'2026-12-15T06:00:00Z'},m,start,end));
  assert(!verifiedRound({startTime:'2026-12-15T05:00:00Z'},m,start,end));
  assert(!verifiedRound({}, {...m,eventStartTime:'2026-12-15T06:00:00'},start,end));
  assert(!verifiedRound({}, {startDate:m.eventStartTime,endDate:m.endDate},start,end));
  assert(!verifiedRound({}, {...m,endDate:'2026-12-15T08:00:00Z'},start,end));
});
test('slow Worker request does not advance countdown by half RTT',()=>{
  let wall=t+500000,mono=0;const c=createRoundClock({wall:()=>wall,mono:()=>mono});
  mono=8000;assert(c.observe(t-100));assert.equal(c.now(),t-100);mono+=99;assert.equal(roundWindow('1h',c.now()).end,t/1000);mono++;assert.equal(roundWindow('1h',c.now()).start,t/1000);
});
test('clock ignores late older parallel response and local clock jumps',()=>{
  let wall=t,mono=0;const c=createRoundClock({wall:()=>wall,mono:()=>mono});
  c.observe(t);mono=2000;wall+=86400000;assert.equal(c.now(),t+2000);assert(!c.observe(t-500));assert.equal(c.now(),t+2000);assert(c.observe(t+1000));assert.equal(c.now(),t+2000);
});
test('old or inconsistent snapshot rejected at rollover',()=>{
  const a={start:t/1000-3600,end:t/1000,serverAt:t-1};assert(snapshotMatches(a,'1h',t-1));assert(!snapshotMatches(a,'1h',t));assert(!snapshotMatches({...a,serverAt:t},'1h',t-1));assert(!snapshotMatches({...a,start:a.start+1},'1h',t-1));
});

test('same cutoff is not same market; long windows remain intact',()=>{
 const now=Date.parse('2026-12-14T23:50:00Z'), short=roundWindow('15m',now), hour=roundWindow('1h',now);
 assert.equal(short.end,hour.end);assert.notEqual(short.start,hour.start);
 assert(!snapshotMatches({...short,serverAt:now},'1h',now));
 assert(snapshotMatches({...hour,serverAt:now},'1h',now));
 for(const p of ['4h','1d']){const r=roundWindow(p,now);assert(snapshotMatches({...r,serverAt:now},p,now));assert(!snapshotMatches({...r,serverAt:now},p,r.end*1000));}
});
