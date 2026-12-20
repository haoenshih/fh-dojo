import test from 'node:test';
import assert from 'node:assert/strict';
import {singleBracket,bracketPath,BRACKET} from '../lib/single-bracket.mjs';
const event={format:'single',status:'open',capacity:32};
const match=(round,position,a,b,winner)=>({round,position,a,b,winner,status:winner?'done':'pending',score_a:4,score_b:2});
test('32-person preview has every bracket slot and 30 orthogonal lines without player IDs',()=>{
 const g=singleBracket(event,[],4);
 assert.deepEqual(g.columns.map(c=>c.nodes.length),[16,8,4,2,1]);
 assert.equal(g.links.length,30);
 assert.equal(g.registered,4);
 assert.ok(g.columns.every(c=>c.nodes.every(n=>n.players.every(p=>p.id===null))));
 assert.ok(g.links.every(l=>!l.confirmed&&bracketPath(l).includes(' V ')));
 const [a,b]=g.columns[0].nodes;assert.equal(g.columns[1].nodes[0].y,(a.y+b.y)/2);
 assert.equal(g.height,BRACKET.top+15*BRACKET.step+BRACKET.height+BRACKET.pad);
});
test('actual draw uses attendance rather than capacity and confirms only recorded winner routes',()=>{
 const rows=[match(1,1,'a','b','a'),match(1,2,'c','d','d')];
 let g=singleBracket({...event,status:'running'},rows,4);
 assert.equal(g.count,4);assert.equal(g.columns[1].nodes[0].match,null);assert.ok(g.links.every(l=>!l.confirmed));
 g=singleBracket({...event,status:'finished',champion:'d'},[...rows,match(2,1,'a','d','d')],4);
 assert.equal(g.champion,'d');assert.ok(g.links.every(l=>l.confirmed));
});
test('first-round bye supports fixed routes; revived or different pairing never implies a fixed live route',()=>{
 const rows=[match(1,1,'a','b','a'),match(1,2,'c','d','d')];
 assert.equal(singleBracket({...event,status:'running',revival_enabled:true},rows),null);
 assert.equal(singleBracket({...event,status:'running'},[...rows,match(2,1,'a','c')]),null);
 assert.equal(singleBracket({...event,status:'running'},[rows[0],match(1,2,'c',null,'c')]).columns[0].nodes[1].bye,true);
 assert.equal(singleBracket({...event,format:'swiss'},[]),null);
 assert.equal(singleBracket({...event,capacity:11},[],4).fixed,false);
});
