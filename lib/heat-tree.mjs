// The view mirrors the persisted heats. Never guess future group assignments.
export const TREE={card:320,gap:108,header:54,row:38,foot:12,space:26,top:54,pad:12};
export function heatTree(heats=[],entries=[],event={}){
 const {card,gap,header,row,foot,space,top,pad}=TREE;
 const byHeat=new Map();
 for(const e of entries){if(!byHeat.has(e.heat_id))byHeat.set(e.heat_id,[]);byHeat.get(e.heat_id).push(e)}
 const rounds=new Map();
 for(const h of [...heats].sort((a,b)=>a.round-b.round||a.position-b.position||String(a.id).localeCompare(String(b.id)))){
  if(event.id&&h.event_id&&h.event_id!==event.id)continue;
  const rows=(byHeat.get(h.id)||[]).slice().sort((a,b)=>(a.place??Infinity)-(b.place??Infinity)||String(a.player_id).localeCompare(String(b.player_id)));
  const players=rows.map(e=>({...e,advanced:h.status==='done'&&e.place!=null&&e.place>0&&e.place<=h.advance_count}));
  const node={id:h.id,heat:h,players,height:header+Math.max(1,players.length)*row+foot};
  if(!rounds.has(h.round))rounds.set(h.round,[]);rounds.get(h.round).push(node);
 }
 const columns=[...rounds].map(([round,nodes])=>({round,label:'第 '+round+' 輪',nodes}));
 if(!columns.length)return {columns:[],links:[],width:0,height:0};
 const last=columns.at(-1);
 if(event.status==='finished'&&event.champion){
  columns.push({round:last.round+1,label:'冠軍',nodes:[{id:'champion',champion:event.champion,players:[{player_id:event.champion}],height:106}]});
 }
 const size=c=>c.nodes.reduce((n,h)=>n+h.height,0)+Math.max(0,c.nodes.length-1)*space;
 const content=Math.max(...columns.map(size));
 columns.forEach((c,i)=>{
  c.x=pad+i*(card+gap);let y=top+(content-size(c))/2;
  c.nodes.forEach(n=>{n.x=c.x;n.y=y;y+=n.height+space});
 });
 const links=[];
 for(let i=1;i<columns.length;i++){
  const a=columns[i-1],b=columns[i];if(b.round!==a.round+1)continue;
  for(const from of a.nodes){
   const winners=new Set(from.players.filter(p=>p.advanced).map(p=>p.player_id));
   if(!winners.size)continue;
   for(const to of b.nodes){
    const players=to.players.map(p=>p.player_id).filter(p=>winners.has(p));
    if(!players.length)continue;
    links.push({from:from.id,to:to.id,players,x1:from.x+card,y1:from.y+from.height/2,x2:to.x,y2:to.y+to.height/2});
   }
  }
 }
 return {columns,links,width:pad*2+columns.length*card+(columns.length-1)*gap,height:top+content+pad};
}
export function heatLinkPath(l){const mid=(l.x1+l.x2)/2;return `M ${l.x1} ${l.y1} C ${mid} ${l.y1}, ${mid} ${l.y2}, ${l.x2} ${l.y2}`}
