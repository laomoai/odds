// Explanations use the exact cause reported by the current round, never an inferred order book.
const reasons={
 phase:['正在换场','等新一轮盘口加载，旧一轮报价不会沿用。'],
 publish:['市场尚未发布','等 Polymarket 发布新一轮。刷新不会加快市场发布。'],
 closed:['本场已停止接单','等下一场，或切换到仍有报价的场次。'],
 paused:['本场暂不接单','到 Polymarket 核对该场是否开放，或切换场次。'],
 empty:['这边暂无卖单','先看官方卖盘。等出现卖单，Odds 才能计算买入赔率。'],
 shallow:['卖盘不足以估算 1 U','到官方盘口看每档可买份数；不要把空白当成价格。'],
 fee:['费率尚未同步','等费率返回再看含费赔率，当前不显示估算。'],
 book:['盘口数据暂不可用','稍后自动重试。急着核对可打开官方盘口。'],
 market:['市场资料暂不可用','等下一次同步；若持续异常，先用官方页面确认。'],
 stale:['没有足够新的报价','等自动更新或点「重新检查」。不要拿上一笔显示的价格当现价。'],
 source:['本轮数据还没取到','等几秒，或点「重新检查」。'],
 rate:['报价接口暂时限流','先等自动重试，不要连续刷新；必要时到官方盘口核对。'],
 http:['报价接口暂不可用','等自动重试；若持续异常，先用官方盘口核对。'],
 request:['报价请求未完成','检查网络，或点「重新检查」。不能据此判断有没有挂单。'],
 timeout:['报价请求超时','等自动重试或查看官方盘口；暂不能判断挂单情况。'],
 invalid:['收到的报价无法核实','本页不会显示未核实的数据。稍后重试，或查官方盘口。'],
};
const sourceCodes=new Map([
 ['正在换轮','phase'],['等待本轮发布','publish'],['本轮已停止接单','closed'],['本轮暂不接单','paused'],
 ['暂无卖单','empty'],['卖盘深度不足','shallow'],['等待费率','fee'],['盘口暂不可用','book'],['市场资料暂不可用','market'],['暂无新报价','stale']
]);
export function diagnoseQuote({issue, bookText, hasQuote=false, currentSnapshot=false, snapshotReceived=false, snapshotFresh=false}={}){
 let code=Object.hasOwn(reasons,issue)?issue:null;
 if(!code&&snapshotReceived&&!currentSnapshot)code='phase';
 if(!code&&currentSnapshot&&!snapshotFresh)code='stale';
 if(!code&&hasQuote)code='stale';
 if(!code)code=sourceCodes.get(bookText)||'source';
 const [reason,advice]=reasons[code];
 return {code,reason,advice};
}
export function quoteCoverageText({state,live,total,missing}){
 if(!total)return {badge:'无自选',summary:'当前筛选没有自选场次。',help:'切换周期，或在「设置」添加自选。'};
 if(state==='healthy')return {badge:'LIVE',summary:'当前 '+live+' / '+total+' 个方向有实时报价。',help:'UP、DOWN 分别计数，只统计当前卡片。'};
 const n=missing.reduce((x,z)=>x+z.sides.length,0);
 return {badge:live===0&&state!=='retry'?'报价待同步':'缺 '+n+' 项',summary:'当前 '+live+' / '+total+' 个方向有报价，'+n+' 个暂缺。',help:'只统计当前筛选的卡片。空白不等于价格为 0。'};
}

