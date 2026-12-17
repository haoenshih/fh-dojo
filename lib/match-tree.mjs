// Connect the same registered entrant across actual scheduled matches.
// Switzerland / round robin: losses do not imply elimination. Double elimination
// and revival may have gaps between appearances; no invented pairings.
export const MATCH_TREE={card:276,gap:120,head:53,row:34,height:132,space:24,pad:14,top:54};
export function matchTree(matches=[],event={}){
 const g=MATCH_TREE,rounds=new Map(),previous=new Map(),links=[],all=[];
 const ordered=[...matches].filter(m=>!event.id||!m.event_id||m.event_id===event.id).sort((a,b)=>a.round-b.round||a.position-b.position||String(a.id).localeCompare(String(b.id)));
 for(const m of ordered){
  const players=[m.a,m.b].map((id,i)=>({id:id||null,score:m.forfeit_by?(m.forfeit_by===id?'棄權':'勝出'):m.b?(i?m.score_b:m.score_a):null,outcome:!m.b?'bye':m.status!=='done'?'pending':m.winner===id?'win':'loss'}));
  const n={id:m.id,match:m,players};
  if(!rounds.has(m.round))rounds.set(m.round,[]);rounds.get(m.round).push(n);all.push(n);
 }
 const columns=[...rounds].map(([round,nodes])=>({round,label:'第 '+round+' 輪',nodes}));
 if(!columns.length)return {columns:[],links:[],players:[],width:0,height:0};
 const last=columns.at(-1);
 if(event.status==='finished'&&event.champion)columns.push({round:last.round+1,label:'冠軍',nodes:[{id:'champion',champion:event.champion,players:[{id:event.champion,outcome:'champion'}]}]});
 columns.forEach((c,i)=>{c.index=i;c.x=g.pad+i*(g.card+g.gap);for(const n of c.nodes){n.column=i;n.x=c.x;}});
 for(const c of columns)for(const n of c.nodes){
  for(let row=0;row<n.players.length;row++){
   const p=n.players[row];if(!p.id)continue;
   const prev=previous.get(p.id);
   if(prev&&prev.node.column<c.index&&prev.node.match?.status==='done'){
    links.push({from:prev.node.id,to:n.id,player:p.id,outcome:n.champion?'champion':prev.node.players[prev.row].outcome,fromNode:prev.node,toNode:n,fromRow:prev.row,toRow:row,skip:c.index-prev.node.column>1});
   }
   previous.set(p.id,{node:n,row});
  }
 }
 // Route a player who sat out a round through a separate track above the cards,
 // rather than drawing a fake match or running a line through unrelated cards.
 const skipCount=links.filter(l=>l.skip).length,top=g.top+skipCount*10;
 const heightFor=c=>c.nodes.length*g.height+Math.max(0,c.nodes.length-1)*g.space;
 const content=Math.max(...columns.map(heightFor));
 for(const c of columns){let y=top+(content-heightFor(c))/2;for(const n of c.nodes){n.y=y;y+=g.height+g.space;}}
 let lane=0;
 const gapCounts=new Map(),gapUsed=new Map();
 for(const l of links)if(!l.skip)gapCounts.set(l.fromNode.column,(gapCounts.get(l.fromNode.column)||0)+1);
 const paths=links.map(l=>{
  const x1=l.fromNode.x+g.card,y1=l.fromNode.y+g.head+(l.fromRow+.5)*g.row;
  const x2=l.toNode.x,y2=l.toNode.champion?l.toNode.y+g.height/2:l.toNode.y+g.head+(l.toRow+.5)*g.row;
  const track=l.skip?g.top+4+10*(lane++):null;
  const key=l.fromNode.column,j=gapUsed.get(key)||0;
  if(!l.skip)gapUsed.set(key,j+1);
  const elbow=l.skip?null:x1+15+(x2-x1-30)*(j+1)/((gapCounts.get(key)||1)+1);
  return {from:l.from,to:l.to,player:l.player,outcome:l.outcome,x1,y1,x2,y2,elbow,track,skip:l.skip};
 });
 return {columns,links:paths,players:[...new Set(all.flatMap(n=>n.players.map(p=>p.id).filter(Boolean)))],width:g.pad*2+columns.length*g.card+(columns.length-1)*g.gap,height:top+content+g.pad};
}
export function matchPath(l){
 if(l.skip){const a=l.x1+25,b=l.x2-25;return `M ${l.x1} ${l.y1} H ${a} V ${l.track} H ${b} V ${l.y2} H ${l.x2}`;}
 const mid=l.elbow??(l.x1+l.x2)/2;
 return `M ${l.x1} ${l.y1} H ${mid} V ${l.y2} H ${l.x2}`;
}
