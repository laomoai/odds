export function roundReference(previous,sample,{key,start,end,now,holdMs=45000}){
  const valid=x=>x?.key===key&&x.start===start&&x.end===end&&
    Number.isFinite(x.price)&&x.price>0&&Number.isFinite(x.at)&&
    x.at>=start*1000&&x.at<end*1000&&now-x.at>=-2500&&now-x.at<holdMs;
  const fresh=valid(sample)&&now-sample.at<16000;
  if(fresh&&(!valid(previous)||sample.at>=previous.at))return {...sample,status:'live'};
  return valid(previous)?{...previous,status:'held'}:null;
}
