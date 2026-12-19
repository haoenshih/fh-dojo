import test from 'node:test';
import assert from 'node:assert/strict';
import {conditionMet,copiedBase,forcedSkill,canForceSkill,normalizeConditions} from '../lib/duel-advanced.mjs';
import {normalizeNewSkill,emptyOutcome} from '../lib/duel-v242.mjs';
import {emptySkill} from '../lib/duel-catalog.mjs';
test('自動條件依上場角色、上一回合成功及 AND/OR 判定',()=>{
 const s={active:0,hp:[40,100]},o={auto_conditions:[{type:'hp',subject:'self',op:'lte',hp:40},{type:'previous_success',skill_id:'a'}]};
 assert.equal(conditionMet(o,s,{}),false);
 assert.equal(conditionMet({...o,condition_logic:'any'},s,{}),true);
 assert.equal(conditionMet(o,{...s,last_turn_attack:{slot:0,success:true,skill_id:'a'}},{}),true);
 assert.equal(conditionMet(o,{...s,last_turn_attack:{slot:1,success:true,skill_id:'a'}},{}),false);
 assert.equal(conditionMet(o,{...s,last_turn_attack:{slot:0,success:false,skill_id:'a'}},{}),false);
 assert.throws(()=>normalizeConditions(o,[{id:'b'}]));
});
test('複製只取最後成功檢定的卡面值，黑框乘二，失敗及未曾選招為零',()=>{
 const skill={copy_base:true,damage:0},opp={last_attack:{success:true,printed_damage:40,damage:100}};
 assert.equal(copiedBase(skill,opp),40);
 assert.equal(copiedBase(skill,opp,{mode:'copy_multiplier',amount:2}),80);
 assert.equal(copiedBase(skill,{last_attack:{...opp.last_attack,success:false}}),0);
 assert.equal(copiedBase(skill,{}),0);
 assert.equal(copiedBase({damage:10},opp,{mode:'copy_multiplier',amount:2}),10);
});
test('固定減傷、門檻、指定招式、倍率輸入檢查',()=>{
 const skill=emptySkill();const wrap=(mode,amount,extra={})=>({...skill,...extra,outcomes:[{...emptyOutcome(),mode,amount,faces:['standing']}]});
 assert.equal(normalizeNewSkill(wrap('flat_reduce_next',20)).outcomes[0].duration,1);
 assert.equal(normalizeNewSkill(wrap('threshold_immune_next',40)).outcomes[0].target,'self');
 assert.equal(normalizeNewSkill(wrap('force_enemy_skill',0)).outcomes[0].target,'opponent');
 assert.throws(()=>normalizeNewSkill(wrap('copy_multiplier',2)));
 assert.equal(normalizeNewSkill(wrap('copy_multiplier',2,{copy_base:true,damage:0})).outcomes[0].amount,2);
 assert.throws(()=>normalizeNewSkill(wrap('copy_multiplier',11,{copy_base:true,damage:0})));
 assert.equal(forcedSkill({active:0,forced_skill:{slot:0,skill_id:'b'}}),'b');
 assert.equal(forcedSkill({active:1,forced_skill:{slot:0,skill_id:'b'}}),null);
 assert.equal(canForceSkill({active:0,blocked:'a'},'a'),false);
 assert.equal(canForceSkill({active:0,skill_seal:{slot:0,skill_id:'b'}},'b'),false);
 assert.equal(canForceSkill({active:0,blocked:'a'},'b'),true);
});
