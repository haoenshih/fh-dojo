import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import swc from 'next/dist/build/swc/index.js';import * as runtime from 'react/jsx-runtime';import * as React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import * as catalog from '../lib/duel-catalog.mjs';import * as mastery from '../lib/duel-mastery.mjs';import * as rules from '../lib/duel-v242.mjs';import * as energy from '../lib/duel-energy.mjs';
function cardModule(){
 const source=fs.readFileSync(new URL('../app/duel-skill-card.jsx',import.meta.url),'utf8');
 const {code}=swc.transformSync(source,{filename:'duel-skill-card.jsx',jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
 const module={exports:{}},imports={'react/jsx-runtime':runtime,react:React,'../lib/duel-catalog.mjs':catalog,'../lib/duel-mastery.mjs':mastery,'../lib/duel-v242.mjs':rules,'../lib/duel-energy.mjs':energy,'./duel-mastery.jsx':{ElementMark:()=>null,ElementImage:()=>null}};
 new Function('require','module','exports',code)(id=>{if(!(id in imports))throw Error('Unknown import '+id);return imports[id]},module,module.exports);return module.exports;
}
test('實際卡片 JSX 只渲染骰面與自訂文字，保留基礎效果與判定畫面摘要',()=>{
 const {SkillCard,OutcomeSummary}=cardModule();
 const result={...rules.emptyOutcome(),mode:'seal_enemy_skill',faces:['standing','handstand'],condition:'我的自訂敘述',effects:[{...catalog.emptyEffect(),type:'damage',amount:98}]};
 const s={...catalog.emptySkill(),name:'測試',damage:10,base_effects:[{...catalog.emptyEffect(),type:'heal',amount:34,target:'self'}],dice_condition:'趴臥：舊卡敘述',extra_effects:[{...catalog.emptyEffect(),amount:77}],outcomes:[result,{...rules.emptyOutcome(),mode:'once',faces:['back'],amount:55}]};
 for(const compact of [true,false]){
  const html=renderToStaticMarkup(React.createElement(SkillCard,{s,compact}));
  assert.match(html,/dir_standing\.webp/);assert.match(html,/dir_handstand\.webp/);assert.match(html,/dir_back\.webp/);assert.match(html,/dir_down\.webp/);
  assert.match(html,/我的自訂敘述/);assert.match(html,/舊卡敘述/);assert.match(html,/回復 34/);
  assert.doesNotMatch(html,/選擇對手一項招式|額外傷害 98|額外傷害 77|追加 55 傷害/);
 }
 const detail=renderToStaticMarkup(React.createElement(OutcomeSummary,{o:result}));assert.match(detail,/選擇對手一項招式/);assert.match(detail,/額外傷害 98/);
});
