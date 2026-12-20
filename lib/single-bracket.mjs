import {firstKnockoutPairs} from './tournament.mjs';
// A visual bracket only; never creates or seeds matches.
export const BRACKET={card:178,height:62,step:80,gap:54,pad:14,top:48};
const power=n=>Number.isInteger(n)&&n>=2&&n<=256&&(n&(n-1))===0;
export function singleBracket(event={},matches=[],registered,draw=null){
 if(event.format!=='single'||event.participant_mode==='multi')return null;
 const relevant=matches.filter(m=>!event.id||!m.event_id||m.event_id===event.id), bronze=relevant.find(m=>m.group_name==='季軍賽');
 const rows=relevant.filter(m=>m.group_name!=='季軍賽');
 const preview=rows.length===0&&event.status==='open';
 if(!preview&&!rows.length)return null;
 const first=rows.filter(m=>m.round===1);
 const published=preview&&Array.isArray(draw?.slots)&&draw.slots.length>=2&&draw.slots.length<=256&&draw.slots.every(Boolean)&&new Set(draw.slots).size===draw.slots.length;
 const count=preview?(published?draw.slots.length:Number(event.capacity)):new Set(first.flatMap(m=>[m.a,m.b]).filter(Boolean)).size;
 // A complete first-round bracket (including explicit byes) has fixed routes unless revival is enabled.
 if(!Number.isInteger(count)||count<2||count>256)return null;
 if(!preview&&(event.revival_enabled||first.some(m=>!m.a)))return null;
 const size=2**Math.ceil(Math.log2(count)),fixed=(published||!preview||power(count))&&!event.revival_enabled;
 const planned=published?firstKnockoutPairs(draw.slots):[];
 const g=BRACKET,rounds=Math.log2(size),columns=[],links=[];
 const byKey=new Map();
 for(const m of rows){
  if(!Number.isInteger(m.round)||m.round<1||m.round>rounds||!Number.isInteger(m.position)||m.position<1||m.position>size/2**m.round||byKey.has(m.round+':'+m.position))return null;
  byKey.set(m.round+':'+m.position,m);
 }
 for(let i=0;i<rounds;i++){
  const n=size/2**(i+1),x=g.pad+i*(g.card+g.gap),label=n===1?'決賽':n===2?'4 強':(n*2)+' 強';
  const nodes=Array.from({length:n},(_,j)=>{
   const m=byKey.get((i+1)+':'+(j+1))||null;
   return {key:(i+1)+':'+(j+1),x,y:g.top+((j+.5)*2**i-.5)*g.step,match:m,round:i+1,position:j+1,bye:i===0&&(m?!m.b:published&&!planned[j]?.b),players:m?[{id:m.a,score:!m.b?null:m.forfeit_by?(m.forfeit_by===m.a?'棄權':'勝出'):m.score_a},{id:m.b,score:!m.b?null:m.forfeit_by?(m.forfeit_by===m.b?'棄權':'勝出'):m.score_b}]:[{id:published&&i===0?planned[j].a:null,score:null},{id:published&&i===0?planned[j].b:null,score:null}]};
  });
  columns.push({label,x,nodes});
 }
 if(!preview){
  if(first.length!==size/2)return null;
  for(let i=1;i<columns.length;i++)for(const [j,node] of columns[i].nodes.entries()){
   if(!node.match)continue;
   const children=columns[i-1].nodes.slice(j*2,j*2+2).map(n=>n.match);
   if(children.some(m=>m?.status!=='done'||!m.winner)||!children.every(m=>[node.match.a,node.match.b].includes(m.winner)))return null;
  }
 }
 for(let i=0;i<columns.length-1;i++)for(const [j,n] of columns[i].nodes.entries()){
  const to=columns[i+1].nodes[Math.floor(j/2)],winner=n.match?.status==='done'?n.match.winner:null;
  links.push({key:n.key,x1:n.x+g.card,y1:n.y+g.height/2,x2:to.x,y2:to.y+g.height/2,confirmed:!!winner&&!!to.match&&[to.match.a,to.match.b].includes(winner)});
 }
 return {columns,links,bronze,preview,published,fixed,count,size,registered,width:g.pad*2+rounds*g.card+(rounds-1)*g.gap,height:g.top+(size/2-1)*g.step+g.height+g.pad,champion:event.status==='finished'?event.champion:null};
}
export function bracketPath(l){const x=(l.x1+l.x2)/2;return `M ${l.x1} ${l.y1} H ${x} V ${l.y2} H ${l.x2}`;}
