import {durations,longPeriod,roundWindow} from './round-window.v1.mjs';

// Anchor parity to the market clock, never to the leftmost visible candle.
// NY 4h opens at UTC+4/5 modulo a day, daily at 16/17 UTC, including DST.
export function bands(period,from,to){
  const step=durations[period],out=[];
  if(!step||!Number.isFinite(from)||!Number.isFinite(to))return out;
  let t=Math.floor(from);
  while(t<to){
    const {start,end}=roundWindow(period,t*1000);
    if(end<=t)break;
    if(Math.round(start/step)%2!==0)out.push([start,end]);
    t=end;
  }
  return out;
}

export function attachRoundBands(series){
  let scale,refresh,state,cache;
  function paint({context:ctx,bitmapSize,horizontalPixelRatio:ratio}){
    if(!state||!scale)return;
    const {period,first,span,dark}=state;
    const zero=scale.logicalToCoordinate(0),one=scale.logicalToCoordinate(1);
    if(zero==null||one==null||one<=zero)return;
    // K-line timestamps are opens, but Lightweight Charts places them at bar centres.
    const px=(one-zero)*ratio,origin=zero*ratio-px/2;
    const speed=px/span, width=bitmapSize.width;
    const from=first-origin/speed,to=from+width/speed;
    const size=durations[period]*speed;
    ctx.save();
    ctx.fillStyle=dark?'#76a8ff':'#397cff';
    ctx.globalAlpha=dark ? .085 : .06;
    if(size<1){
      // A pair narrower than two physical pixels cannot resolve as alternating bands.
      ctx.globalAlpha*=.5;
      ctx.fillRect(0,0,width,bitmapSize.height);
    }else{
      if(!cache||cache.period!==period||from<cache.from||to>cache.to){
        const pad=longPeriod(period)?Math.min(86400,to-from):to-from;
        cache={period,from:from-pad,to:to+pad,rows:bands(period,from-pad,to+pad)};
      }
      for(const [a,b] of cache.rows){
        if(b<=from||a>=to)continue;
        const left=Math.round((a-from)*speed),right=Math.round((b-from)*speed);
        ctx.fillRect(left,0,right-left,bitmapSize.height);
      }
    }
    ctx.restore();
  }
  const renderer={draw(target){target.useBitmapCoordinateSpace(paint)}};
  const views=[{zOrder:()=>'bottom',renderer:()=>renderer}];
  series.attachPrimitive({
    attached({chart,requestUpdate}){scale=chart.timeScale();refresh=requestUpdate},
    detached(){scale=refresh=cache=null},
    paneViews:()=>views,
  });
  return (period,first,span,dark,visible=true)=>{
    if(!visible){
      if(state){state=null;refresh?.();}
      return;
    }
    if(!durations[period]||!Number.isFinite(first)||!(span>0))return;
    if(state&&state.period===period&&state.first===first&&state.span===span&&state.dark===dark)return;
    state={period,first,span,dark};
    refresh?.();
  };
}
