import {test} from 'node:test';import assert from 'node:assert/strict';
import {createMonitor,observeHttp,requestArea,monitorSummary,opsMonitor} from '../lib/ops-monitor.mjs';
import {makeTimedFetch,readRpc} from '../lib/workspace-load.mjs';
import {validScore,matchResultValid,heatResultValid,draftConflict,isHeld} from '../lib/referee-console.mjs';
import {portalGroups} from '../lib/portals.mjs';
test('監控只分歸類、不保留原始 URL 或金鑰，排除自身 RPC',()=>{
 assert.equal(requestArea('https://example.test/rest/v1/rpc/fh_ops_report'),null);
 const area=requestArea('https://example.test/rest/v1/profiles?select=email&apikey=SECRET');
 assert.equal(area,'query');assert.deepEqual(observeHttp({area,ms:3000,status:200}),{area:'query',kind:'slow',ms:3000,status:200});
 assert.equal(observeHttp({area,ms:1,error:new Error('secret raw error'),cancelled:true}),null);
 assert.equal(observeHttp({area,ms:18000,error:new Error('連線逾時')}).kind,'timeout');
 assert.equal(observeHttp({area,ms:50,error:new Error('failed'),online:false}).kind,'offline');
 assert.equal(observeHttp({area,ms:50,status:503}).kind,'server');
});
test('記憶體容量、異常批次及成功後才清除',()=>{
 let now=100;const m=createMonitor({capacity:3,now:()=>now++});let changes=0;const unsub=m.subscribe(()=>changes++);
 for(let i=0;i<4;i++)m.record({area:'rpc',kind:i===3?'ok':'timeout',ms:10+i});assert.equal(m.snapshot().length,3);
 assert.equal(changes,4);const b=m.batch();assert.deepEqual(b.samples,[{area:'rpc',kind:'timeout',count:3,max_ms:12}]);
 m.record({area:'rpc',kind:'timeout',ms:22});m.acknowledge(b.ids);assert.equal(m.batch().samples[0].count,1);assert.equal(monitorSummary(m.snapshot()).failures,2);
 unsub();m.clear();assert.equal(m.snapshot().length,0);assert.equal(m.batch().samples.length,0);
});
test('HTTP 觀測器不干擾傳輸，排除監控回報自身',async()=>{
 const seen=[];const response={status:503};const f=makeTimedFetch(async()=>response,500,1,x=>seen.push(x));
 assert.equal(await f('https://example.test/rest/v1/events?private=secret'),response);
 assert.equal(seen[0].kind,'server');assert.equal(seen[0].area,'query');assert.equal(seen[0].url,undefined);
 await f('https://example.test/rest/v1/rpc/fh_ops_report');assert.equal(seen.length,1);
});
test('原計分規則與多人同分限制、版本衝突及異常暫停',()=>{
 const points={score_rule:'points',target_score:4};assert.equal(matchResultValid(points,7,3),true);assert.equal(matchResultValid(points,8,3),false);assert.equal(matchResultValid(points,4,4),false);
 assert.equal(matchResultValid({score_rule:'bo3',target_score:2},2,1),true);assert.equal(matchResultValid({score_rule:'bo3',target_score:2},3,1),false);
 assert.equal(matchResultValid({score_rule:'custom',target_score:4},1,9),true);assert.equal(validScore(''),false);assert.equal(validScore('1.5'),false);
 assert.equal(heatResultValid([{score:'2'},{score:'02'}]),false);assert.equal(heatResultValid([{score:2},{score:3}]),true);
 assert.equal(draftConflict({dirty:true,revision:1},{referee_revision:2}),true);assert.equal(draftConflict({dirty:false,revision:1},{referee_revision:2}),false);
 assert.equal(isHeld([{match_id:'m',held:true,closed_at:null}],'m'),true);assert.equal(isHeld([{match_id:'m',held:true,closed_at:'done'}],'m'),false);
});
test('裁判、管理員及玩家入口維持獨立，不增加玩家後台權限',()=>{
 const referee={canReferee:true,canAdmin:false,owner:false};assert.ok(portalGroups('dojo',referee).some(g=>g.items.some(([id])=>id==='referee')));assert.deepEqual(portalGroups('admin',referee),[]);
 assert.ok(!portalGroups('player',referee).flatMap(g=>g.items).some(([id])=>['referee','operations'].includes(id)));
});

test('RPC 外層逾時也被記錄且不回報監控自己的逾時',async()=>{
 opsMonitor.clear();const db={rpc(){return {abortSignal(){return new Promise(()=>{})}}}};
 await assert.rejects(readRpc(db,'test',{},undefined,5),/逾時/);
 assert.equal(opsMonitor.snapshot().length,1);assert.equal(opsMonitor.snapshot()[0].kind,'timeout');
 await assert.rejects(readRpc(db,'fh_ops_report',{},undefined,5),/逾時/);
 assert.equal(opsMonitor.snapshot().length,1);opsMonitor.clear();
});
