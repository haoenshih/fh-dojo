import test from 'node:test';import assert from 'node:assert/strict';
import {eligible,validDraw,seedOrder,shuffleDraw,swapSlots,podium} from '../lib/draw.mjs';
import {singleBracket} from '../lib/single-bracket.mjs';
import {exportModel} from '../lib/bracket-export.mjs';
import {screenHref,parseScreenParams} from '../lib/projection.mjs';
const ids=Array.from({length:8},(_,i)=>'p'+(i+1));
test('種子分散、每人恰好一格、交換不修改原陣列',()=>{const s=shuffleDraw(ids,ids.slice(0,4),()=>.5);assert.deepEqual(seedOrder(8),[1,8,4,5,2,7,3,6]);assert.ok(validDraw(s,ids));assert.equal(s[0],ids[0]);assert.equal(s[4],ids[1]);assert.notEqual(s.indexOf(ids[2])>>1,s.indexOf(ids[3])>>1);const t=swapSlots(s,0,7);assert.equal(t[0],s[7]);assert.equal(s[0],ids[0]);assert.ok(!validDraw([...ids.slice(0,7),ids[0]],ids));assert.deepEqual(eligible([{checked_in:true,player_id:'b'},{checked_in:false,player_id:'a'}]),['b']);assert.ok(validDraw(shuffleDraw(ids.slice(0,7),['p1','p2']),ids.slice(0,7)))});
test('公開籤表的抽籤位置及圖片匯出（不編造比分）',()=>{const event={format:'single',status:'open',capacity:32,name:'測試'};const draw={slots:ids};const g=singleBracket(event,[],8,draw);assert.equal(g.count,8);assert.equal(g.columns[0].nodes[0].players[0].id,'p1');assert.equal(g.columns[0].nodes[0].match,null);const model=exportModel({event,draw,registered:8,name:x=>x});assert.equal(model.columns[0].nodes[0].rows[0].score,'—');assert.equal(model.links.length,6);assert.equal(parseScreenParams(new URL(screenHref('e','all','draw'),'https://example.com').search).view,'draw')});
test('只從有效決賽與兩場準決賽推導亞軍、並列季軍',()=>{const event={status:'finished',format:'single',champion:'a'};const rows=[{round:1,a:'a',b:'b',winner:'a',status:'done'},{round:1,a:'c',b:'d',winner:'c',status:'done'},{round:2,a:'a',b:'c',winner:'a',status:'done'}];assert.deepEqual(podium(event,rows),[{place:1,id:'a'},{place:2,id:'c'},{place:3,id:'b'},{place:3,id:'d'}]);assert.equal(podium({...event,revival_enabled:true},rows).length,1);assert.equal(podium({...event,format:'swiss'},rows).length,1);assert.equal(podium(event,rows.slice(1)).length,2)});
test('11人公開籤表首輪5位輪空，預覽及匯出同實際配對',()=>{
 const slots=Array.from({length:11},(_,i)=>'p'+(i+1)),event={format:'single',status:'open',capacity:32};
 const g=singleBracket(event,[],11,{slots});assert.equal(g.count,11);assert.equal(g.columns[0].nodes.filter(n=>n.bye).length,5);
 assert.deepEqual(g.columns[0].nodes.flatMap(n=>n.players.map(p=>p.id)).filter(Boolean),slots);
 assert.equal(exportModel({event,draw:{slots},registered:11}).columns[0].nodes.flatMap(n=>n.rows).filter(r=>r.label==='輪空・直接晉級').length,5);
});
