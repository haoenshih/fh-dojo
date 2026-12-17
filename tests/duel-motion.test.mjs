import {test} from 'node:test';import assert from 'node:assert/strict';
import {motionFrame,battleMotion} from '../lib/duel-motion.mjs';
const shield={id:'shield-1',type:'shield',slot:0,amount:10,remaining:2};
const make=(rev=1,props={})=>({id:'room',player_a:'a',player_b:'b',battle:{revision:rev,phase:'action',turn_number:rev,current_player:'a',winner:null,referee_paused:false,state_a:{hp:[100,100,100],active:0,effects:[]},state_b:{hp:[100,100,100],active:0,effects:[shield]},...props},recent_actions:[],review_audit:[]});
const before=make();const after=(props={},detail={},action='attack',actor='a')=>({...make(2,{current_player:'b',...props}),recent_actions:[{revision:2,player_id:actor,action,detail}]});
test('首次讀取、輪詢相同版號、舊版號或切換房間不重播',()=>{
 const f=motionFrame(before);assert.equal(battleMotion(null,before,'a'),null);assert.equal(battleMotion(f,before,'a'),null);assert.equal(battleMotion(motionFrame(make(3)),before,'a'),null);assert.equal(battleMotion(f,{...after(),id:'new'},'a'),null);assert.equal(battleMotion(f,after(),'x'),null);
});
test('命中、實體骰子追加與護盾耗盡由真實快照推導',()=>{
 const r=after({state_b:{hp:[65,85,100],active:0,effects:[]},state_a:{hp:[100,100,100],active:0,effects:[{...shield,id:'new'}]}},{success:true,dice:true,skill:'測試招式',damage:20});
 const cue=battleMotion(motionFrame(before),r,'a');
 assert.equal(cue.kind,'hit');assert.equal(cue.dice,true);assert.equal(cue.sides.b.shieldBreak,true);assert.equal(cue.sides.a.shieldGain,true);assert.deepEqual(cue.sides.b.changes,[{slot:0,delta:-35,ko:false},{slot:1,delta:-15,ko:false}]);assert.equal(cue.turn,'對手回合');assert.equal(battleMotion(motionFrame(before),r,'b').turn,'我方回合');
});
test('招式失敗不假造傷害，原本持續傷害仍顯示淨值',()=>{
 const r=after({state_a:{hp:[95,100,100],active:0,effects:[]}}, {success:false,dice:null,skill:'測試'});
 const cue=battleMotion(motionFrame(before),r,'a');assert.equal(cue.kind,'miss');assert.equal(cue.dice,null);assert.equal(cue.sides.b.impact,undefined);assert.equal(cue.sides.a.changes[0].delta,-5);assert.deepEqual(cue.sides.b.changes,[]);
});
test('骰子失敗、成功但零傷害不製造浮動扣血',()=>{
 const c=battleMotion(motionFrame(before),after({}, {success:true,dice:false,damage:0}),'a');
 assert.equal(c.dice,false);assert.equal(c.sides.b.changes.length,0);assert.equal(c.sides.b.shieldBreak,false);
});
test('裁判撤銷、暫停、恢復不製造假回血、命中或勝利',()=>{
 for(const action of ['undo','pause','resume']){
  const r=after({phase:'finished',winner:'a',state_b:{hp:[0,0,0],active:0,effects:[]}},{success:true});
  r.review_audit=[{revision:2,action,reason:'確認'}];
  const c=battleMotion(motionFrame(before),r,'a');assert.equal(c.kind,action);assert.deepEqual(c.sides.b.changes,[]);assert.equal(c.result,null);
 }
});
test('跳版、缺紀錄、被撤銷紀錄只同步，不播放過時傷害',()=>{
 const r=after({state_b:{hp:[0,0,0],active:0,effects:[]}},{success:true});r.battle.revision=4;r.recent_actions[0].revision=4;
 assert.equal(battleMotion(motionFrame(before),r,'a').kind,'sync');
 r.battle.revision=2;r.recent_actions[0].revision=2;r.recent_actions[0].undone=true;assert.equal(battleMotion(motionFrame(before),r,'a').kind,'sync');
 r.recent_actions=[];assert.equal(battleMotion(motionFrame(before),r,'a').kind,'sync');
});
test('主動交換及強制替補動畫以角色槽位及實際回合為準',()=>{
 for(const a of ['swap','forced_swap']){
  const r=after({state_a:{hp:[100,100,100],active:1,effects:[]},turn_number:1,current_player:'a'},{from:'A',to:'B'},a);
  const c=battleMotion(motionFrame(before),r,'a');assert.equal(c.kind,a);assert.equal(c.sides.a.swap,true);assert.equal(c.turn,null);assert.equal(c.description,'A → B');
 }
});
test('血量回復、淘汰、勝負和平局，以伺服器實際狀態判定',()=>{
 const r=after({phase:'finished',winner:'a',state_b:{hp:[0,0,0],active:0,effects:[]},state_a:{hp:[100,100,100],active:0,effects:[]}},{success:true});
 const c=battleMotion(motionFrame(before),r,'a');assert.ok(c.sides.b.changes.every(x=>x.ko));assert.equal(c.result,'victory');assert.equal(battleMotion(motionFrame(before),r,'b').result,'defeat');
 r.battle.phase='draw';r.battle.winner=null;assert.equal(battleMotion(motionFrame(before),r,'a').result,'draw');
 const hurt=make(1,{state_a:{hp:[80,100,100],active:0,effects:[]}});assert.equal(battleMotion(motionFrame(hurt),after({}, {success:true}),'a').sides.a.changes[0].delta,20);
});
test('快照不受之後的物件修改影響，備戰盾不在上場誤播',()=>{
 const r=make(1,{state_b:{hp:[100,100,100],active:0,effects:[{...shield,slot:1}]}}),f=motionFrame(r);
 r.battle.state_b.hp[0]=42;r.battle.state_b.effects[0].amount=0;assert.equal(f.b.hp[0],100);assert.equal(f.b.effects[0].amount,10);
 const c=battleMotion(f,after({state_b:{hp:[100,95,100],active:0,effects:[]}},{success:true}),'a');assert.equal(c.sides.b.shieldBreak,false);
});
