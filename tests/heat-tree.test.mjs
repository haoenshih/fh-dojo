import test from 'node:test';
import assert from 'node:assert/strict';
import {heatTree,heatLinkPath,TREE} from '../lib/heat-tree.mjs';
const heat=(id,round,position,advance_count,status='done')=>({id,event_id:'e',round,position,advance_count,status,station:position});
const players=(heat_id,ids,ranked=true)=>ids.map((player_id,i)=>({heat_id,player_id,score:i*10,place:ranked?i+1:null}));
test('多人交錯分組：以真正的晉級者連接群組，不猜測固定樹枝',()=>{
 const h=[heat('a',1,1,2),heat('b',1,2,2),heat('c',2,1,1,'pending'),heat('d',2,2,1,'pending')];
 const e=[...players('a',['p1','p2','x']),...players('b',['p3','p4','y']),...players('c',['p1','p3'],false),...players('d',['p2','p4'],false)];
 const g=heatTree(h,e,{id:'e',status:'running'});
 assert.deepEqual(g.links.map(l=>[l.from,l.to,l.players]),[['a','c',['p1']],['a','d',['p2']],['b','c',['p3']],['b','d',['p4']]]);
 assert.equal(g.columns[0].nodes[0].players[2].advanced,false);assert.equal(g.columns[1].nodes[0].players[0].advanced,false);
 assert.ok(g.links.every(l=>!heatLinkPath(l).includes('NaN')));
});
test('尚未生成下一輪、待確認成績及跨輪資料不得製造不存在的連線',()=>{
 const h=[heat('a',1,1,1,'pending'),heat('b',2,1,1),heat('z',4,1,1)];
 const e=[...players('a',['p'],true),...players('b',['p'],true),...players('z',['p'],true)];
 assert.equal(heatTree(h,e,{id:'e',status:'running'}).links.length,0);
 assert.equal(heatTree([heat('a',1,1,1)],players('a',['p','q']),{status:'running'}).columns.length,1);
 assert.equal(heatTree([],[],{status:'open'}).columns.length,0);
});
test('完賽冠軍為資料庫正式冠軍，不以預測比分或待結算名次代替',()=>{
 const h=[heat('a',1,1,1)];
 const e=players('a',['p','q']);
 const g=heatTree(h,e,{status:'finished',champion:'p'});
 assert.equal(g.columns.at(-1).nodes[0].champion,'p');assert.deepEqual(g.links[0].players,['p']);
 assert.equal(heatTree(h,e,{status:'running',champion:'p'}).columns.length,1);
});
test('64 人、16 人一組：節點互不重疊，連線坐標及畫布範圍正確',()=>{
 const h=Array.from({length:4},(_,i)=>heat('h'+i,1,i+1,8));
 const e=h.flatMap((x,i)=>players(x.id,Array.from({length:16},(_,j)=>'p'+(i*16+j))));
 const next=[heat('n0',2,1,8,'pending'),heat('n1',2,2,8,'pending')]; const winners=e.filter(x=>x.place<=8).map(x=>x.player_id);
 const g=heatTree([...h,...next],[...e,...players('n0',winners.filter((_,i)=>i%2===0),false),...players('n1',winners.filter((_,i)=>i%2===1),false)],{id:'e',status:'running'});
 assert.equal(g.links.reduce((n,l)=>n+l.players.length,0),32);
 for(const col of g.columns){for(let i=0;i<col.nodes.length;i++){const n=col.nodes[i];assert.ok(n.y+n.height<=g.height);assert.ok(n.x+TREE.card<=g.width);if(i)assert.ok(col.nodes[i-1].y+col.nodes[i-1].height<n.y)}}
});
