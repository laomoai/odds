// Only exchange-acknowledged 75% requests. No storage shared with the submission latch.
const name='odds-recovery-history-v1';
let dbPromise,failed=false;
const early=new Map();
function problem(){failed=true;document.dispatchEvent(new Event('odds-journal-error'))}
function db(){
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
  const req=indexedDB.open(name,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('orders',{keyPath:['wallet','condition','id']}).createIndex('wallet','wallet');
  req.onerror=req.onblocked=()=>reject(Error('storage'));
  req.onsuccess=()=>resolve(req.result);
 });
 return dbPromise;
}
function key(r){return [r.wallet,r.condition,r.id]}
function apply(r,event){
 if(!event||r.asset!==event.asset||event.qty>r.shares+1e-6||event.qty<(r.matched??0))return;
 r.matched=event.qty;
 if(event.cancelled)r.cancelled=true;
}
async function write(row,create){
 const conn=await db(),tx=conn.transaction('orders','readwrite'),s=tx.objectStore('orders');
 tx.onabort=problem;
 const get=s.get(key(row));
 get.onsuccess=()=>{
  const prev=get.result;
  if(create&&prev)return;
  if(!create&&!prev){
   if(early.size>=64)early.delete(early.keys().next().value);
   const k=JSON.stringify(key(row)),old=early.get(k);
   if(!old||old.qty<=row.qty)early.set(k,row);
   return;
  }
  const k=JSON.stringify(key(row)),next=prev||row;
  apply(next,create?early.get(k):row);early.delete(k);
  s.put(next);
  tx.oncomplete=()=>document.dispatchEvent(new Event('odds-journal-change'));
 };
}
export function accepted(t,q,id,status,at){
 const {wallet,symbol,period,asset,side,size,goal,manual,fee}=t;
 return write({wallet:wallet.toLowerCase(),condition:t.condition.toLowerCase(),id,at,end:t.end*1000,
  symbol,period,asset,side,size,goal,manual,fee,shares:q.shares,cents:q.cents,status},true).catch(problem);
}
export function observe(wallet,e){
 if(e.side!=='SELL'||typeof e.id!=='string'||!e.id||typeof e.market!=='string'||!e.asset_id||
  e.size_matched==null||e.size_matched===''||!Number.isFinite(+e.size_matched)||+e.size_matched<0)return;
 return write({wallet:wallet.toLowerCase(),condition:e.market.toLowerCase(),id:e.id,asset:e.asset_id,
  qty:+e.size_matched,cancelled:e.type==='CANCELLATION'},false).catch(problem);
}
export async function history(wallet){
 if(failed)throw Error('storage');
 const conn=await db();
 return new Promise((resolve,reject)=>{
  const req=conn.transaction('orders').objectStore('orders').index('wallet').getAll(wallet.toLowerCase());
  req.onsuccess=()=>resolve(req.result.filter(r=>r.wallet===wallet.toLowerCase()&&
   typeof r.id==='string'&&typeof r.condition==='string'&&typeof r.asset==='string'&&['up','down'].includes(r.side)&&
   [r.at,r.end,r.goal,r.size,r.shares,r.cents].every(Number.isFinite)));
  req.onerror=()=>reject(Error('storage'));
 });
}
