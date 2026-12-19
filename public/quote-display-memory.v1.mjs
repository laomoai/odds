// Display only. Execution/valuation and health checks still use verified fresh data.
export function rememberRoundSample(previous, next, start, end, now){
  if(now<start*1000||now>=end*1000)return null;
  const last=previous?.start===start&&previous.end===end?previous:null;
  if(!Number.isFinite(next?.at)||next.at<start*1000||next.at>=end*1000||next.at>now+2500||last&&next.at<=last.at)return last;
  return {...next,start,end};
}
