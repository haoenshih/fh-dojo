// Client memory only, no raw addresses, tokens, request bodies, errors or names.
const AREAS=['auth','query','rpc','storage','other','network'];
const KINDS=['slow','timeout','offline','client','server','network'];
export const MONITOR_LABELS={auth:'登入驗證',query:'資料查詢',rpc:'資料庫程序',storage:'圖片儲存',other:'其他連線',network:'網路',slow:'耗時過長',timeout:'連線逾時',offline:'裝置離線',client:'HTTP 4xx',server:'HTTP 5xx',ok:'成功',cancel:'已取消'};
export function requestArea(input){
 try{const p=new URL(typeof input==='string'?input:input?.url||String(input)).pathname;
  if(/^\/rest\/v1\/rpc\/fh_ops_(report|dashboard|probe)$/.test(p))return null;
  if(p.startsWith('/auth/v1/'))return 'auth';if(p.startsWith('/rest/v1/rpc/'))return 'rpc';if(p.startsWith('/rest/v1/'))return 'query';if(p.startsWith('/storage/v1/'))return 'storage';
 }catch{}return 'other';
}
export function observeHttp({area,ms,status,error,cancelled,online=true}){
 if(!area||cancelled)return null;
 const duration=Math.min(120000,Math.max(0,Math.round(ms)));
 const kind=error?(!online?'offline':/逾時|timeout/i.test(error?.message||String(error))?'timeout':'network'):status>=500?'server':status>=400?'client':duration>=2500?'slow':'ok';
 return {area:AREAS.includes(area)?area:'other',kind,ms:duration,status:Number.isInteger(status)&&status>=100&&status<=599?status:null};
}
export function createMonitor({capacity=120,now=Date.now}={}){
 let rows=[],pending=[],seq=0,listeners=new Set;
 const emit=()=>{for(const fn of listeners)try{fn()}catch{}};
 return {
  record(sample){if(!sample||!AREAS.includes(sample.area)||!['ok',...KINDS].includes(sample.kind))return;const row={id:++seq,at:now(),area:sample.area,kind:sample.kind,ms:Math.min(120000,Math.max(0,Math.round(sample.ms)||0)),status:sample.status??null};rows=[...rows,row].slice(-Math.max(1,capacity));if(KINDS.includes(row.kind))pending=[...pending.slice(-119),row];emit()},
  snapshot:()=>rows,clear(){rows=[];pending=[];emit()},
  subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},
  batch(){const grouped=new Map;for(const r of pending){const k=r.area+':'+r.kind;const item=grouped.get(k)||{area:r.area,kind:r.kind,count:0,max_ms:0};item.count++;item.max_ms=Math.max(item.max_ms,r.ms);grouped.set(k,item)}
   const items=[...grouped.values()].sort((a,b)=>b.count-a.count||b.max_ms-a.max_ms).slice(0,8);const keys=new Set(items.map(r=>r.area+':'+r.kind));return {samples:items,ids:pending.filter(r=>keys.has(r.area+':'+r.kind)).map(r=>r.id)}},
  acknowledge(ids){const s=new Set(ids);pending=pending.filter(r=>!s.has(r.id))}
 };
}
export const opsMonitor=createMonitor();
export function monitorSummary(rows){const durations=rows.filter(r=>r.area!=='network').map(r=>r.ms).sort((a,b)=>a-b);return {count:rows.length,failures:rows.filter(r=>!['ok','slow'].includes(r.kind)).length,slow:rows.filter(r=>r.kind==='slow').length,median:durations.length?durations[Math.floor((durations.length-1)*.5)]:null,p95:durations.length?durations[Math.ceil(durations.length*.95)-1]:null}}
