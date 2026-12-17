import {sportRanking} from './catalog.mjs';
export const HOME_SPORTS=['戰鬥陀螺','PLAKORO寶可骰'];
export const sportDisplay=s=>s==='戰鬥陀螺'?'BEYBLADE X 戰鬥陀螺':s;
export function bladeRankingMovement(data,store='all'){
 const ids=new Set(data.events.filter(e=>(e.sport||'戰鬥陀螺')==='戰鬥陀螺'&&(e.participant_mode||'individual')==='individual'&&(store==='all'||store===e.store_id)).map(e=>e.id));
 const eligible=data.matches.filter(m=>ids.has(m.event_id)&&m.status==='done'&&m.a&&m.b&&[m.a,m.b].includes(m.winner)&&m.finished_at).sort((a,b)=>String(b.finished_at).localeCompare(String(a.finished_at))||String(b.id).localeCompare(String(a.id)));
 const last=eligible[0];
 const current=sportRanking(data,'戰鬥陀螺',store,'individual');
 const previous=last?sportRanking({...data,matches:data.matches.filter(m=>m.id!==last.id)},'戰鬥陀螺',store,'individual'):current;
 const ranks=new Map(previous.map((r,i)=>[r.id,i+1]));
 return current.map((r,i)=>({...r,rank:i+1,movement:last?(ranks.has(r.id)?ranks.get(r.id)-(i+1):null):0}));
}
export function roomOutcome(room,history){
 const h=history?.find(x=>x.room_id===room.id);
 return h?{result:h.result,delta:h.rated?Number(h.delta):null}:null;
}
export const isLandscape=(width,height)=>width>height;
