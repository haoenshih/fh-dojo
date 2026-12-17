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
const newRoom=await create(),id=newRoom.id;
const view=()=>rpc('duel_room_state',[id]),ban=(idx,rev=chars[idx].revision)=>rpc('duel_submit_ban',[id,chars[idx].id,rev]);
const draft=(list,starter=0)=>rpc('duel_lock_draft',[id,JSON.stringify(list),starter]);
await assert.rejects(ban(0));await as(b);await rpc('duel_join_room',[newRoom.code]);await assert.rejects(rpc('duel_lock_roster',[id,lb.id,lb.revision]),/尚未完成/);await assert.rejects(draft(makeSlots([2,3,4])),/尚未完成/);await assert.rejects(rpc('duel_claim_first',[id]));
await as(c);await assert.rejects(view());await assert.rejects(ban(0));await assert.rejects(run('select * from public.duel_room_bans'));await assert.rejects(rpc('duel_lock_roster_v212',[id,la.id,la.revision]));
await as(a);await assert.rejects(ban(6));await assert.rejects(ban(0,999));await ban(0);state=await view();assert.equal(state.ban_ready_a,true);assert.equal(state.ban_ready_b,false);assert.equal(state.ban_choices[0].character_name,'角色 A');await assert.rejects(ban(1),/已鎖定/);
await as(b);state=await view();assert.deepEqual(state.ban_choices,[]);const raw=(await run('select * from public.duel_rooms where id=$1',[id])).rows[0];assert.equal(raw.ban_ready_a,true);assert.ok(!Object.keys(raw).some(k=>k.includes('character')));await assert.rejects(run('select * from public.duel_room_bans'));
await ban(1);state=await view();assert.equal(state.ban_choices.length,2);assert.equal(state.ban_ready_b,true);
await assert.rejects(rpc('duel_lock_roster',[id,lb.id,lb.revision]),/禁用/);
assert.equal((await view()).ready_b,false);
await assert.rejects(draft(makeSlots([5,3,4])),/禁用/);await assert.rejects(draft(makeSlots([0,3,4])),/禁用/);
await assert.rejects(draft(makeSlots([2,2,4])));const bad=makeSlots([2,3,4]);bad[1].skill_ids=bad[0].skill_ids;await assert.rejects(draft(bad),/不屬於/);
const beforeB=(await run('select count(*)::int n from public.duel_lineups')).rows[0].n;
await draft(makeSlots([2,3,4]),1);state=await view();assert.equal(state.ready_b,true);assert.equal(state.rosters.length,1);assert.equal(state.rosters[0].starter,1);assert.equal(state.rosters[0].lineup_name,'本場編隊');assert.equal((await run('select count(*)::int n from public.duel_lineups')).rows[0].n,beforeB);await assert.rejects(draft(makeSlots([2,3,4])));
await as(a);state=await view();assert.equal(state.rosters.length,0);assert.equal(state.ban_choices.length,2);await assert.rejects(rpc('duel_lock_roster',[id,la.id,la.revision]),/禁用/);
const saved=(await run('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,2) returning *',['可用編隊',JSON.stringify(makeSlots([2,3,4]))])).rows[0];
await rpc('duel_lock_roster',[id,saved.id,saved.revision]);state=await view();assert.equal(state.status,'ready');assert.equal(state.rosters.length,2);assert.equal(state.rosters.find(r=>r.player_id===a).starter,2);
await rpc('duel_claim_first',[id]);state=await view();assert.equal(state.battle.state_a.active,2);assert.equal(state.battle.state_b.active,1);assert.equal(state.battle.engine_version,2);
await rpc('duel_battle_effect_act',[id,1,'attack',chars[4].skills[0].id,false,null,null,'{}']);assert.equal((await view()).battle.current_player,b);
await assert.rejects(ban(2));
await rpc('duel_review_consent',[id,s1,'request']);await as(b);await rpc('duel_review_consent',[id,s1,'accept']);await as(c);state=await view();assert.equal(state.ban_choices.length,2);await rpc('duel_review_act',[id,2,'pause','核對']);await rpc('duel_review_act',[id,3,'undo','重判']); // corrected below

// Both players may choose the same name; one effective BAN, including all editions.
const same=await create();await as(b);await rpc('duel_join_room',[same.code]);await rpc('duel_submit_ban',[same.id,chars[5].id,chars[5].revision]);await as(a);assert.deepEqual((await rpc('duel_room_state',[same.id])).ban_choices,[]);
await rpc('duel_submit_ban',[same.id,chars[0].id,chars[0].revision]);assert.equal((await rpc('duel_room_state',[same.id])).ban_choices.length,2);
await rpc('duel_lock_draft',[same.id,JSON.stringify(makeSlots([1,2,4])),0]);
await db.exec('reset role');await db.exec(upgrade);await as(a);assert.equal((await rpc('duel_room_state',[same.id])).ready_a,true);
await as(null);await assert.rejects(rpc('duel_create_room_mode',[true]));await assert.rejects(rpc('duel_room_state',[id]));
console.log('V2.13：舊房間、五個名稱門檻、秘密 BAN、雙方鎖定、同名版本封鎖、禁止越權、暫存編隊不留資料、一般決鬥、猜拳戰鬥及裁判相容測試通過');await db.close();
