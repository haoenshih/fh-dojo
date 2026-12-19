import test from 'node:test';
import assert from 'node:assert/strict';
import {GET,generateStaticParams} from '../app/test-engine/[asset]/route.js';

const assets=generateStaticParams().map(p=>p.asset);
const get=asset=>GET(null,{params:Promise.resolve({asset})});
test('測試中心部署包含完整的 ES 模組依賴、SQL 和 WebAssembly 資源',async()=>{
 const allowed=new Set(assets);
 assert.equal(assets.length,allowed.size);
 for(const a of ['test-lab-worker.mjs','test-lab-engine.mjs','duel-v242.mjs','duel-mastery.mjs','duel-energy.mjs','schema.txt','pglite.data','pglite.wasm','initdb.wasm'])assert.ok(allowed.has(a),a);
 for(const a of assets){
  const response=await get(a);assert.equal(response.status,200,a);
  assert.match(response.headers.get('cache-control'),/must-revalidate/);
  if(a.endsWith('.mjs')){
   assert.match(response.headers.get('content-type'),/text\/javascript/);
   const src=await response.text();
   // First-party modules use static ESM imports; resolve every relative import.
   for(const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*)(['"])(\.\/[^'"]+)\1/g)){
    const url=new URL(m[2],'https://test.invalid/test-engine/'+a);
    const dep=url.pathname.split('/').pop();
    assert.ok(allowed.has(dep),a+' -> 缺少 '+dep);
    if(dep.endsWith('.mjs'))assert.equal(url.search,'?v=2629',a+' -> '+dep);
   }
  }else if(a.endsWith('.wasm')){
   assert.equal(response.headers.get('content-type'),'application/wasm');
   assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer()).slice(0,4)),[0,97,115,109]);
  }else if(a==='schema.txt'){
   assert.match(await response.text(),/fh_review_finalize/);
  }else assert.ok((await response.arrayBuffer()).byteLength>0,a);
 }
 for(const denied of ['.env.local','../package.json','unknown.mjs','schema.sql'])assert.equal((await get(denied)).status,404);
});
