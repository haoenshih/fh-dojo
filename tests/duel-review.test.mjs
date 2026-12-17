import {test} from 'node:test';import assert from 'node:assert/strict';
import {reviewControls,reasonValid,consentMode} from '../lib/duel-review.mjs';
import {canBattleAct} from '../lib/duel-battle.mjs';
const r={player_a:'a',player_b:'b',status:'started',review_store_id:'s',review_requested_by:'a',review_accepted:true,review_undoable:true,battle:{phase:'action',current_player:'a',referee_paused:false}};
test('持續授權需雙方確認',()=>{assert.equal(consentMode({...r,review_accepted:false},'a'),'pending');assert.equal(consentMode({...r,review_accepted:false},'b'),'confirm');assert.equal(consentMode(r,'c'),'none');assert.equal(consentMode(r,'a'),'accepted')});
test('暫停後玩家鎖住，裁判才能撤銷或恢復',()=>{assert.deepEqual(reviewControls(r),{pause:true,resume:false,undo:false});const p={...r,battle:{...r.battle,referee_paused:true}};assert.deepEqual(reviewControls(p),{pause:false,resume:true,undo:true});assert.equal(canBattleAct(p.battle,'a'),false);assert.equal(reviewControls(p,false).undo,false);assert.equal(reviewControls({...p,review_undoable:false}).undo,false);assert.equal(reasonValid('  '),false);assert.equal(reasonValid('修正判定'),true)});
