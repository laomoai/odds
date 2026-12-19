export const escapeHtml=x=>String(x??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
export function reviewScope(rows,scope,query){
 const q=query.trim().toLowerCase();
 return rows.filter(r=>(scope==='all'||r.category===scope||r.period===scope||r.symbol===scope)&&(!q||[r.title,r.symbol,r.slug,r.category,r.period].some(v=>v?.toLowerCase().includes(q))));
}
export function reviewMetrics(rows){
 const add=(rs,f)=>rs.length?rs.reduce((s,r)=>s+f(r),0):null;
 const values=k=>rows.filter(r=>Number.isFinite(r[k]));
 const pnl=values('pnl'), total=add(pnl,r=>r.pnl),decided=values('officialPnl').filter(r=>r.officialPnl!==0);
 const curve=[0], timed=new Map(),cat=new Map();
 for(const r of rows){
   const d=cat.get(r.category)??{category:r.category,n:0,pnl:null};
   d.n++;if(r.pnl!==null)d.pnl=(d.pnl??0)+r.pnl;cat.set(r.category,d);
   for(const p of r.pnlEvents)timed.set(p.at,(timed.get(p.at)??0)+p.pnl);
 }
 for(const [,v] of [...timed].sort((a,b)=>a[0]-b[0]))curve.push(curve.at(-1)+v);
 return {pnl:total,curve,count:pnl.length,marked:add(values('marked'),r=>r.marked),pending:add(values('pendingValue'),r=>r.pendingValue),
   winRate:decided.length?100*decided.filter(r=>r.officialPnl>0).length/decided.length:null,categories:[...cat.values()].sort((a,b)=>b.n-a.n)};
}

