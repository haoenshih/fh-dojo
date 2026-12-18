import {modeOf,ruleOf} from './competition.mjs';
export const SCREEN_VIEWS={broadcast:'專業轉播',stations:'場地比分',bracket:'對戰輪次',results:'完賽結果',draw:'公開抽籤'};
export function parseScreenParams(search){const p=new URLSearchParams(search);const raw=p.get('station'),station=/^(?:[1-9]|1[0-6])$/.test(raw||'')?raw:'all';const event=p.get('event')||'',v=p.get('view');return {event:event.length<=80?event:'',station,view:Object.hasOwn(SCREEN_VIEWS,v)?v:'stations'}}
export function screenHref(event='',station='all',view='stations'){const p=new URLSearchParams();if(event)p.set('event',event);if(station!=='all'&&/^(?:[1-9]|1[0-6])$/.test(String(station)))p.set('station',String(station));if(Object.hasOwn(SCREEN_VIEWS,view)&&view!=='stations')p.set('view',view);return '/screen'+(p.size?'?'+p.toString():'')}
export function stationNumber(num){const n=Number(num);return Number.isInteger(n)&&n>=1&&n<=16?n:1}
const ordered=rows=>rows.slice().sort((a,b)=>a.round-b.round||a.position-b.position||String(a.id).localeCompare(String(b.id)));
export function screenModel(data){
 const e=data.event;if(!e)return null;const multi=modeOf(e)==='multi',rows=ordered((multi?data.heats:data.matches)||[]),stationCount=stationNumber(e.stations);
 const stations=Array.from({length:stationCount},(_,i)=>{const n=i+1,queue=rows.filter(r=>r.station===n&&r.status==='pending'),done=rows.filter(r=>r.station===n&&r.status==='done');return {station:n,current:queue[0]||null,next:queue[1]||null,waiting:queue.length,last:done.at(-1)||null}});
 const done=rows.filter(r=>r.status==='done'),recent=done.slice().sort((a,b)=>String(b.finished_at||'').localeCompare(String(a.finished_at||''))||b.round-a.round||b.position-a.position);
 return {event:e,multi,stations,rows,done:done.length,total:rows.length,pending:rows.length-done.length,round:Math.max(0,...rows.map(r=>r.round)),active:stations.filter(s=>s.current).length,recent,progress:rows.length?Math.floor(done.length/rows.length*100):0};
}
export function screenName(data,id){if(!id)return '輪空';if(modeOf(data.event)==='team'){const t=(data.event_teams||[]).find(x=>x.captain_id===id);if(t)return t.team_name}return (data.profiles||[]).find(p=>p.id===id)?.display_name||'選手'}
export function screenCompetitors(data,row){
 if(!row)return [];
 if(modeOf(data.event)==='multi')return (data.heat_entries||[]).filter(x=>x.heat_id===row.id).slice().sort((a,b)=>(a.place??999)-(b.place??999)||String(a.player_id).localeCompare(String(b.player_id))).map(x=>({id:x.player_id,name:screenName(data,x.player_id),score:x.score,place:x.place??null,winner:row.status==='done'&&x.place!=null&&x.place<=row.advance_count}));
 return [{id:row.a,name:screenName(data,row.a),score:row.forfeit_by?(row.forfeit_by===row.a?'棄權':'勝出'):row.b?row.score_a:null,winner:row.status==='done'&&row.winner===row.a},{id:row.b||'bye',name:screenName(data,row.b),score:row.forfeit_by?(row.forfeit_by===row.b?'棄權':'勝出'):row.b?row.score_b:null,winner:row.status==='done'&&!!row.b&&row.winner===row.b}];
}
export const scoreUnit=e=>['bo1','bo3','bo5'].includes(ruleOf(e))?'勝局':ruleOf(e)==='custom'?'成績':'分';
export function screenFreshness(last,now=Date.now(),error=''){if(error)return 'error';if(!last)return 'loading';return now-last>18000?'stale':'fresh'}
