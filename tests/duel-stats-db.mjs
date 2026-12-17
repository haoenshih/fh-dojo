import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';import {emptySkill} from '../lib/duel-catalog.mjs';
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;grant insert,select on storage.objects to authenticated,anon;`);
for(const f of ['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql'])await db.exec(fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8'));
const [o,a,b,c]=Array.from({length:4},(_,i)=>'00000000-0000-0000-0000-0000000000'+String(i+1).padStart(2,'0'));
await db.exec(`insert into auth.users values ('${o}','{}'),('${a}','{}'),('${b}','{}'),('${c}','{}');insert into public.staff(user_id,role,store_id) values('${o}','owner',null);`);
const as=async id=>db.exec(`reset role;select set_config('request.jwt.claim.sub','${id||''}',false);set role ${id?'authenticated':'anon'};`);
const run=(sql,p=[])=>db.query(sql,p);
const rpc=async(n,p=[])=>{const r=await run('select public.'+n+'('+p.map((_,i)=>'$'+(i+1)).join(',')+') as val',p);return r.rows[0].val};
await as(o);const chars=[];
for(const code of ['A','B','C']){const skills=Array.from({length:7},(_,i)=>({...emptySkill(),name:'技能'+i,damage:[20,10,150,0][i%4]})); 
const fx=(type,target,amount,duration=0,condition='')=>({type,target,amount,duration,condition});
skills[0].base_effects=[fx('shield','self',10,1),fx('heal','self',7,0,'確認')];skills[0].extra_effects=[fx('damage','opponent',15)];skills[0].dice_condition='實體骰子成功';
skills[1].base_effects=[fx('ongoing_damage','opponent',5,2),fx('lock_swap','opponent',0,1)];
skills[3].base_effects=[fx('custom','self',0)];chars.push((await run("insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,100,'active',$3::jsonb) returning *",[code,'角色 '+code,JSON.stringify(skills)])).rows[0])}
const slots=chars.map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
const lineup=async name=>(await run('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',[name,JSON.stringify(slots)])).rows[0];
await as(a);const la=await lineup('A');await as(b);const lb=await lineup('B');
async function room(){await as(a);const id=await rpc('duel_create_room'),code=(await rpc('duel_room_state',[id])).code;await as(b);await rpc('duel_join_room',[code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);return id}
const previous=await room();await rpc('duel_claim_first',[previous]);await db.exec('reset role');const migration=fs.readFileSync(new URL('../supabase/upgrade-v29.sql',import.meta.url),'utf8');await db.exec(migration);await db.exec(migration);
await as(a);let old=(await rpc('duel_room_state',[previous])).battle;assert.equal(old.current_player,a);assert.deepEqual(old.state_a.hp,[100,100,100]);

await db.exec('reset role');const effectMigration=fs.readFileSync(new URL('../supabase/upgrade-v210.sql',import.meta.url),'utf8');await db.exec(effectMigration);await db.exec(effectMigration);
await as(a);assert.equal((await rpc('duel_room_state',[previous])).battle.engine_version,1);const sk=(char,i)=>chars[char].skills[i].id;
await rpc('duel_battle_act',[previous,1,'attack',sk(0,0),true,null]);assert.equal((await rpc('duel_room_state',[previous])).battle.state_b.hp[0],80);

await db.exec('reset role');
const d='00000000-0000-0000-0000-000000000005',s1='10000000-0000-0000-0000-000000000001',s2='10000000-0000-0000-0000-000000000002';
await db.exec(`insert into auth.users values ('${d}','{}');insert into public.stores(id,name,region) values ('${s1}','店一','台北'),('${s2}','店二','台北');insert into public.staff(user_id,store_id,role) values ('${c}','${s1}','referee'),('${d}','${s2}','referee'),('${a}','${s1}','referee');`);
const m=fs.readFileSync(new URL('../supabase/upgrade-v211.sql',import.meta.url),'utf8');await db.exec(m);await db.exec(m);

const upgrade=fs.readFileSync(new URL('../supabase/upgrade-v213.sql',import.meta.url),'utf8');await db.exec(upgrade);await db.exec(upgrade);
await as(a);let state=await rpc('duel_room_state',[previous]);assert.equal(state.ban_enabled,false);assert.equal(state.battle.state_b.hp[0],80);assert.deepEqual(state.ban_choices,[]);
await assert.rejects(rpc('duel_create_room_mode',[true]),/至少五/);
const normal=await rpc('duel_create_room_mode',[false]);assert.equal((await rpc('duel_room_state',[normal])).ban_enabled,false);
await as(a);let normalCode=(await rpc('duel_room_state',[normal])).code;await as(b);await rpc('duel_join_room',[normalCode]);await rpc('duel_lock_roster',[normal,lb.id,lb.revision]);await as(a);await rpc('duel_lock_roster',[normal,la.id,la.revision]);await rpc('duel_claim_first',[normal]);
await as(o);
for(const [code,name,status] of [['D','角色 D','active'],['E','角色 E','active'],['A2','角 色 Ａ','active'],['Z','角色 Z','disabled']]){
 const skills=Array.from({length:7},(_,i)=>({...emptySkill(),name:'新招式'+i,damage:20}));
 chars.push((await run('insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,100,$3,$4::jsonb) returning *',[code,name,status,JSON.stringify(skills)])).rows[0]);
}
const makeSlots=ids=>ids.map(i=>({character_id:chars[i].id,character_revision:chars[i].revision,skill_ids:chars[i].skills.slice(0,4).map(s=>s.id)}));
const create=async()=>{await as(a);const id=await rpc('duel_create_room_mode',[true]);return {id,code:(await rpc('duel_room_state',[id])).code}};

await db.exec('reset role');const statsMigration=fs.readFileSync(new URL('../supabase/upgrade-v214.sql',import.meta.url),'utf8');await db.exec(statsMigration);await db.exec(statsMigration);
const stats=(days=0,personal=false)=>rpc('duel_stats',[days,personal]);
await as(null);let z=await stats();assert.equal(z.summary.rooms,0);assert.deepEqual(z.characters,[]);await assert.rejects(stats(0,true));await assert.rejects(stats(15));await assert.rejects(run('select * from public.duel_battle_actions'));
const act=(id,rev,action,skill=null,ok=null,slot=null,dice=null,choices={})=>rpc('duel_battle_effect_act',[id,rev,action,skill,ok,slot,dice,JSON.stringify(choices)]);
await as(a);await act(normal,1,'attack',sk(0,0),true,null,true,{'base_effects:1':{apply:false}});await as(b);await act(normal,2,'attack',sk(0,0),false);await as(a);await act(normal,3,'swap',null,null,1);await as(b);await act(normal,4,'attack',sk(0,1),false);
await as(a);await rpc('duel_review_consent',[normal,s1,'request']);await as(b);await rpc('duel_review_consent',[normal,s1,'accept']);
await db.exec('reset role');await run("update public.duel_battles set state_b=jsonb_set(state_b,'{hp}','[5,0,0]') where room_id=$1",[normal]);
await as(a);await act(normal,5,'attack',sk(1,2),true);
let r=await stats(),p=await stats(0,true);assert.equal(r.summary.rooms,1);assert.equal(r.summary.player_matches,2);assert.equal(r.summary.attacks,4);assert.equal(r.summary.successes,2);assert.equal(r.summary.dice_attempts,1);assert.equal(r.summary.dice_successes,1);
const char=(r,n)=>r.characters.find(x=>x.name===n);
assert.equal(char(r,'角色 A').selected,2);assert.equal(char(r,'角色 A').appeared,2);assert.equal(char(r,'角色 A').wins,1);assert.equal(char(r,'角色 A').losses,1);
assert.equal(char(r,'角色 B').selected,2);assert.equal(char(r,'角色 B').appeared,1);assert.equal(char(r,'角色 B').wins,1);assert.equal(char(r,'角色 C').appeared,0);
assert.equal(r.combos.length,1);assert.equal(r.combos[0].selections,2);assert.equal(r.combos[0].wins,1);
const sa=r.skills.find(x=>x.skill_id===sk(0,0));assert.equal(sa.attempts,2);assert.equal(sa.successes,1);assert.equal(sa.dice_attempts,1);assert.equal(sa.dice_successes,1);
assert.equal(p.summary.wins,1);assert.equal(p.summary.player_matches,1);assert.equal(p.summary.attacks,2);
await as(b);p=await stats(0,true);assert.equal(p.summary.losses,1);assert.equal(p.summary.attacks,2);assert.equal(p.summary.successes,0);
await as(c);assert.equal((await stats(0,true)).summary.rooms,0);
await rpc('duel_review_act',[normal,6,'pause','檢查']);assert.equal((await stats()).summary.rooms,0);
await rpc('duel_review_act',[normal,7,'undo','誤判']);await rpc('duel_review_act',[normal,8,'resume','重判']);assert.equal((await stats()).summary.rooms,0);
await as(a);await act(normal,9,'attack',sk(1,2),true);r=await stats();assert.equal(r.summary.attacks,4);assert.equal(r.skills.find(x=>x.skill_id===sk(1,2)).attempts,1);
await rpc('duel_close_room',[normal]);assert.equal((await stats()).summary.rooms,1);
// BAN room with duplicate normalized names and a real simultaneous elimination.
const banRoom=await create(),id=banRoom.id;await as(b);await rpc('duel_join_room',[banRoom.code]);await rpc('duel_submit_ban',[id,chars[5].id,chars[5].revision]);await as(a);await rpc('duel_submit_ban',[id,chars[0].id,chars[0].revision]);await rpc('duel_lock_draft',[id,JSON.stringify(makeSlots([1,2,3])),0]);await as(b);await rpc('duel_lock_draft',[id,JSON.stringify(makeSlots([3,2,1])),2]);await as(a);await rpc('duel_claim_first',[id]);
await db.exec('reset role');await run(`update public.duel_battles set state_a=jsonb_set(jsonb_set(state_a,'{hp}','[5,0,0]'),'{effects}',$2::jsonb,true),state_b=jsonb_set(state_b,'{hp}','[0,0,5]') where room_id=$1`,[id,JSON.stringify([{id:'test-status',type:'ongoing_damage',slot:0,amount:10,remaining:1}])]);
await as(a);await act(id,1,'attack',sk(1,2),true);assert.equal((await rpc('duel_room_state',[id])).battle.phase,'draw');
r=await stats();assert.equal(r.summary.rooms,2);assert.equal(r.summary.ban_rooms,1);assert.equal(r.summary.draws,2);assert.equal(r.summary.attacks,5);assert.equal(char(r,'角色 A').bans,1);
const combo=r.combos.find(x=>x.names.includes('角色 D'));assert.equal(combo.selections,2);assert.equal(combo.draws,2);assert.equal(combo.wins,0);assert.equal(combo.losses,0);
p=await stats(0,true);assert.equal(p.summary.draws,1);assert.equal(char(p,'角色 A').bans,1);
await as(b);p=await stats(0,true);assert.equal(p.characters.find(x=>x.name_key===char(r,'角色 A').name_key).bans,1);
await as(null);r=await stats();assert.equal(r.summary.rooms,2);assert.ok(!JSON.stringify(r).includes(normal));assert.ok(!JSON.stringify(r).includes(a));assert.ok(!JSON.stringify(r).includes(b));
await db.exec('reset role');await run("update public.duel_rooms set started_at=now()-interval '60 days' where id=$1",[normal]);await as(null);assert.equal((await stats(30)).summary.rooms,1);assert.equal((await stats(90)).summary.rooms,2);
await as(o);await run("update public.duel_characters set name='更新後名稱' where id=$1",[chars[0].id]);r=await stats();assert.ok(char(r,'角色 A'));assert.ok(!char(r,'更新後名稱'));
await db.exec('reset role');await db.exec(statsMigration);await as(null);assert.equal((await stats()).summary.rooms,2);
console.log('V2.14：舊房間排除、完賽/平局、實際登場、攻擊與骰子、BAN 同名去重、無序組合、暫停/撤銷/重新完賽、歷史快照、期間及個人隔離測試通過');await db.close();
