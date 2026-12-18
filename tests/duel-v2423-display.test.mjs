import test from 'node:test';
import assert from 'node:assert/strict';
import {diceDescription,diceFaces,emptyOutcome,normalizeNewSkill} from '../lib/duel-v242.mjs';
import {emptySkill} from '../lib/duel-catalog.mjs';
const faces=['standing','back','down'];
test('圖示已選擇，不再顯示文字版的骰面列表',()=>{
 for(const condition of ['站立 仰躺 趴臥 追加 20 傷害。','站立、仰躺、趴臥：追加 20 傷害。','站立/仰躺/趴臥 追加 20 傷害。','成功骰面：站立 仰躺 或 趴臥 追加 20 傷害。','（站立、仰躺、趴臥）追加 20 傷害。','站立仰躺趴臥追加 20 傷害。']){
  assert.equal(diceDescription({condition,faces}),'追加 20 傷害。',condition);
 }
 assert.equal(diceDescription({condition:'站立 仰躺 趴臥',faces}),'');
 assert.equal(diceDescription({condition:'',faces}),'');
});
test('舊文字條件也可移除重複名稱；保留左右橫躺圖示',()=>{
 const condition='站立 仰躺 趴臥 追加20傷害';
 assert.deepEqual(diceFaces({condition}),faces);
 assert.equal(diceDescription({condition}),'追加20傷害');
 assert.equal(diceDescription({condition:'橫躺（左）、橫躺（右） 倒立 回復20',faces:['left','right','handstand']}),'回復20');
});
test('不隱藏未選圖示名稱或文字中有意義的條件',()=>{
 for(const condition of ['站立時才追加傷害','若對手站立，再造成10傷害','回復20（對方仰躺時）','站立、倒立 追加20傷害','站立 或 仰躺時追加20傷害']){
  assert.equal(diceDescription({condition,faces}),condition);
 }
 assert.equal(diceDescription({condition:'站立 追加20傷害',faces:[]}),'站立 追加20傷害');
 assert.equal(diceDescription({condition:'追加20傷害',faces}),'追加20傷害');
});
test('顯示處理不修改儲存資料與戰鬥判定',()=>{
 const o={...emptyOutcome(),condition:'站立 仰躺 趴臥 追加20傷害',faces,amount:20};
 const s=normalizeNewSkill({...emptySkill(),name:'測試',outcomes:[o]});
 assert.equal(diceDescription(s.outcomes[0]),'追加20傷害');
 assert.equal(s.outcomes[0].condition,o.condition);
 assert.deepEqual(s.outcomes[0].faces,faces);
});
