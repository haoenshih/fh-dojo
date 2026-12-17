import test from 'node:test';
import assert from 'node:assert/strict';
import {bladeRankingMovement,roomOutcome,isLandscape,HOME_SPORTS} from '../lib/player-v219.mjs';
test('主頁只有兩類、橫向才能操作',()=>{assert.equal(HOME_SPORTS.length,2);assert.equal(isLandscape(844,390),true);assert.equal(isLandscape(390,844),false)});
test('陀螺名次比較最新完賽之前，排除輪空及其他項目',()=>{const event={id:'e',sport:'戰鬥陀螺'};const match=(id,a,b,winner,finished_at)=>({id,event_id:'e',a,b,winner,status:'done',finished_at,score_a:winner===a?4:1,score_b:winner===b?4:1});const rows=bladeRankingMovement({events:[event],matches:[match('1','a','b','a','2026-01-01'),match('2','b','c','b','2026-01-02'),match('3','b','a','b','2026-01-03'),match('4','a',null,'a','2026-01-04')]});assert.equal(rows[0].id,'b');assert.equal(rows[0].movement,1);assert.equal(rows[1].movement,-1)});
test('房間顯示真實輸贏與積分，未計分不假造分數',()=>{assert.deepEqual(roomOutcome({id:'x'},[{room_id:'x',result:'win',rated:true,delta:20}]),{result:'win',delta:20});assert.deepEqual(roomOutcome({id:'x'},[{room_id:'x',result:'loss',rated:false}]),{result:'loss',delta:null});assert.equal(roomOutcome({id:'y'},[]),null)});
