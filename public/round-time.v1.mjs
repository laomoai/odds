import {roundWindow} from './round-window.v1.mjs';
export {roundWindow};
const instant=value=>typeof value==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)?Date.parse(value):NaN;
export function verifiedRound(event,market,start,end){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start)return false;
  const starts=[event?.startTime,market?.eventStartTime].filter(v=>v!==undefined&&v!==null&&v!=='');
  return starts.length>0&&starts.every(v=>instant(v)===start*1000)&&instant(market?.endDate)===end*1000;
}
// serverAt is stamped at response creation, not at request receipt. A midpoint
// using the entire request RTT incorrectly includes upstream processing time.
export function createRoundClock({wall=()=>Date.now(),mono=()=>performance.now()}={}){
  let anchor=null,lastServer=-Infinity;
  const now=()=>anchor?anchor.at+Math.max(0,mono()-anchor.received):wall();
  return {now,observe(serverAt){
    if(!Number.isSafeInteger(serverAt)||serverAt<=0||serverAt<lastServer)return false;
    const received=mono();
    const at=anchor?Math.max(serverAt,anchor.at+Math.max(0,received-anchor.received)):serverAt;
    anchor={at,received};lastServer=serverAt;return true;
  }};
}
export function snapshotMatches(data,period,now){
  if(!data||!Number.isFinite(data.serverAt))return false;
  const window=roundWindow(period,now);
  if(!window)return false;
  const {start,end}=window;
  return data.start===start&&data.end===end&&data.serverAt>=start*1000&&data.serverAt<end*1000;
}
