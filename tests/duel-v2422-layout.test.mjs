import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../app/duel-v242.css',import.meta.url),'utf8');
const block=selector=>{
 const rules=[...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)];
 return rules.filter(m=>m[1].split(',').map(s=>s.trim()).includes(selector)).at(-1)?.[2]||'';
};
test('骰面容器：卡片與實體判定按鈕強制橫向、不換行、取消舊 margin',()=>{
 for(const sel of ['.fh-landscape-shell .battle-skills button .fh242-dice-marks','.fh-landscape-shell .gba-success-panel>button .fh242-dice-marks']){
  const r=block(sel);
  assert.match(r,/display:\s*inline-flex\s*!important/);
  assert.match(r,/flex-flow:\s*row nowrap\s*!important/);
  assert.match(r,/margin:\s*0\s*!important/);
  assert.match(r,/max-width:\s*none\s*!important/);
 }
});
test('骰面圖片和框保留固定尺寸；文字區可換行但圖示不可拆散',()=>{
 for(const sel of ['.fh-landscape-shell .battle-skills button .fh242-die','.fh-landscape-shell .gba-success-panel>button .fh242-die']){
  assert.match(block(sel),/display:\s*inline-grid\s*!important/);
  assert.match(block(sel),/flex:\s*0 0 auto\s*!important/);
 }
 assert.match(block('.fh-landscape-shell .gba-success-panel>button .fh2421-choice-body'),/flex-flow:\s*row wrap\s*!important/);
 assert.match(block('.fh242-dice-row > div'),/flex:\s*1 1 76px/);
});
test('傷害旁屬性需求不受舊直向 span 通用排版影響',()=>{
 for(const name of ['damage-side','requirements','requirement-group','attribute-token']){
  const r=block('.fh-landscape-shell .battle-skills button .fh2421-'+name);
  assert.match(r,/display:\s*inline-flex\s*!important/);
  assert.match(r,/flex-flow:\s*row (?:no)?wrap\s*!important/);
 }
});
