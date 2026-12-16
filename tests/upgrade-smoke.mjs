import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';import assert from 'node:assert/strict';
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;`);
await db.exec(fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url),'utf8'));
const a='00000000-0000-0000-0000-000000000001',b='00000000-0000-0000-0000-000000000002',c='00000000-0000-0000-0000-000000000003',s='00000000-0000-0000-0000-000000000010',e='00000000-0000-0000-0000-000000000020';
await db.exec(`insert into auth.users values ('${a}','{"name":"A"}'),('${b}','{"name":"B"}'),('${c}','{"name":"C"}');insert into staff(user_id,role) values('${a}','owner');insert into stores(id,name,region) values('${s}','測試','北部');insert into events(id,store_id,name,starts_at,format,capacity,stations,revival_enabled) values('${e}','${s}','測試',now(),'single',2,2,true);`);
async function as(id){await db.exec(`reset role;select set_config('request.jwt.claim.sub','${id}',false);set role authenticated;`)}
async function q(sql){return db.query(sql)}
await db.exec(`insert into stores(id,name,region) values('00000000-0000-0000-0000-000000000011','其他店','中部');insert into staff(user_id,role,store_id) values('${b}','manager','00000000-0000-0000-0000-000000000011');`);
await as(b);await q(`select register('${e}')`);await assert.rejects(q(`select register('${e}')`));await assert.rejects(q(`update profiles set display_name='x' where id='${a}' returning *`).then(r=>{if(!r.rows.length)throw Error('denied')}));await assert.rejects(q(`select start_event('${e}')`));
await as(c);await q(`select register('${e}')`);
await as(a);await assert.rejects(q(`select register('${e}')`));await q(`select checkin('${e}','${b}',true),checkin('${e}','${c}',true)`);await q(`select start_event('${e}')`);await q(`select add_round('${e}',1,'[{"a":"${b}","b":"${c}","group":"淘汰"}]'::jsonb)`);let m=(await q('select id from matches')).rows[0].id;
await as(b);await assert.rejects(q(`select submit_score('${m}',4,0)`));await assert.rejects(q(`select live_score('${m}',2,1)`));await as(a);await q(`select live_score('${m}',2,1)`);assert.equal((await q(`select score_a from matches where id='${m}'`)).rows[0].score_a,2);await assert.rejects(q(`select submit_score('${m}',3,3)`));await q(`select submit_score('${m}',4,2)`);await assert.rejects(q(`select submit_score('${m}',4,1)`));await q(`select finish_event('${e}','${b}')`);assert.equal((await q(`select status from events where id='${e}'`)).rows[0].status,'finished');console.log('SQL schema + 角色權限、重複報名、滿額、報到、開賽、配對、比分驗證、結束測試通過');
await db.exec("reset role"); await db.exec(fs.readFileSync(new URL("../supabase/upgrade-v2.sql",import.meta.url),"utf8")); console.log("migration applied", (await q("select sport,participant_mode,score_rule from events")).rows);


assert.equal((await q(`select winner, score_a,score_b from matches where id='${m}'`)).rows[0].winner,b);
assert.equal((await q(`select champion from events where id='${e}'`)).rows[0].champion,b);
console.log('V1 賽果保留');
const ids=Array.from({length:8},(_,i)=>'00000000-0000-0000-0000-0000000001'+String(i).padStart(2,'0'));
const [p1,p2,p3,p4]=ids;
const team1='00000000-0000-0000-0000-000000000201',team2='00000000-0000-0000-0000-000000000202';
const te='00000000-0000-0000-0000-000000000211',he='00000000-0000-0000-0000-000000000212',ce='00000000-0000-0000-0000-000000000213';
await db.exec(`reset role;insert into auth.users values ${ids.map((id,i)=>"('"+id+"','"+JSON.stringify({name:'P'+i})+"')").join(',')};
insert into teams(id,name,owner_id) values('${team1}','T1','${p1}'),('${team2}','T2','${p3}');
insert into team_requests values('${team1}','${p2}','accepted'),('${team2}','${p4}','accepted');
insert into events(id,store_id,name,starts_at,format,capacity,participant_mode,score_rule,target_score,sport) values('${te}','${s}','team',now(),'single',2,'team','bo3',2,'寶可夢卡牌');
insert into events(id,store_id,name,starts_at,format,capacity,participant_mode,score_rule,heat_size,heat_advancers,stations,sport) values('${he}','${s}','heats',now(),'heats',8,'multi','points',4,2,2,'四驅車');
insert into events(id,store_id,name,starts_at,format,capacity,participant_mode,score_rule,custom_rule,score_direction,sport) values('${ce}','${s}','custom',now(),'single',2,'individual','custom','毫秒越少越好','lower','自訂競速');`);
await as(p2);await assert.rejects(q(`select register_team('${te}','${team1}',array['${p1}','${p2}']::uuid[])`));await assert.rejects(q(`select register('${te}')`));
await as(p1);await assert.rejects(q(`select register_team('${te}','${team1}',array['${p1}','${p3}']::uuid[])`));await q(`select register_team('${te}','${team1}',array['${p1}','${p2}']::uuid[])`);
await as(p3);await q(`select register_team('${te}','${team2}',array['${p3}','${p4}']::uuid[])`);
assert.equal((await q(`select count(*)::int n from event_team_members where event_id='${te}'`)).rows[0].n,4);
await as(a);await q(`select checkin('${te}','${p1}',true),checkin('${te}','${p3}',true)`);await q(`select start_event('${te}')`);await q(`select add_round('${te}',1,'[{"a":"${p1}","b":"${p3}"}]')`);
const tm=(await q(`select id from matches where event_id='${te}'`)).rows[0].id;
await assert.rejects(q(`select submit_score('${tm}',3,1)`));await q(`select live_score('${tm}',1,1)`);await q(`select submit_score('${tm}',2,1)`);await q(`select finish_event('${te}','${p1}')`);
console.log('團體賽名單、權限及 BO3 計分通過');
for(const id of ids.slice(0,7)){await as(id);await q(`select register('${he}')`);await as(a);await q(`select checkin('${he}','${id}',true)`)}
await q(`select start_event('${he}')`);
await assert.rejects(q(`select add_round('${he}',1,'[{"a":"${p1}","b":"${p2}"}]')`));
await q(`select advance_heats('${he}',0)`);await assert.rejects(q(`select advance_heats('${he}',0)`));
let hr=1;
while((await q(`select status from events where id='${he}'`)).rows[0].status==='running'){
 const hs=(await q(`select * from heats where event_id='${he}' and round=${hr} order by position`)).rows;
 assert.ok(hs.length);
 for(const h of hs){
  let roster=(await q(`select player_id from heat_entries where heat_id='${h.id}' order by player_id`)).rows;
  const r=roster.map((x,i)=>({...x,score:100-i})),j=JSON.stringify(r);
  await as(p1);await assert.rejects(q(`select submit_heat('${h.id}','${j}',true)`));
  await as(a);await assert.rejects(q(`select submit_heat('${h.id}','${JSON.stringify(r.map(x=>({...x,score:20})))}',true)`));
  await q(`select submit_heat('${h.id}','${j}',false)`);
  await q(`select submit_heat('${h.id}','${j}',true)`);
 }
 await q(`select advance_heats('${he}',${hr})`);hr++;assert.ok(hr<10);
}
assert.ok((await q(`select champion from events where id='${he}'`)).rows[0].champion);
console.log('多人競賽 7 人分組、同分拒絕、權限、即時比分、晉級及冠軍測試通過');
await as(p1);await q(`select register('${ce}')`);await as(p2);await q(`select register('${ce}')`);await as(a);
await q(`select checkin('${ce}','${p1}',true),checkin('${ce}','${p2}',true)`);await q(`select start_event('${ce}')`);await q(`select add_round('${ce}',1,'[{"a":"${p1}","b":"${p2}"}]')`);
const cm=(await q(`select id from matches where event_id='${ce}'`)).rows[0].id;
await q(`select submit_score('${cm}',12000,13500)`);
assert.equal((await q(`select winner from matches where id='${cm}'`)).rows[0].winner,p1);
console.log('自訂低分勝測試通過');
await db.close();
