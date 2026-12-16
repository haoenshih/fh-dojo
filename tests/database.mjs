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
await db.close();
