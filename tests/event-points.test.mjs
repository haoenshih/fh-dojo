import test from 'node:test';
import assert from 'node:assert/strict';
import {winBonus,marginPoints,podiumPoints,POINT_DEFAULTS} from '../lib/event-points.mjs';
import {sportRanking} from '../lib/catalog.mjs';
import {nextRound} from '../lib/tournament.mjs';
test('V2.63.1 勝場／勝差及名次獎分級距',()=>{
 assert.deepEqual([0,1,2,3,4,10].map(winBonus),[0,1,3,5,7,19]);
 assert.deepEqual([1,2,3,4].map(d=>marginPoints(true,d,0)),[1,3,5,7]);
 assert.deepEqual([1,2,3,4].map(d=>marginPoints(false,d,0)),[-2,-4,-6,-8]);
 for(const [n,vals] of [[8,[0,0,0]],[9,[10,7,3]],[16,[10,7,3]],[17,[20,15,8]],[32,[20,15,8]],[33,[30,25,15]],[64,[30,25,15]],[65,[50,35,25]],[128,[50,35,25]],[129,[0,0,0]]])assert.deepEqual([1,2,3].map(p=>podiumPoints(n,p)),vals);
});
test('V2.63.1 新舊賽事分開、BOT／棄權／輪空不加扣分，名次獎分只加一次',()=>{
 const e={id:'e',sport:'戰鬥陀螺',participant_mode:'individual',event_points_v2:true,status:'finished',event_rank_awards:[{player_id:'a',points:10}]};
 const old={...e,id:'old',event_points_v2:false,event_rank_awards:[]};
 const m=(event_id,a,b,winner,score_a,score_b,extra={})=>({event_id,a,b,winner,score_a,score_b,status:'done',...extra});
 const rows=sportRanking({events:[e,old],profiles:[{id:'bot',event_bot_event_id:'e'}],matches:[m('e','a','b','a',4,3),m('e','a','c','a',4,1),m('e','a','bot','a',4,0),m('e','a','missing','a',4,0,{event_bot_match:true}),m('e','a','b','a',4,0,{forfeit_by:'b'}),m('e','a',null,'a',0,0),m('old','a','b','a',4,0)]},'戰鬥陀螺','all','individual');
 assert.equal(rows.find(r=>r.id==='a').points,3+1+5+10+3);
 assert.equal(rows.find(r=>r.id==='b').points,-2);assert.equal(rows.find(r=>r.id==='c').points,-6);
 assert.ok(!rows.some(r=>['bot','missing'].includes(r.id)));
});
test('V2.63.1 單淘汰四強後另排季軍賽，不影響冠軍',()=>{
 const e={format:'single',participant_mode:'individual',event_points_v2:true};
 const entries=['a','b','c','d'].map((player_id,i)=>({player_id,seed:i+1}));
 const matches=[{round:1,a:'a',b:'b',winner:'a',status:'done'},{round:1,a:'c',b:'d',winner:'c',status:'done'}];
 const r=nextRound(e,entries,matches);assert.equal(r.rows.length,2);assert.deepEqual(r.rows[1],{a:'b',b:'d',group:'季軍賽'});
 const done=[...matches,...r.rows.map(m=>({...m,round:2,group_name:m.group,winner:m.a,status:'done'}))];
 assert.equal(nextRound(e,entries,done).champion,'a');
});

test('V2.69.2 可調整規則與新設門檻，預設規則維持不變',()=>{const rule={...POINT_DEFAULTS,win_first:5,win_step:4,margin_first:3,margin_step:4,loss_step:5,podium:[[1,0,0],...POINT_DEFAULTS.podium.slice(1)]};assert.equal(winBonus(3,rule),13);assert.equal(marginPoints(true,4,2,rule),7);assert.equal(marginPoints(false,1,4,rule),-15);assert.equal(podiumPoints(8,1,rule),1);assert.equal(winBonus(3),5)});
