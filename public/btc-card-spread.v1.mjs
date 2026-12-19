import {validatedTwap} from './official-twap.v1.mjs';
import {roundWindow} from './round-window.v1.mjs';
export function btcTargetInRound(row,p,now){
  const w=roundWindow(p,now);
  return w&&row?.source==='polymarket'&&row.symbol==='BTC'&&row.period===p&&
    row.start===w.start&&row.end===w.end&&row.eventSlug==='btc-updown-'+p+'-'+w.start&&
    Number.isFinite(row.price)&&row.price>0?row:null;
}
export function btcCardSpread(bundle,p,now){
  const target=btcTargetInRound(bundle?.targets?.[p],p,now);
  const tick=target?validatedTwap(bundle.tick,target.start,target.end,now):null;
  return {target,tick,delta:tick?tick.price-target.price:null};
}
const fixed=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export function cardSpreadLabel(delta){
  if(!Number.isFinite(delta))return {text:'—',sign:'flat'};
  const amount=fixed.format(Math.abs(delta));
  const prefix=amount==='0.00'?'':delta>0?'+':'−';
  return {text:prefix+'$'+amount,sign:prefix==='+'?'up':prefix==='−'?'down':'flat'};
}
