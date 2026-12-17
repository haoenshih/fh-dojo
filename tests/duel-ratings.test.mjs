import test from 'node:test';import assert from 'node:assert/strict';
import {TIERS,tierFor,tierInfo,tierProgress,winRate,signedDelta} from '../lib/duel-ratings.mjs';
test('八大段位門檻及邊界',()=>{for(let i=0;i<TIERS.length;i++){const t=TIERS[i];assert.equal(tierFor(t.minimum),t);assert.equal(tierInfo(t.id),t);if(i>0)assert.equal(tierFor(t.minimum-1),TIERS[i-1])}assert.equal(tierFor(1000).id,'bronze')});
test('段位晉升進度及最高段位',()=>{assert.equal(tierProgress(1090).remaining,10);assert.equal(tierProgress(1100).tier.id,'silver');assert.equal(tierProgress(2050).percent,100);assert.equal(tierProgress(2050).next,undefined)});
test('勝率排除平局、無樣本顯示破折號',()=>{assert.equal(winRate({wins:2,losses:1,draws:5}),'66.7%');assert.equal(winRate({wins:0,losses:0,draws:1}),'—')});
test('正負積分顯示',()=>{assert.equal(signedDelta(20),'+20');assert.equal(signedDelta(-20),'-20');assert.equal(signedDelta(0),'0')});
