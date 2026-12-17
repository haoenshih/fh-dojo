import {test} from 'node:test';import assert from 'node:assert/strict';
import {normalizeCard,validCard,formatCard,playerNumber,cardMatrix,sportRatings} from '../lib/player-card.mjs';
import {validCheckin} from '../lib/venue.mjs';
test('選手證代碼與報到碼分離，QR 及獨立競技數據',()=>{const code='0123456789ABCDEF0123456789ABCDEF';assert.equal(playerNumber(12),'FH-000012');assert.equal(normalizeCard('fh33:'+formatCard(code)),code);assert.ok(validCard(code));assert.ok(!validCheckin(code));assert.ok(!validCard('FH30:123456ABCDEF'));assert.equal(cardMatrix(code).length,cardMatrix(code)[0].length);const [a,b]=sportRatings({ratings:{'戰鬥陀螺':{rating:{points:15,rank:3}},'PLAKORO寶可骰':{rating:{points:1200,tier:'gold'}}},seasons:{}});assert.equal(a.points,15);assert.equal(b.tier,'黃金');assert.equal(b.points,1200)});
