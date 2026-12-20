import {seedOrder,firstKnockoutPairs} from './tournament.mjs';
export {seedOrder,firstKnockoutPairs};
export const eligible=entries=>entries.filter(e=>e.checked_in).map(e=>e.player_id).sort();
export function validDraw(slots,ids){return Array.isArray(slots)&&slots.length>=2&&slots.length===ids.length&&new Set(slots).size===ids.length&&slots.every(x=>ids.includes(x))}
export function shuffleDraw(ids,seeds=[],random=Math.random){
 if(ids.length<2||ids.length>256||!validDraw(ids,ids)||new Set(seeds).size!==seeds.length||seeds.some(s=>!ids.includes(s)))throw Error('報到或種子名單有誤');
 const rest=ids.filter(id=>!seeds.includes(id));for(let i=rest.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[rest[i],rest[j]]=[rest[j],rest[i]]}
 if(!seeds.length)return rest;
 const ranks=seedOrder(2**Math.ceil(Math.log2(ids.length))).filter(x=>x<=ids.length);
 return ranks.map(r=>seeds[r-1]??rest.shift());
}
export function swapSlots(slots,i,j){const next=slots.slice();if(i>=0&&j>=0&&i<next.length&&j<next.length)[next[i],next[j]]=[next[j],next[i]];return next}
export function podium(event,matches){
 if(event.status!=='finished')return [];
 if(event.event_points_v2&&Array.isArray(event.event_rank_awards))return event.event_rank_awards.map(x=>({place:x.place,id:x.player_id,points:x.points}));
 if(!event.champion)return [];
 if(event.prize_awarded_at&&event.prize_awards?.length)return event.prize_awards.filter(x=>x.place<=4).sort((a,b)=>a.place-b.place).map(x=>({place:x.place,id:x.player_id,points:x.points}));
 const result=[{place:1,id:event.champion}];
 if(event.format!=='single'||event.revival_enabled||event.participant_mode==='multi'||!matches.length)return result;
 const end=Math.max(...matches.map(m=>m.round)),finals=matches.filter(m=>m.round===end);
 const final=finals.length===1?finals[0]:null;
 if(!final||final.status!=='done'||!final.b||final.winner!==event.champion)return result;
 const second=final.a===final.winner?final.b:final.a;result.push({place:2,id:second});
 const semis=matches.filter(m=>m.round===end-1);
 if(semis.length===2&&semis.every(m=>m.b&&m.status==='done'&&[final.a,final.b].includes(m.winner))&&new Set(semis.map(m=>m.winner)).size===2)
 for(const m of semis)result.push({place:3,id:m.winner===m.a?m.b:m.a});
 return result;
}
