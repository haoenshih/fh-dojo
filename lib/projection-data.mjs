// Public-only, event-scoped data. Never fetch membership, staff, friend, or invitation tables.
const LIMIT=50000;
async function allRows(build,order,limit=LIMIT){
 const rows=[];for(let offset=0;offset<limit;offset+=500){let q=build();for(const col of order)q=q.order(col);const {data,error}=await q.range(offset,Math.min(limit-1,offset+499));if(error)throw Error(error.message);rows.push(...(data||[]));if((data||[]).length<Math.min(500,limit-offset))return rows}
 throw Error('賽事資料超過投影讀取上限，請聯絡管理員。');
}
async function byIds(db,table,column,ids,fields,order){
 const keys=[...new Set(ids.filter(Boolean))],rows=[];for(let i=0;i<keys.length;i+=100){const block=keys.slice(i,i+100);rows.push(...await allRows(()=>db.from(table).select(fields).in(column,block),order))}return rows;
}
export async function loadScreenDirectory(db){
 const [events,stores]=await Promise.all([allRows(()=>db.from('events').select('id,name,store_id,status,starts_at,sport,participant_mode,stations,format,score_rule,target_score,score_direction'),['starts_at','id']),allRows(()=>db.from('stores').select('id,name,region'),['id'])]);
 return {events,stores};
}
export async function loadScreenEvent(db,eventId){
 if(typeof db.rpc==='function'){const q=db.rpc('fh_screen_snapshot',{p_event:eventId});const r=await q;if(!r.error)return r.data||{event:null};if(!['PGRST202','42883'].includes(r.error.code))throw Error(r.error.message)}
 const {data:event,error}=await db.from('events').select('id,name,store_id,status,starts_at,sport,participant_mode,stations,format,score_rule,target_score,score_direction,custom_rule,champion,capacity,revival_enabled').eq('id',eventId).maybeSingle();
 if(error)throw Error(error.message);if(!event)return {event:null};
 const [stores,matches,entries,event_teams,heats]=await Promise.all([
 allRows(()=>db.from('stores').select('id,name,region').eq('id',event.store_id),['id']),
 allRows(()=>db.from('matches').select('id,event_id,round,position,station,group_name,a,b,score_a,score_b,winner,status,finished_at,forfeit_by').eq('event_id',eventId),['round','position','id']),
 allRows(()=>db.from('entries').select('event_id,player_id,checked_in,seed,bib_no').eq('event_id',eventId),['player_id']),
 allRows(()=>db.from('event_teams').select('event_id,captain_id,team_id,team_name').eq('event_id',eventId),['captain_id']),
 allRows(()=>db.from('heats').select('id,event_id,round,position,station,advance_count,status,finished_at').eq('event_id',eventId),['round','position','id'])]);
 const heat_entries=await byIds(db,'heat_entries','heat_id',heats.map(h=>h.id),'heat_id,player_id,score,place',['heat_id','player_id']);
 let draw=null;
 if(event.status==='open'&&event.format==='single'){const {data,error}=await db.from('fh_event_draws').select('event_id,slots,seeds,revision,published_at').eq('event_id',eventId).maybeSingle();if(error)throw Error(error.message);draw=data||null;}
 const calls=event.status==='running'?await allRows(()=>db.from('fh_station_calls').select('event_id,station,match_id,heat_id,state,call_id,called_at').eq('event_id',eventId),['station']):[];
 const names=[event.champion,...entries.map(e=>e.player_id),...matches.flatMap(m=>[m.a,m.b,m.winner]),...heat_entries.map(h=>h.player_id)];
 const profiles=await byIds(db,'profiles','id',names,'id,display_name',['id']);
 return {event,store:stores[0]||null,matches,entries,event_teams,heats,heat_entries,profiles,draw,calls};
}
