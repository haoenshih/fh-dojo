export const activeDojoOptions=stores=>(stores||[]).filter(s=>s.active!==false);
export const archivedDojoOptions=stores=>(stores||[]).filter(s=>s.active===false);
export const visibleStoreSelection=(id,stores)=>activeDojoOptions(stores).some(s=>s.id===id)?id:'all';
export const dojoSuffix=id=>String(id||'').slice(-8);
export function canPurgeDojo(store,preview,name,suffix,reason,ack){
 return !!(store?.active===false&&preview?.store_id===store.id&&!preview.blocked&&name===store.name&&suffix===dojoSuffix(store.id)&&reason.trim()&&reason.trim().length<=500&&ack);
}
