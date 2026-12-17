export const ROLE_LABELS={owner:'平台管理員',manager:'店家管理員',referee:'裁判'};
export function staffAccess(rows,userId){
 const own=userId?rows.filter(r=>r.user_id===userId):[];
 const owner=own.some(r=>r.role==='owner');
 const manage=store=>!!store&&(owner||own.some(r=>r.store_id===store&&r.role==='manager'));
 const score=store=>!!store&&(manage(store)||own.some(r=>r.store_id===store&&r.role==='referee'));
 return {owner,own,manage,score,canAdmin:owner||own.some(r=>r.role==='manager'),canReferee:owner||own.some(r=>r.role==='manager'||r.role==='referee')};
}
export function scopedStores(stores,access,tab,includeRemoved=false){
 return stores.filter(s=>((includeRemoved&&access.owner)||s.active!==false)&&(tab==='admin'?access.manage(s.id):access.score(s.id)));
}
export function activeStaffStore(stores,desired){return stores.find(s=>s.id===desired)||stores[0]||null}
export function staffEvents(events,store,tab){return store?events.filter(e=>e.store_id===store&&(tab!=='referee'||e.status==='running')).slice().sort((a,b)=>String(a.starts_at||'').localeCompare(String(b.starts_at||''))||a.id.localeCompare(b.id)):[]}
export function currentByStation(rows,station='all'){
 const sorted=rows.filter(r=>r.status==='pending').slice().sort((a,b)=>a.round-b.round||a.position-b.position);
 return sorted.filter((r,i)=>sorted.findIndex(x=>x.station===r.station)===i&&(station==='all'||String(r.station)===String(station)));
}
export function storeMetrics(data,id){
 const events=staffEvents(data.events,id,'admin'),ids=new Set(events.map(e=>e.id)),running=new Set(events.filter(e=>e.status==='running').map(e=>e.id));
 return {open:events.filter(e=>e.status==='open').length,running:running.size,entries:data.entries.filter(e=>ids.has(e.event_id)).length,pending:[...data.matches,...(data.heats||[])].filter(m=>running.has(m.event_id)&&m.status==='pending').length};
}
export function mayChangeAssignment(access,store,row,userId){return access.manage(store)&&row.store_id===store&&row.user_id!==userId&&row.role!=='owner'&&(access.owner||row.role==='referee')}
