import {SPORTS,sportOf,modeOf,ruleOf} from './competition.mjs';
import {applyEventPoints,botIds,eligibleMatch} from './event-points.mjs';
import {standings} from './tournament.mjs';

export const categoryMeta={
  'PLAKORO寶可骰':{symbol:'⚄',color:'#b7a8ff',label:'PLAKORO'},
  '戰鬥陀螺':{symbol:'✳',color:'#c8ff38',label:'BEYBLADE'},
  '寶可夢卡牌':{symbol:'◈',color:'#f8c75e',label:'POKÉMON TCG'},
  '航海王卡牌':{symbol:'⚓',color:'#f58a83',label:'ONE PIECE TCG'},
  '四驅車':{symbol:'⚑',color:'#73baff',label:'MINI 4WD'}
};
export const categoryInfo=s=>Object.hasOwn(categoryMeta,s)?categoryMeta[s]:{symbol:'✦',color:'#c6a7ff',label:'CUSTOM'};
export const categories=events=>[...new Set([...SPORTS,...events.map(sportOf)])];
export function filterEvents(events,{sport='all',store='all',status='all',mode='all',search=''}={}){
 const term=search.trim().toLocaleLowerCase('zh-TW');
 return events.filter(e=>(sport==='all'||sportOf(e)===sport)&&(store==='all'||e.store_id===store)&&(status==='all'||e.status===status)&&(mode==='all'||modeOf(e)===mode)&&(!term||[e.name,e.description,sportOf(e)].some(v=>String(v||'').toLocaleLowerCase('zh-TW').includes(term)))).slice().sort((a,b)=>String(a.starts_at||'').localeCompare(String(b.starts_at||''))||String(a.id).localeCompare(String(b.id)));
}
export function categorySummary(events){return {total:events.length,open:events.filter(e=>e.status==='open').length,running:events.filter(e=>e.status==='running').length,finished:events.filter(e=>e.status==='finished').length}}
export function sportRanking(data,sport,store,mode){
 // Never mix points from unlike games or different participant modes.
 if(sport==='all')return [];
 const eligible=filterEvents(data.events,{sport,store,mode});
 const eventMap=new Map(eligible.map(e=>[e.id,e]));
 const bots=botIds(data);
 const scoreRows=(data.matches||[]).filter(m=>eventMap.has(m.event_id)&&eligibleMatch(m,bots)&&(!eventMap.get(m.event_id).event_points_v2||!m.forfeit_by));
 if(mode==='multi'){
  const winners=new Map();
  for(const e of eligible)if(e.status==='finished'&&e.champion)winners.set(e.champion,(winners.get(e.champion)||0)+1);
  return [...winners].map(([id,n])=>({id,n,points:n*3})).sort((a,b)=>b.points-a.points||a.id.localeCompare(b.id));
 }
 const teamIds=new Map((data.event_teams||[]).map(t=>[t.event_id+'|'+t.captain_id,t.team_id]));
 const mapped=scoreRows.map(m=>{
  const score_direction=ruleOf(eventMap.get(m.event_id))==='custom'?eventMap.get(m.event_id).score_direction:'higher';
  if(mode!=='team')return {...m,score_direction};
  const team=id=>teamIds.get(m.event_id+'|'+id);
  return {...m,a:team(m.a),b:team(m.b),winner:team(m.winner),score_direction};
 }).filter(m=>m.a&&m.b&&m.a!==m.b&&[m.a,m.b].includes(m.winner));
 const ids=[...new Set(mapped.flatMap(m=>[m.a,m.b]))];
 const rows=standings(ids,mapped);
 if(mode==='individual'){
  applyEventPoints(rows,mapped,eventMap);
  const bonuses=new Map();
  for(const e of eligible)if(e.status==='finished'&&e.prize_awarded_at)for(const a of e.prize_awards||[])if(Number(a.points)>0)bonuses.set(a.player_id,(bonuses.get(a.player_id)||0)+Number(a.points));
  for(const [id,points] of bonuses){let row=rows.find(x=>x.id===id);if(!row){row={id,wins:0,losses:0,for:0,against:0,byes:0,points:0};rows.push(row)}row.points+=points;row.prizePoints=points}
  rows.sort((a,b)=>b.points-a.points||(b.for-b.against)-(a.for-a.against)||b.for-a.for||a.id.localeCompare(b.id));
 }
 return rows;
}
export function getCategoryUrl(current,sport,tab='events'){
 const u=new URL(current);
 if(sport==='all')u.searchParams.delete('sport');else u.searchParams.set('sport',sport);
 if(tab==='rank'||tab==='live')u.searchParams.set('view',tab);else u.searchParams.delete('view');
 return u;
}
