import {durations,longPeriod} from './round-window.v1.mjs';

const symbols=Object.freeze(['BTC','ETH','SOL','XRP','HYPE','BNB','DOGE']);
const longSymbols=Object.freeze(['BTC']);
export function symbolsFor(period){
  if(!Object.hasOwn(durations,period))return [];
  return longPeriod(period)?longSymbols:symbols;
}
