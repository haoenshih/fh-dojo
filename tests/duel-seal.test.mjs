import test from 'node:test';import assert from 'node:assert/strict';
import {emptySkill,emptyEffect} from '../lib/duel-catalog.mjs';
import {emptyOutcome,normalizeNewSkill,outcomeModes,outcomeLabel,requiresSkillSeal,resultPayload,selectedSkill,diceDescription} from '../lib/duel-v242.mjs';
import {isSkillSealed,isSkillAvailable,sealOptions,sealChoiceValid} from '../lib/duel-battle.mjs';
const outcome={...emptyOutcome(),mode:'seal_enemy_skill',faces:['standing'],condition:'選擇敵方技能封鎖。'};
test('封鎖敵方技能固定一回合與敵方目標，保留原實體判定封鎖技能',()=>{
 const s=normalizeNewSkill({...emptySkill(),outcomes:[{...outcome,amount:50,duration:8,target:'own_team'},{...emptyOutcome(),mode:'lock_skill',condition:'實體規則',duration:2,target:'self'}]});
 assert.equal(s.outcomes[0].amount,0);assert.equal(s.outcomes[0].duration,1);assert.equal(s.outcomes[0].target,'opponent');
 assert.equal(s.outcomes[1].duration,2);assert.equal(s.outcomes[1].target,'self');assert.equal(outcomeModes().seal_enemy_skill,'封鎖敵方技能');assert.match(outcomeModes().lock_skill,/實體判定/);assert.match(outcomeLabel(s.outcomes[0]),/下一回合/);
 assert.throws(()=>normalizeNewSkill({...emptySkill(),outcomes:[{...outcome,faces:[],condition:''}]}));
});
test('封鎖與冷卻獨立，切換角色即使相同技能 ID 也不會錯誤封鎖',()=>{
 const b={current_player:'a',phase:'action'},s={active:0,hp:[100,100,100],blocked:'s2',skill_seal:{slot:0,skill_id:'s1'}};
 assert.equal(isSkillSealed(s,'s1'),true);assert.equal(isSkillAvailable(b,s,'s1','a'),false);assert.equal(isSkillAvailable(b,s,'s2','a'),false);assert.equal(isSkillAvailable(b,s,'s3','a'),true);
 assert.equal(isSkillAvailable(b,{...s,active:1,blocked:null},'s1','a'),true);
 assert.equal(isSkillAvailable(b,{...s,chain_skill:'s1'},'s1','a'),false);
 assert.equal(isSkillAvailable(b,{...s,skill_seal:undefined},'s1','a'),true);
});
test('只能選擇對手目前四個技能之一，成功結果才發送目標',()=>{
 const r={roster:[{skills:['s1','s2','s3','s4'].map(id=>({id}))},{skills:[{id:'bench'}]}]},o={active:0};
 assert.equal(sealOptions(r,o).length,4);assert.equal(sealChoiceValid(r,o,'s2'),true);assert.equal(sealChoiceValid(r,o,'bench'),false);assert.equal(sealChoiceValid(r,o,2),false);
 const s={...emptySkill(),outcomes:[outcome,{...emptyOutcome(),mode:'once',condition:'成功'}]};assert.equal(requiresSkillSeal(s,0),true);
 assert.deepEqual(resultPayload(s,0,null,{},'s2'),{$outcome:0,$sealed_skill:'s2'});assert.deepEqual(resultPayload(s,1,null,{},'s2'),{$outcome:1});assert.deepEqual(resultPayload(s,null,null,{},'s2'),{});
 assert.deepEqual(selectedSkill(s,0,null).extra_effects,[]);
});
test('黑框卡片文字保留自訂內容，不增加數值或效果名稱',()=>{
 assert.equal(diceDescription({...outcome,condition:'站立：自訂敘述'}),'自訂敘述');
 assert.equal(diceDescription({...outcome,condition:''}),'');
});
