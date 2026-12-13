const rpcHosts=['https://polygon.drpc.org','https://polygon-bor-rpc.publicnode.com'];
const contracts={v1:'0x4D97DCd97eC945f40cF65F87097ACe5EA0476045',v2:'0x006F54F7f9A22e0000CC2AB60031000000ae9fEF'};
const hex=x=>BigInt(x).toString(16).padStart(64,'0');
const isId=x=>typeof x==='string'&&/^\d{1,78}$/.test(x)&&BigInt(x)<(1n<<256n);
export function ledger(m,ids){
  if(!m||!Object.hasOwn(contracts,m.version)||!ids.every(isId)||ids.length!==2||ids[0]===ids[1])return null;
  if(m.version==='v2'){
    let current;try{current=Array.isArray(m.positionIds)?m.positionIds:JSON.parse(m.positionIds);}catch{return null;}
    if(!Array.isArray(current)||current.length!==2||!ids.every(i=>current.includes(i)))return null;
  }
  return contracts[m.version];
}
export function balanceCalldata(wallet,ids){
  if(!/^0x[0-9a-f]{40}$/i.test(wallet)||ids.length!==2||!ids.every(isId))return null;
  return '0x4e1273f4'+hex(64)+hex(160)+hex(2)+wallet.slice(2).toLowerCase().padStart(64,'0').repeat(2)+hex(2)+ids.map(hex).join('');
}
export function parseBalances(data){
  if(typeof data!=='string'||!/^0x[0-9a-f]{256}$/i.test(data)||BigInt('0x'+data.slice(2,66))!==32n||BigInt('0x'+data.slice(66,130))!==2n)return null;
  const v=[130,194].map(o=>BigInt('0x'+data.slice(o,o+64)));
  if(v.some(x=>x>BigInt(Number.MAX_SAFE_INTEGER)))return null;
  return v.map(x=>Number(x)/1e6);
}
const cooldown=new Map();
async function rpc(host,method,params,ms){
  const res=await fetch(host,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),redirect:'manual',signal:AbortSignal.timeout(ms)});
  if(res.status===429){
    const raw=res.headers.get('Retry-After');const seconds=raw&&/^\d+$/.test(raw)?+raw:60;
    cooldown.set(host,Date.now()+1000*Math.max(10,Math.min(3600,seconds)));
  }
  if(!res.ok)throw new Error('Polygon RPC HTTP '+res.status);
  const v=await res.json();
  if(v?.error||!Object.hasOwn(v??{},'result'))throw new Error('RPC result '+String(v?.error?.code??'missing'));
  return v.result;
}
export async function polygonPositions(wallet,ids,contract,diagnostic=[]){
  const data=balanceCalldata(wallet,ids);
  if(!data||!Object.values(contracts).includes(contract))return null;
  for(const [i,host] of rpcHosts.entries()){
    if(Date.now()<(cooldown.get(host)??0)){diagnostic.push('cooldown');continue;}
    try{
      const timeout=i===0?2400:2700;
      const sizes=parseBalances(await rpc(host,'eth_call',[{to:contract,data},'latest'],timeout));
      if(sizes)return {sizes,queriedAt:Date.now()};
      diagnostic.push('malformed balance');
    }catch(e){diagnostic.push(/^(Polygon RPC HTTP \d+|RPC result [-0-9]+|RPC result missing)$/.test(e.message)?e.message:e.name);}
  }
  return null;
}
