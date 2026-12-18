import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {ELEMENTS,elementIcon,elementLabel} from '../lib/duel-mastery.mjs';
import {emptySkill,emptyEffect,emptyCharacter,validateCharacter} from '../lib/duel-catalog.mjs';
import {emptyOutcome,selectedSkill,outcomeLabel,resultPayload} from '../lib/duel-v242.mjs';
import {energyDamage,energySpecs,normalizeEnergy,ENERGY_DEFAULT} from '../lib/duel-energy.mjs';
import {effectEntries,effectInputIssues,effectChoicesPayload} from '../lib/duel-effects.mjs';
const e=(more={})=>({...emptyEffect(),type:'energy_damage',amount:10,...ENERGY_DEFAULT,...more});
const o=(more={})=>({...emptyOutcome(),mode:'energy_damage',amount:10,faces:['standing'],...ENERGY_DEFAULT,...more});
const skill=(more={})=>({...emptySkill('a'),name:'測試招式',damage:20,requirements:[{element:'火',count:2}],...more});
const own={hp:[100,100,100],active:0},opp={hp:[100,100,100],active:0};
test('十一屬性均使用隨專案提供的有效 WebP；電沿用雷代碼',()=>{
 assert.equal(new Set(ELEMENTS.map(elementIcon)).size,11);
 for(const el of ELEMENTS){const b=fs.readFileSync(new URL('../public'+elementIcon(el),import.meta.url));assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,12),'WEBP')}
 assert.equal(elementLabel('雷'),'電（雷）');
});
test('全部能量與超出需求，0 顆不追加，整數上下界',()=>{
 assert.equal(energyDamage(e(),skill(),3),30);
 assert.equal(energyDamage(e({energy_scope:'excess'}),skill(),3),10);
 assert.equal(energyDamage(e({energy_scope:'excess'}),skill(),1),0);
 assert.equal(energyDamage(e(),skill(),0),0);
 for(const n of [-1,7,2.5,'3',null])assert.equal(energyDamage(e(),skill(),n),null);
});
test('目錄儲存可驗證基礎、正常追加與黑框及其附加能量效果',()=>{
 const s=skill({base_effects:[e({energy_max:'6',amount:'10'})],extra_effects:[e()],dice_condition:'實體骰成功',outcomes:[o({effects:[e({energy_element:'水'})]})]});
 const c={...emptyCharacter(),name:'角色',code:'A',skills:[s]};const saved=validateCharacter(c).skills[0];
 assert.equal(saved.base_effects[0].energy_max,6);assert.equal(saved.outcomes[0].effects[0].energy_element,'水');assert.match(outcomeLabel(saved.outcomes[0]),/火能量數量 × 10/);
 for(const patch of [{energy_element:'錯誤'},{energy_scope:'other'},{energy_max:21},{amount:0},{amount:50001},{duration:1}]){assert.throws(()=>normalizeEnergy(e(patch)));assert.throws(()=>normalizeEnergy(o(patch)))}
});
test('共享實體數量且使用最嚴格上限，黑框其他效果索引不變',()=>{
 const s=skill({base_effects:[e()],outcomes:[o({energy_scope:'excess',energy_max:4,effects:[e({energy_element:'水',target:'opponent_reserve'})]})]});
 const x=selectedSkill(s,0,null),entries=effectEntries(x,true);
 assert.deepEqual(entries.map(x=>x.key),['base_effects:0','extra_effects:0','extra_effects:1']);
 assert.deepEqual(energySpecs(entries,{}).map(g=>[g.element,g.max]),[['火',4],['水',6]]);
 assert.ok(effectInputIssues(x,true,{$energy:{火:5,水:2},'extra_effects:1':{slot:1}},own,opp).length);
 const choices={$energy:{火:3,水:2,草:5},'extra_effects:1':{slot:1}};
 assert.deepEqual(effectInputIssues(x,true,choices,own,opp),[]);
 assert.deepEqual(resultPayload(s,0,null,effectChoicesPayload(x,true,choices)),{'$outcome':0,'extra_effects:1':{slot:1},$energy:{火:3,水:2}});
});
test('未觸發的條件、角色骰失敗或全數 roll 失敗不需要額外能量資料',()=>{
 const s=skill({base_effects:[e({condition:'條件'})],outcomes:[o()]});
 assert.deepEqual(effectInputIssues(s,false,{'base_effects:0':{apply:false}},own,opp),[]);
 assert.deepEqual(effectChoicesPayload(s,false,{'base_effects:0':{apply:false},$energy:{火:3}}),{'base_effects:0':{apply:false}});
 const x=selectedSkill({...s,outcomes:[{...emptyOutcome(),mode:'roll',effects:[e()]}]},0,[false,false,false]);
 assert.equal(x.extra_effects.length,0);
});
