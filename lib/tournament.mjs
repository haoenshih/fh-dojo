// Compact published slots occupy standard seeded bracket positions. Missing ranks are byes.
export function seedOrder(size){let a=[1,2];for(let n=4;n<=size;n*=2)a=a.flatMap(x=>[x,n+1-x]);return a}
export function firstKnockoutPairs(ids,group='淘汰賽'){
 if(ids.length<2)return [];
 const size=2**Math.ceil(Math.log2(ids.length)),rank=seedOrder(size);let cursor=0;
 const slots=rank.map(r=>r<=ids.length?ids[cursor++]:null),rows=[];
 for(let i=0;i<size;i+=2)rows.push({a:slots[i]||slots[i+1],b:slots[i]?slots[i+1]:null,group});
 return rows;
}
export const FORMATS={single:'單淘汰',double:'雙淘汰（勝敗組）',round_robin:'分組循環賽',swiss:'瑞士制',heats:'多人分組晉級'};
export const STATES={open:'報名中',running:'進行中',finished:'已結束'};
export function standings(ids,matches){
 const stats=Object.fromEntries(ids.map(id=>[id,{id,wins:0,losses:0,for:0,against:0,byes:0,points:0}]));
 for(const m of matches.filter(m=>m.status==='done')){
  let a=stats[m.a],b=stats[m.b]; if(!a)continue;
  if(!b){a.byes++;continue}
  const direction=m.score_direction==='lower'?-1:1;a.for+=direction*m.score_a;b.for+=direction*m.score_b;a.against+=direction*m.score_b;b.against+=direction*m.score_a;
  const win=stats[m.winner],lose=m.winner===m.a?b:a;
  if(win){win.wins++;win.points+=3;lose.losses++}
 }
 return Object.values(stats).sort((a,b)=>b.points-a.points||(b.for-b.against)-(a.for-a.against)||b.for-a.for||a.id.localeCompare(b.id));
}
export function nextRound(event,entries,matches){
 if(matches.some(m=>m.status!=='done'))throw Error('請先完成目前所有對戰');
 const ids=entries.slice().sort((a,b)=>a.seed-b.seed).map(e=>e.player_id), round=Math.max(0,...matches.map(m=>m.round))+1;
 const stats=standings(ids,matches), rows=[];
 const pair=(a,b,group='')=>rows.push({a,b:b??null,group});
 const countLoss=(id,after=0)=>matches.filter(m=>m.status==='done'&&m.b&&m.round>after&&(m.a===id||m.b===id)&&m.winner!==id).length;
 const seen=(a,b)=>matches.some(m=>m.b&&((m.a===a&&m.b===b)||(m.a===b&&m.b===a)));
 const pairs=(pool,group,avoid=false)=>{
  let remaining=pool.slice(), bye=null;
  if(remaining.length%2){bye=remaining.slice().reverse().sort((a,b)=>stats.find(s=>s.id===a).byes-stats.find(s=>s.id===b).byes)[0];remaining=remaining.filter(a=>a!==bye)}
  while(remaining.length){let a=remaining.shift(),idx=avoid?remaining.findIndex(b=>!seen(a,b)):0;if(idx<0)idx=0;pair(a,remaining.splice(idx,1)[0],group)}
  if(bye)pair(bye,null,group);
 };
 if(event.format==='single'||event.format==='double'){
  const active=ids.filter(id=>countLoss(id,entries.find(e=>e.player_id===id).revived_after_round||0)<(event.format==='single'?1:2));
  if(active.length<=1)return {round,rows,champion:active[0]||null};
  if(round===1)rows.push(...firstKnockoutPairs(active,event.format==='single'?'淘汰賽':'勝部'));
  else if(event.format==='single'){
   pairs(active,'淘汰賽');
   if(event.event_points_v2&&event.participant_mode==='individual'&&active.length===2&&!matches.some(m=>m.group_name==='季軍賽')){
    const semi=matches.filter(m=>m.round===round-1&&m.b&&m.winner&&m.group_name!=='季軍賽').map(m=>m.winner===m.a?m.b:m.a).filter(id=>!active.includes(id));
    if(new Set(semi).size===2)pair(semi[0],semi[1],'季軍賽');
   }
  }
  else{
   const w=active.filter(id=>countLoss(id)===0),l=active.filter(id=>countLoss(id)===1);
   if(w.length===1&&l.length===1)pair(w[0],l[0],'總決賽／重置決賽');
   else if(w.length===0&&l.length===2)pair(l[0],l[1],'重置決賽');
   else{if(w.length>1)pairs(w,'勝部');if(l.length>1)pairs(l,'敗部',true)}
  }
 }else if(event.format==='swiss'){
  if(round>event.swiss_rounds)return {round,rows,champion:stats[0]?.id};
  pairs(stats.map(s=>s.id),'瑞士輪',true);
 }else if(event.format==='round_robin'){
  const groups=new Map();ids.forEach((id,i)=>{const g=i%Math.min(event.group_count,ids.length);groups.set(g,[...(groups.get(g)||[]),id])});
  for(const [g,pool] of groups){
   const ring=pool.slice();if(ring.length%2)ring.push(null);
   if(round>=ring.length)continue;
   for(let i=1;i<round;i++)ring.splice(1,0,ring.pop());
   for(let j=0;j<ring.length/2;j++){let a=ring[j],b=ring[ring.length-1-j];if(a||b)pair(a||b,a?b:null,'分組 '+(g+1))}
  }
  if(!rows.length)return {round,rows,champion:null};
 }
 return {round,rows,champion:null};
}
