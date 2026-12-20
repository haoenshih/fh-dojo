// Exercise the actual route-served assets in a fresh isolated ES module worker.
// Node worker harness supplies only the browser message and same-origin schema fetch adapters.
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Worker} from 'node:worker_threads';
import {GET,generateStaticParams} from '../app/test-engine/[asset]/route.js';

const built=process.argv.includes('--built');
const dir=await mkdtemp(path.join(os.tmpdir(),'fh-lab-export-'));
let w;
try{
 await writeFile(path.join(dir,'package.json'),'{"type":"module"}');
 for(const {asset} of generateStaticParams()){
  if(built){
   const payload=path.join(process.cwd(),'.next','server','app','test-engine',asset);
   const meta=JSON.parse(await readFile(payload+'.meta','utf8'));
   assert.equal(meta.status,200,asset);
   const type=meta.headers?.['content-type']||'';
   if(/\.(mjs|js)$/.test(asset))assert.match(type,/javascript/,asset);
   if(asset.endsWith('.wasm'))assert.equal(type,'application/wasm',asset);
   await writeFile(path.join(dir,asset),await readFile(payload+'.body'));
  }else{
   const r=await GET(null,{params:Promise.resolve({asset})});
   assert.equal(r.status,200,asset);
   await writeFile(path.join(dir,asset),Buffer.from(await r.arrayBuffer()));
  }
 }
 await writeFile(path.join(dir,'harness.mjs'),`
 import {parentPort} from 'node:worker_threads';
 import {readFile} from 'node:fs/promises';
 globalThis.self=globalThis;
 self.postMessage=v=>parentPort.postMessage(v);
 const original=globalThis.fetch;
 globalThis.fetch=async(input,options)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  if(url.protocol==='file:')return new Response(await readFile(url),{status:200,headers:{'Content-Type':url.pathname.endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
  throw Error('測試引擎不允許外部網路：'+url.protocol);
 };
 await import('./test-lab-worker.mjs?v=2630');
 parentPort.on('message',data=>self.onmessage({data}));
 `);
 w=new Worker(path.join(dir,'harness.mjs'));
 let id=0;
 function call(method,...args){
  return new Promise((resolve,reject)=>{
   const current=++id;
   let timer;
   const done=()=>{clearTimeout(timer);w.off('message',onMessage);w.off('error',onError);w.off('exit',onExit)};
   const onMessage=data=>{if(data.id!==current)return;done();data.error?reject(Error(data.error)):resolve(data.value)};
   const onError=e=>{done();reject(e)};
   const onExit=code=>{done();reject(Error('Worker stopped: '+code))};
   w.on('message',onMessage);w.once('error',onError);w.once('exit',onExit);
   timer=setTimeout(()=>{done();reject(Error('Worker timeout: '+method))},60000);
   w.postMessage({id:current,method,args});
  });
 }
 assert.equal(await call('init'),true);
 assert.equal((await call('advancedDemo')).length,6);
 let t=await call('createTournament',{count:4,stations:2,target:4,format:'single'});
 assert.equal(t.entries.length,4);
 t=await call('auto',true);
 assert.equal(t.event.status,'finished');assert.equal(t.matches.filter(m=>m.b).length,3);
 t=await call('createTournament',{count:11,stations:2,target:4,format:'single'});t=await call('auto',true);assert.equal(t.matches.filter(m=>!m.b).length,5);assert.ok(t.matches.filter(m=>!m.b).every(m=>m.round===1));
 const review=await call('reviewCardDemo');assert.equal(review.reviewTest.verified,true);
 let d=await call('createDuel',true,'a');assert.equal(d.ban_choices.length,2);assert.equal(d.rosters.length,2);
 d=await call('autoDuel',true);assert.equal(d.battle.phase,'finished');
 console.log('V2.63.0 '+(built?'正式建置輸出':'部署資源')+' Worker：PGlite 初始化、4人賽事、異議/選手證、寶可骰 BAN 與自動完賽通過（完全本機）。');
}finally{if(w)await w.terminate();await rm(dir,{recursive:true,force:true})}
