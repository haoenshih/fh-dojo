import {botIds,eligibleMatch} from './event-points.mjs';
import {sportRanking} from './catalog.mjs';
export const HOME_SPORTS=['戰鬥陀螺','PLAKORO寶可骰'];
export const sportDisplay=s=>s==='戰鬥陀螺'?'BEYBLADE X 戰鬥陀螺':s;
export function sportRankingMovement(data,store='all',sport='戰鬥陀螺'){
 const ids=new Set(data.events.filter(e=>(e.sport||'戰鬥陀螺')===sport&&(e.participant_mode||'individual')==='individual'&&(store==='all'||store===e.store_id)).map(e=>e.id));
 const bots=botIds(data);
 const eligible=data.matches.filter(m=>ids.has(m.event_id)&&eligibleMatch(m,bots)&&(!data.events.find(e=>e.id===m.event_id)?.event_points_v2||!m.forfeit_by)&&m.finished_at).sort((a,b)=>String(b.finished_at).localeCompare(String(a.finished_at))||String(b.id).localeCompare(String(a.id)));
 const last=eligible[0],lastPrize=data.events.filter(e=>ids.has(e.id)&&e.prize_awarded_at).sort((a,b)=>String(b.prize_awarded_at).localeCompare(String(a.prize_awarded_at))||String(b.id).localeCompare(String(a.id)))[0],prizeLatest=lastPrize&&(!last||String(lastPrize.prize_awarded_at)>=String(last.finished_at));
 const current=sportRanking(data,sport,store,'individual');
 const previous=prizeLatest?sportRanking({...data,events:data.events.map(e=>e.id===lastPrize.id?{...e,prize_awarded_at:null}:e)},sport,store,'individual'):last?sportRanking({...data,matches:data.matches.filter(m=>m.id!==last.id)},sport,store,'individual'):current;
 const ranks=new Map(previous.map((r,i)=>[r.id,i+1]));
 return current.map((r,i)=>({...r,rank:i+1,movement:(last||prizeLatest)?(ranks.has(r.id)?ranks.get(r.id)-(i+1):null):0}));
}
export const bladeRankingMovement=(data,store='all')=>sportRankingMovement(data,store,'戰鬥陀螺');
export function roomOutcome(room,history){
 const h=history?.find(x=>x.room_id===room.id);
 return h?{result:h.result,delta:h.rated?Number(h.delta):null}:null;
}
export const isLandscape=(width,height)=>width>height;
