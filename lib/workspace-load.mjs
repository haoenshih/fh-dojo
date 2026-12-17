// One request group per identity. Slow responses are not superseded by polls.
export function createLoadCoordinator(){
 let active=null;
 const cancel=()=>{const old=active;active=null;old?.controller.abort()};
 return {cancel,run(key,task){
  if(active?.key===key)return active.promise;
  cancel();
  const job={key,controller:new AbortController(),promise:null};active=job;
  job.promise=Promise.resolve().then(()=>task({signal:job.controller.signal,isCurrent:()=>active===job&&!job.controller.signal.aborted})).finally(()=>{if(active===job)active=null});
  return job.promise;
 }};
}
export const errorMessage=e=>e?.message||String(e||'未知錯誤');
export function withDeadline(fn,ms=18000,parentSignal){
 const controller=new AbortController();
 return new Promise((resolve,reject)=>{
  let settled=false,timer;
  function finish(ok,value){if(settled)return;settled=true;clearTimeout(timer);parentSignal?.removeEventListener('abort',cancel);ok?resolve(value):reject(value)}
  function cancel(){controller.abort();finish(false,Error('讀取已取消'))}
  if(parentSignal?.aborted){cancel();return}
  parentSignal?.addEventListener('abort',cancel,{once:true});
  timer=setTimeout(()=>{controller.abort();finish(false,Error('連線逾時，請重新確認或檢查網路。'))},ms);
  Promise.resolve().then(()=>fn(controller.signal)).then(v=>finish(true,v),e=>finish(false,e));
 });
}
export const TABLES=['stores','events','profiles','entries','matches','staff','teams','team_requests','friends','memberships','event_teams','event_team_members','heats','heat_entries'];
const ORDER={entries:['event_id','player_id'],team_requests:['team_id','player_id'],friends:['sender','receiver'],memberships:['player_id'],event_teams:['event_id','captain_id'],event_team_members:['event_id','player_id'],heat_entries:['heat_id','player_id']};
export async function loadTable(db,name,{signal,timeout=18000,ownUser}={}){
 try{
  return await withDeadline(async abort=>{
   const rows=[];
   for(let offset=0;offset<50000;offset+=500){
    if(abort.aborted)throw Error('讀取已取消');
    let q=db.from(name).select('*');
    if(ownUser)q=q.eq('user_id',ownUser);
    for(const col of ORDER[name]||['id'])q=q.order(col);
    const r=await q.range(offset,offset+499).abortSignal(abort);
    if(r.error)throw r.error;
    if(!Array.isArray(r.data))throw Error('資料庫回應格式錯誤');
    rows.push(...r.data);
    if(r.data.length<500)return {data:rows,error:null};
   }
   throw Error('資料量超過本版讀取上限，請改用伺服器分頁。');
  },timeout,signal);
 }catch(e){return {data:[],error:{message:errorMessage(e)}}}
}
// Supabase transport: abort stalled HTTP requests while preserving caller aborts.
export function makeTimedFetch(fetcher=(...args)=>globalThis.fetch(...args),timeout=18000){
 return (input,init={})=>withDeadline(signal=>fetcher(input,{...init,signal}),timeout,init.signal||input?.signal);
}
// RPC may wait for auth before entering HTTP, so reads have their own deadline.
export function readRpc(db,name,args,signal,timeout=16000){
 return withDeadline(abort=>db.rpc(name,args).abortSignal(abort),timeout,signal);
}
