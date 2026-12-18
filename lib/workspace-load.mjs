import {requestArea,observeHttp,opsMonitor} from './ops-monitor.mjs';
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
export function withDeadline(fn,ms=18000,parentSignal,onTimeout){
 const controller=new AbortController();
 return new Promise((resolve,reject)=>{
  let settled=false,timer;
  function finish(ok,value){if(settled)return;settled=true;clearTimeout(timer);parentSignal?.removeEventListener('abort',cancel);ok?resolve(value):reject(value)}
  function cancel(){controller.abort();finish(false,Error('讀取已取消'))}
  if(parentSignal?.aborted){cancel();return}
  parentSignal?.addEventListener('abort',cancel,{once:true});
  timer=setTimeout(()=>{try{onTimeout?.()}catch{}controller.abort();finish(false,Error('連線逾時，請重新確認或檢查網路。'))},ms);
  Promise.resolve().then(()=>fn(controller.signal)).then(v=>finish(true,v),e=>finish(false,e));
 });
}
export const TABLES=['stores','events','profiles','entries','matches','staff','teams','team_requests','friends','memberships','event_teams','event_team_members','heats','heat_entries'];
// The schema intentionally grants these only to authenticated users. Never query them as a guest.
export const PRIVATE_TABLES=new Set(['staff','friends','memberships']);
export function workspaceTables(identity,portal='player'){
 return TABLES.filter(name=>identity==='guest'?!PRIVATE_TABLES.has(name):!(portal==='player'&&name==='staff'));
}
// At most two workspace table requests run at once. The role check happens before this batch.
export async function loadWorkspaceTables(db,{identity,portal,signal,concurrency=2,budget=25000,own={data:[],error:null},cache=null}={}){
 const names=workspaceTables(identity,portal),results=Object.fromEntries(TABLES.map(name=>[name,{data:[],error:null}]));
 if(identity!=='guest'&&portal==='player')results.staff=own;
 const group=new AbortController(),abort=()=>group.abort();
 if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(()=>{opsMonitor.record({area:'query',kind:'timeout',ms:budget});abort()},budget);
 let cursor=0;
 for(const name of names)results[name]={data:[],error:{message:'本次資料讀取尚未完成（連線逾時）'}};
 const worker=async()=>{while(!group.signal.aborted&&cursor<names.length){const name=names[cursor++],key=identity+':'+portal+':'+name;const hit=name==='profiles'&&portal==='player'?cache?.get(key):null;if(hit){results[name]=hit;continue}results[name]=await loadTable(db,name,{signal:group.signal});if(name==='profiles'&&portal==='player'&&!results[name].error&&!group.signal.aborted)cache?.set(key,results[name])}};
 try{await Promise.all(Array.from({length:Math.max(1,Math.min(2,concurrency,names.length))},worker));return results}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
}
// Schedule after completion, coalesce realtime hints and stop automatic reads in hidden tabs.
export function startRefreshLoop(load,{interval=30000,maxDelay=120000,debounce=400,documentRef=typeof document==='undefined'?null:document,windowRef=typeof window==='undefined'?null:window}={}){
 let stopped=false,running=false,dirty=false,failures=0,timer,due=0;
 const visible=()=>!documentRef?.hidden&&windowRef?.navigator?.onLine!==false;
 const clear=()=>{clearTimeout(timer);timer=null;due=0};
 const schedule=ms=>{clear();if(!stopped&&visible()){due=Date.now()+ms;timer=setTimeout(tick,ms)}};
 function request(){if(stopped||!visible())return;if(running){dirty=true;return}if(timer&&(failures||due<=Date.now()+debounce))return;schedule(debounce)}
 async function tick(){if(stopped||!visible()||running)return;clear();running=true;dirty=false;
  let ok=false;try{ok=await load()!==false}catch{}finally{running=false}
  if(stopped)return;
  failures=ok?0:Math.min(6,failures+1);
  const base=typeof interval==='function'?interval():interval;
  schedule(ok&&dirty?debounce:Math.min(maxDelay,base*2**failures));
 }
 function retry(){if(stopped||!visible())return;failures=0;if(running){dirty=true;return}schedule(0)}
 function changed(){if(visible())request();else clear()}
 function online(){retry()}
 function offline(){clear()}
 documentRef?.addEventListener('visibilitychange',changed);windowRef?.addEventListener('online',online);windowRef?.addEventListener('offline',offline);tick();
 return {request,retry,stop(){stopped=true;clear();documentRef?.removeEventListener('visibilitychange',changed);windowRef?.removeEventListener('online',online);windowRef?.removeEventListener('offline',offline)}};
}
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
  },timeout,signal,()=>opsMonitor.record({area:'query',kind:'timeout',ms:timeout}));
 }catch(e){return {data:[],error:{message:errorMessage(e)}}}
}
// Supabase transport: abort stalled HTTP requests while preserving caller aborts.
export function makeTimedFetch(fetcher=(...args)=>globalThis.fetch(...args),timeout=18000,maxConcurrent=4,observer=null){
 let active=0;const queue=[];
 function drain(){while(active<maxConcurrent&&queue.length){const job=queue.shift();if(job.signal.aborted)job.abort();else job.start()}}
 function queued(input,init,signal){return new Promise((resolve,reject)=>{
  let started=false,settled=false;
  const finish=(ok,value)=>{if(settled)return;settled=true;signal.removeEventListener('abort',abort);if(started)active--;else{const i=queue.indexOf(job);if(i>=0)queue.splice(i,1)};ok?resolve(value):reject(value);drain()};
  const abort=()=>finish(false,Error('讀取已取消'));
  const job={signal,abort,start(){if(settled)return;started=true;active++;Promise.resolve().then(()=>{if(signal.aborted)throw Error('讀取已取消');return fetcher(input,{...init,signal})}).then(v=>finish(true,v),e=>finish(false,e))}};
  if(signal.aborted){abort();return}signal.addEventListener('abort',abort,{once:true});queue.push(job);drain();
 })}
 return (input,init={})=>{
  // Storage uploads can legitimately exceed the usual small JSON deadline.
  // Preserve the existing concurrency bound; only POST/PUT to object upload gets more time.
  let ms=timeout;
  try{const u=new URL(typeof input==='string'?input:input?.url||String(input));if(/^(POST|PUT)$/i.test(init.method||input?.method||'GET')&&/^\/storage\/v1\/object\/(fh-dojo-art|fh-duel-art|fh-reward-art)\//.test(u.pathname))ms=Math.max(timeout,90000);if(/^POST$/i.test(init.method||input?.method||'GET')&&u.pathname==='/rest/v1/rpc/fh_purge_dojo')ms=Math.max(timeout,90000)}catch{}
  const parent=init.signal||input?.signal,started=Date.now(),area=observer?requestArea(input):null;
  const promise=withDeadline(signal=>queued(input,init,signal),ms,parent);
  if(!area)return promise;
  const record=(response,error)=>{try{observer(observeHttp({area,ms:Date.now()-started,status:response?.status,error,cancelled:parent?.aborted,online:typeof navigator==='undefined'||navigator.onLine!==false}))}catch{}};
  return promise.then(response=>{record(response,null);return response},error=>{record(null,error);throw error});
 };
}
// RPC may wait for auth before entering HTTP, so reads have their own deadline.
export function readRpc(db,name,args,signal,timeout=16000){
 return withDeadline(abort=>db.rpc(name,args).abortSignal(abort),timeout,signal,/^fh_ops_(report|dashboard|probe)$/.test(name)?null:()=>opsMonitor.record({area:'rpc',kind:'timeout',ms:timeout}));
}

// Short-lived RAM-only successful public profile directory cache; no auth tokens or private tables.
export function createReadCache(ttl=60000,now=Date.now,maxEntries=8){
 const map=new Map();
 return {get(key){const x=map.get(key);if(!x||x.expires<=now()){map.delete(key);return null}return x.value},set(key,value){if(value?.error)return;map.delete(key);map.set(key,{value,expires:now()+ttl});while(map.size>maxEntries)map.delete(map.keys().next().value)},clear(){map.clear()}};
}
