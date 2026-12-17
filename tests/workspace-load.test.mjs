import {test} from 'node:test';import assert from 'node:assert/strict';
import {createLoadCoordinator,withDeadline,loadTable} from '../lib/workspace-load.mjs';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('慢請求被多次輪詢時只執行一次，結果不被作廢',async()=>{const c=createLoadCoordinator();let calls=0;const task=async({isCurrent})=>{calls++;await wait(25);return isCurrent()};const a=c.run('A',task);await wait(2);const b=c.run('A',task);assert.equal(a,b);assert.equal(await a,true);assert.equal(calls,1);assert.equal(await c.run('A',task),true);assert.equal(calls,2)});
test('切換帳號作廢舊結果，舊完成時不清除新請求',async()=>{const c=createLoadCoordinator();let oldSignal;const a=c.run('a',async({signal,isCurrent})=>{oldSignal=signal;await wait(10);return isCurrent()});await wait(1);const b=c.run('b',async({isCurrent})=>{await wait(30);return isCurrent()});assert.equal(oldSignal.aborted,true);assert.equal(await a,false);assert.equal(c.run('b',()=>false),b);assert.equal(await b,true)});
test('資料庫不回應會逾時且取消請求，錯誤不假裝是空表',async()=>{let aborted;await assert.rejects(withDeadline(signal=>{aborted=signal;return new Promise(()=>{})},10),/逾時/);assert.equal(aborted.aborted,true);const db={from(){return {select(){return this},eq(){return this},order(){return this},range(){return this},abortSignal(){return new Promise(()=>{})}}}};const r=await loadTable(db,'staff',{timeout:10,ownUser:'me'});assert.ok(r.error.message.includes('逾時'));assert.deepEqual(r.data,[])});
test('權限查詢限定登入者，分頁完整且依序',async()=>{const log=[];let start;const query={select(){return this},eq(col,val){log.push([col,val]);return this},order(col){log.push(col);return this},range(a,b){start=a;return this},async abortSignal(){return {data:start===0?Array.from({length:500},(_,id)=>({id})): [{id:500}],error:null}}};const result=await loadTable({from:()=>query},'staff',{ownUser:'me'});assert.equal(result.data.length,501);assert.deepEqual(log[0],['user_id','me']);assert.equal(result.error,null)});
test('HTTP 傳輸逾時中止且保留外部取消訊號',async()=>{const {makeTimedFetch}=await import('../lib/workspace-load.mjs');let passed;const f=makeTimedFetch((_,init)=>{passed=init.signal;return new Promise(()=>{})},10);await assert.rejects(f('/test'),/逾時/);assert.equal(passed.aborted,true);const outer=new AbortController();const p=f('/test',{signal:outer.signal});outer.abort();await assert.rejects(p,/取消/);});
test('RPC 即使在 HTTP 前卡住仍回報逾時',async()=>{const {readRpc}=await import('../lib/workspace-load.mjs');const db={rpc(){return {abortSignal(){return new Promise(()=>{})}}}};await assert.rejects(readRpc(db,'test',{},undefined,10),/逾時/)});

test('訪客完全不呼叫 staff/friends/memberships，公開賽事資料仍可讀取',async()=>{
 const {loadWorkspaceTables,PRIVATE_TABLES,TABLES}=await import('../lib/workspace-load.mjs');const calls=[];let active=0,max=0;
 const db={from(name){assert.ok(!PRIVATE_TABLES.has(name));calls.push(name);return {select(){return this},order(){return this},range(){return this},async abortSignal(){active++;max=Math.max(max,active);await wait(3);active--;return {data:[{id:name}],error:null}}}}};
 const out=await loadWorkspaceTables(db,{identity:'guest',portal:'player'});assert.equal(calls.length,TABLES.length-3);assert.equal(max,2);assert.deepEqual(out.events.data,[{id:'events'}]);for(const name of PRIVATE_TABLES)assert.deepEqual(out[name],{data:[],error:null});
});
test('登入玩家沿用個人權限查詢、道館與管理員保持完整授權查詢',async()=>{
 const {loadWorkspaceTables}=await import('../lib/workspace-load.mjs');const calls=[];const db={from(name){calls.push(name);return {select(){return this},order(){return this},range(){return this},async abortSignal(){return {data:[{id:name}],error:null}}}}};
 const own={data:[{user_id:'me',role:'owner'}],error:null};const player=await loadWorkspaceTables(db,{identity:'me',portal:'player',own});assert.equal(calls.includes('staff'),false);assert.equal(player.staff,own);assert.ok(calls.includes('friends'));assert.ok(calls.includes('memberships'));
 calls.length=0;const admin=await loadWorkspaceTables(db,{identity:'me',portal:'admin',own});assert.ok(calls.includes('staff'));assert.deepEqual(admin.staff.data,[{id:'staff'}]);
});
test('整組讀取遇到連線故障有上限，取消後不再發出剩餘的查詢',async()=>{
 const {loadWorkspaceTables}=await import('../lib/workspace-load.mjs');const calls=[];const db={from(name){calls.push(name);return {select(){return this},order(){return this},range(){return this},abortSignal(){return new Promise(()=>{})}}}};
 const out=await loadWorkspaceTables(db,{identity:'guest',budget:15});assert.equal(calls.length,2);assert.ok(out.stores.error);assert.ok(out.events.error);assert.match(out.profiles.error.message,/逾時/);assert.equal(out.staff.error,null);
});
// 邏輯時間由測試控制；避免 Windows 高負載下短毫秒等待造成誤判。
test('背景頁面暫停輪詢，回到頁面更新，Realtime 事件合併',async t=>{
 const {startRefreshLoop}=await import('../lib/workspace-load.mjs');
 t.mock.timers.enable({apis:['setTimeout','Date']});
 let calls=0,listener,complete;
 const doc={hidden:true,addEventListener(n,fn){listener=fn},removeEventListener(){listener=null}};
 // Deferred load makes "request while running" independent from the OS scheduler.
 const loop=startRefreshLoop(()=>{calls++;return new Promise(resolve=>{complete=resolve})},{documentRef:doc,interval:100,maxDelay:200,debounce:5});
 try{
  t.mock.timers.tick(150);assert.equal(calls,0);
  doc.hidden=false;listener();loop.request();loop.request();
  t.mock.timers.tick(4);assert.equal(calls,0);
  t.mock.timers.tick(1);assert.equal(calls,1);
  for(let i=0;i<10;i++)loop.request();
  t.mock.timers.tick(15);assert.equal(calls,1);
  complete(true);await Promise.resolve();
  t.mock.timers.tick(4);assert.equal(calls,1);
  t.mock.timers.tick(1);assert.equal(calls,2);
  complete(true);await Promise.resolve();
  doc.hidden=true;listener();t.mock.timers.tick(500);assert.equal(calls,2);
  doc.hidden=false;listener();t.mock.timers.tick(5);assert.equal(calls,3);
  complete(true);await Promise.resolve();
 }finally{loop.stop()}
 assert.equal(listener,null);
 t.mock.timers.tick(500);assert.equal(calls,3);
});
test('失敗後延長間隔，不讓 Realtime 提示跳過退避',async t=>{
 const {startRefreshLoop}=await import('../lib/workspace-load.mjs');
 t.mock.timers.enable({apis:['setTimeout','Date']});
 let calls=0;const loop=startRefreshLoop(()=>{calls++;return false},{documentRef:null,interval:25,maxDelay:100,debounce:1});
 try{
  await Promise.resolve();assert.equal(calls,1);
  t.mock.timers.tick(8);loop.request();
  t.mock.timers.tick(41);assert.equal(calls,1);
  t.mock.timers.tick(1);assert.equal(calls,2);
  await Promise.resolve();loop.request();
  t.mock.timers.tick(99);assert.equal(calls,2);
  t.mock.timers.tick(1);assert.equal(calls,3);
  await Promise.resolve();
 }finally{loop.stop()}
});
test('工作區整體 HTTP 同時最多四個請求，排隊時取消不會發送',async()=>{
 const {makeTimedFetch}=await import('../lib/workspace-load.mjs');let active=0,max=0;const sent=[];
 const f=makeTimedFetch(async(input)=>{sent.push(input);active++;max=Math.max(max,active);await wait(8);active--;return input},1000,4);
 const results=await Promise.all(Array.from({length:12},(_,i)=>f(String(i))));assert.equal(max,4);assert.equal(results.length,12);
 const ctrl=new AbortController();const blocker=makeTimedFetch(async(input)=>{sent.push(input);await wait(18);return input},1000,1);
 const first=blocker('first');const queued=blocker('never',{signal:ctrl.signal});ctrl.abort();await assert.rejects(queued,/取消/);await first;assert.ok(!sent.includes('never'));
});
