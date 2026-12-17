import {test} from 'node:test';import assert from 'node:assert/strict';
import {effectProblem,effectEntries,effectInputIssues,effectChoicesPayload,reserveChoices,swapLocked} from '../lib/duel-effects.mjs';
import {roomPhase} from '../lib/duel-rooms.mjs';
const own={hp:[100,50,0],active:0},opp={hp:[100,100,100],active:0};
const e=(type,target,amount,duration,condition='')=>({type,target,amount,duration,condition});
const skill={base_effects:[e('heal','own_reserve',5,0,'實體確認')],extra_effects:[e('damage','opponent',10,0)]};
test('骰子失敗略過追加，條件及備戰目標必須確認',()=>{
 assert.equal(effectEntries(skill,false).length,1);
 assert.equal(effectEntries(skill,true).length,2);
 assert.equal(effectInputIssues(skill,null,{},own,opp).length,2);
 assert.deepEqual(reserveChoices(skill.base_effects[0],own,opp),[1]);
 assert.equal(effectInputIssues(skill,false,{'base_effects:0':{apply:false}},own,opp).length,0);
 assert.equal(effectInputIssues(skill,true,{'base_effects:0':{apply:true,slot:1}},own,opp).length,0);
 assert.equal(effectInputIssues(skill,true,{'base_effects:0':{apply:true,slot:2}},own,opp).length,1);
 assert.deepEqual(effectChoicesPayload(skill,false,{'extra_effects:0':{apply:true}}),{});
});
test('未定義效果和非法參數不允許結算',()=>{
 assert.ok(effectProblem(e('custom','self',0,0)));
 assert.ok(effectProblem(e('heal','self',5,1)));
 assert.ok(effectProblem(e('shield','self',5,0)));
 assert.ok(effectProblem(e('reduce','self',101,1)));
 assert.equal(effectProblem(e('shield','self',5,1)),'');
});
test('交換鎖與平局狀態',()=>{
 assert.ok(swapLocked({...own,effects:[{type:'lock_swap',slot:0}]}));
 assert.ok(!swapLocked({...own,effects:[{type:'lock_swap',slot:1}]}));
 assert.equal(roomPhase({status:'closed',battle_phase:'draw'}),'draw');
});
