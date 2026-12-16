import {sportRanking,categories} from './catalog.mjs';
import {sportOf} from './competition.mjs';
export const TEAM_STATUS={pending:'待審核',accepted:'已加入',rejected:'未通過',invited:'待接受邀請',left:'已退出',removed:'已移除',cancelled:'已取消'};
export const terminal=s=>!s||['rejected','left','removed','cancelled'].includes(s);
export function teamRoster(team,requests){return [...new Set([team.owner_id,...requests.filter(r=>r.team_id===team.id&&r.status==='accepted').map(r=>r.player_id)].filter(Boolean))]}
export function teamActions(team,row,uid){
 if(!uid||uid===team.owner_id)return [];
 if(row?.status==='invited')return ['accept_invite','reject_invite'];
 if(row?.status==='pending')return ['withdraw'];
 if(row?.status==='accepted')return ['leave'];
 return team.recruiting!==false&&terminal(row?.status)?['apply']:[];
}
export function findTeams(teams,requests,uid,{scope='all',search=''}={},name=()=> ''){
 const q=search.trim().toLowerCase();
 return teams.filter(t=>(scope==='all'||(scope==='mine'&&(t.owner_id===uid||requests.some(r=>r.team_id===t.id&&r.player_id===uid&&r.status==='accepted')))||(scope==='recruiting'&&t.recruiting!==false))&&(!q||[t.name,t.tag,t.description,name(t.owner_id)].some(s=>String(s||'').toLowerCase().includes(q))));
}
export function teamHistory(data,teamId){
 const rows=(data.event_teams||[]).filter(t=>t.team_id===teamId),byEvent=new Map(data.events.map(e=>[e.id,e]));
 return rows.map(t=>{
  const event=byEvent.get(t.event_id);if(!event)return null;
  const matches=data.matches.filter(m=>m.event_id===t.event_id&&m.status==='done'&&m.b&&[m.a,m.b].includes(t.captain_id)&&[m.a,m.b].includes(m.winner));
  const wins=matches.filter(m=>m.winner===t.captain_id).length;
  return {event,teamName:t.team_name,captain:t.captain_id, wins,losses:matches.length-wins,champion:event.status==='finished'&&event.champion===t.captain_id,roster:(data.event_team_members||[]).filter(m=>m.event_id===event.id&&m.captain_id===t.captain_id).map(m=>m.player_id)};
 }).filter(Boolean).sort((a,b)=>String(b.event.starts_at||'').localeCompare(String(a.event.starts_at||''))||a.event.id.localeCompare(b.event.id));
}
export function teamCategoryStats(data,teamId,history=teamHistory(data,teamId)){
 return categories(data.events).map(s=>{
  const relevant=history.filter(h=>sportOf(h.event)===s),ranks=sportRanking(data,s,'all','team'),index=ranks.findIndex(r=>r.id===teamId),rank=index>=0?ranks[index]:null;
  return {sport:s,events:relevant.length,champions:relevant.filter(h=>h.champion).length,rank:index<0?null:index+1,points:rank?.points||0,wins:rank?.wins||0,losses:rank?.losses||0};
 });
}
