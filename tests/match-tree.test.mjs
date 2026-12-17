import test from 'node:test';
import assert from 'node:assert/strict';
import {matchTree,matchPath,MATCH_TREE as G} from '../lib/match-tree.mjs';
const m=(id,round,position,a,b,winner,status='done',group_name='瑞士輪')=>({id,event_id:'e',round,position,station:1,a,b,winner,score_a:3,score_b:4,status,group_name});
test('瑞士制截圖的 8 人兩輪：八名選手皆有真實路線，敗者不會消失',()=>{
 const matches=[m('m1',1,1,'01','02','02'),m('m2',1,2,'03','04','03'),m('m3',1,3,'05','06','06'),m('m4',1,4,'07','08','07'),m('m5',2,1,'06','07',null,'pending'),m('m6',2,2,'03','02',null,'pending'),m('m7',2,3,'01','04',null,'pending'),m('m8',2,4,'05','08',null,'pending')];
 const g=matchTree(matches,{id:'e',format:'swiss',status:'running'});
 assert.equal(g.columns.length,2);assert.equal(g.links.length,8);
 assert.equal(g.links.filter(l=>l.outcome==='win').length,4);assert.equal(g.links.filter(l=>l.outcome==='loss').length,4);
 assert.deepEqual(g.links.filter(l=>l.from==='m1').map(l=>[l.player,l.to]),[['02','m6'],['01','m7']]);
 assert.equal(g.links.find(l=>l.player==='01').outcome,'loss');
 assert.ok(g.links.every(l=>matchPath(l).startsWith('M ')&&!matchPath(l).includes('NaN')));
 assert.equal(new Set(g.links.map(l=>l.elbow)).size,8);
});
test('單淘汰只連實際晉級者，完賽顯示正式冠軍，而非推測冠軍',()=>{
 const h=[m('a',1,1,'p','q','p'),m('b',1,2,'r','s','r'),m('c',2,1,'p','r','r')];
 const g=matchTree(h,{format:'single',status:'finished',champion:'r'});
 assert.deepEqual(g.links.map(l=>[l.player,l.from,l.to]),[['p','a','c'],['r','b','c'],['r','c','champion']]);
 assert.equal(g.columns.at(-1).nodes[0].champion,'r');
 assert.ok(matchTree(h,{status:'running'}).columns.length===2);
});
test('雙淘汰及復活有跨輪空等候，不畫成不存在的對戰',()=>{
 const h=[m('a',1,1,'p','q','p'),m('b',1,2,'r','s','r'),m('c',2,1,'p','r','p'),m('d',3,1,'q','r',null,'pending')];
 const g=matchTree(h,{status:'running',format:'double'});
 const loss=g.links.find(l=>l.player==='q');assert.equal(loss.from,'a');assert.equal(loss.to,'d');assert.equal(loss.outcome,'loss');assert.equal(loss.skip,true);assert.ok(loss.track<g.columns[0].nodes[0].y);assert.ok(matchPath(loss).includes(' V '));
});
test('輪空不建立虛擬選手，跨賽事資料與未完成上一輪不畫線',()=>{
 const h=[m('a',1,1,'p',null,'p'),m('b',2,1,'p','q',null,'pending'),m('c',3,1,'p','q',null,'pending'),{...m('x',1,3,'z','w','z'),event_id:'other'}];
 const g=matchTree(h,{id:'e'});assert.equal(g.links.length,1);assert.equal(g.links[0].outcome,'bye');assert.deepEqual(g.players,['p','q']);assert.ok(g.columns.every(c=>c.nodes.every(n=>n.x+G.card<=g.width&&n.y+G.height<=g.height)));
 assert.equal(matchTree([]).columns.length,0);
});
test('分組循環賽敗者與勝者都照正式下一輪名單續賽；無總冠軍不生成冠軍節點',()=>{
 const h=[m('a',1,1,'p','q','p'),m('b',1,2,'r','s','s'),m('c',2,1,'p','r','r'),m('d',2,2,'q','s','s')];
 const g=matchTree(h,{format:'round_robin',status:'finished',champion:null});
 assert.equal(g.links.length,4);assert.equal(g.columns.length,2);assert.deepEqual(g.links.filter(l=>l.outcome==='loss').map(l=>l.player),['r','q']);
});
