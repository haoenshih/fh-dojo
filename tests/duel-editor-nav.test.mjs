import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogValidationIssue} from '../lib/duel-editor-nav.mjs';
import {emptyCharacter,emptySkill,emptyEffect,validateCharacter} from '../lib/duel-catalog.mjs';
import {emptyOutcome} from '../lib/duel-v242.mjs';
const fixture=()=>({...emptyCharacter(),code:'FH-001',name:'測試角色',skills:Array.from({length:7},(_,i)=>({...emptySkill('s'+i),name:'招式'+i,damage:20})),status:'active'});
test('有效的七招角色在編輯分頁間維持原有效資料',()=>{
 const c=fixture(),before=structuredClone(c);
 assert.equal(catalogValidationIssue(c),null);assert.deepEqual(c,before);
 assert.equal(validateCharacter(c).skills.length,7);
});
test('角色資料與弱點驗證定位到對應分頁',()=>{
 const c=fixture();c.code='!';assert.equal(catalogValidationIssue(c).page,'profile');
 c.code='FH-001';c.weakness='???';assert.equal(catalogValidationIssue(c).page,'appearance');
 c.weakness=null;c.skills.pop();assert.equal(catalogValidationIssue(c).page,'profile');
});
test('第七招的各種錯誤可定位，不需展開其他招式',()=>{
 for(const [section,patch] of [
  ['general',{damage:-1}],
  ['requirements',{requirements:[{element:'火',count:0}]}],
  ['base',{base_effects:[{...emptyEffect(),amount:-1}]}],
  ['extra',{extra_effects:[emptyEffect()],dice_condition:''}],
  ['outcomes',{outcomes:[emptyOutcome()]}],
  ['extra',{element_bonus:{element:'火',amount:20,trigger:'dice'}}]
 ]){
  const c=fixture();Object.assign(c.skills[6],patch);const issue=catalogValidationIssue(c);
  assert.equal(issue.page,'s6');assert.equal(issue.section,section);assert.ok(issue.message);
 }
});
test('所有新舊招式效果、圖示和角色骰設定依照原本正規化保存',()=>{
 const c=fixture();Object.assign(c.skills[0],{requirements:[{element:'水',count:'2',icon_path:null}],ignore_weakness:true,element_bonus:{element:'火',amount:'20',trigger:'base'},base_effects:[{...emptyEffect(),amount:'10'}],extra_effects:[{...emptyEffect(),amount:'20'}],dice_condition:'成功',outcomes:[{...emptyOutcome(),faces:['down'],amount:'40'}]});
 const raw=structuredClone(c);assert.equal(catalogValidationIssue(c),null);assert.deepEqual(c,raw);
 const s=validateCharacter(c).skills[0];assert.equal(s.requirements[0].count,2);assert.equal(s.outcomes[0].amount,40);assert.equal(s.base_effects[0].amount,10);assert.equal(s.ignore_weakness,true);
});
