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

const m215=fs.readFileSync(new URL('../supabase/upgrade-v215.sql',import.meta.url),'utf8');await db.exec(m215);await db.exec(m215);
const status=id=>rpc('duel_spectator_status',[id]),allow=(id,yes)=>rpc('duel_spectator_consent',[id,yes]),view=token=>rpc('duel_spectator_view',[token]);
await as(null);assert.equal(await view(normal),null);await assert.rejects(status(normal));await assert.rejects(allow(normal,true));await assert.rejects(run('select * from public.duel_spectator_shares'));await assert.rejects(run('select * from public.duel_battles'));await assert.rejects(run('select * from public.duel_room_rosters'));
await as(c);await assert.rejects(allow(normal,true));await assert.rejects(status(normal));await as(a);
const unstarted=await rpc('duel_create_room_mode',[false]);await assert.rejects(allow(unstarted,true));
assert.equal((await status(normal)).token,null);let st=await allow(normal,true);assert.equal(st.consent_a,true);assert.equal(st.consent_b,false);assert.equal(st.token,null);
await as(b);st=await allow(normal,true);const t=st.token;assert.match(t,/^[a-f0-9-]{36}$/);assert.equal((await allow(normal,true)).token,t);
await as(null);let v=await view(t);assert.equal(v.phase,'action');assert.equal(v.turn,1);assert.equal(v.current,'a');assert.equal(v.a.roster.length,3);assert.equal(v.a.roster[0].hp,100);assert.equal(v.a.roster[0].active,true);assert.equal(v.b.roster[0].hp,100);assert.deepEqual(v.actions,[]);
assert.deepEqual(Object.keys(v.a.roster[0]).sort(),['active','hp','image_path','max_hp','name']);assert.ok(!JSON.stringify(v).includes(normalCode));assert.ok(!JSON.stringify(v).includes(a));assert.ok(!JSON.stringify(v).includes(sk(0,0)));
await as(a);await rpc('duel_battle_effect_act',[normal,1,'attack',sk(0,0),true,null,true,JSON.stringify({'base_effects:1':{apply:false}})]);
await as(null);v=await view(t);assert.equal(v.revision,2);assert.equal(v.current,'b');assert.equal(v.b.roster[0].hp,65);assert.equal(v.actions[0].skill,'技能0');assert.equal(v.actions[0].dice,true);
await as(a);await rpc('duel_review_consent',[normal,s1,'request']);await as(b);await rpc('duel_review_consent',[normal,s1,'accept']);
await as(c);await rpc('duel_review_act',[normal,2,'pause','私人裁判理由']);await as(null);v=await view(t);assert.equal(v.paused,true);assert.ok(!JSON.stringify(v).includes('私人裁判理由'));
await as(c);await rpc('duel_review_act',[normal,3,'undo','撤銷']);await as(null);v=await view(t);assert.equal(v.b.roster[0].hp,100);assert.deepEqual(v.actions,[]);await as(c);await rpc('duel_review_act',[normal,4,'resume','重啟']);
await as(a);assert.equal((await allow(normal,false)).token,null);await as(null);assert.equal(await view(t),null);await as(a);const t2=(await allow(normal,true)).token;assert.notEqual(t,t2);await as(null);assert.equal(await view(t),null);assert.equal((await view(t2)).paused,false);
await db.exec('reset role');await run("update public.duel_battles set state_b=jsonb_set(state_b,'{hp}','[5,0,0]') where room_id=$1",[normal]);await as(a);await rpc('duel_battle_effect_act',[normal,5,'attack',sk(0,2),true,null,null,'{}']);await as(null);v=await view(t2);assert.equal(v.phase,'finished');assert.equal(v.winner,'a');assert.equal(v.b.roster[0].hp,0);
await as(b);await allow(normal,false);await as(null);assert.equal(await view(t2),null);
await as(a);const tt=(await allow(normal,true)).token;await as(b);const t3=(await allow(normal,true)).token;assert.ok(t3);await db.exec('reset role');await db.exec(m215);await as(null);assert.equal((await view(t3)).winner,'a');
await as(a);await rpc('duel_close_room',[normal]);await as(null);assert.equal(await view(t3),null);
console.log('V2.15：雙方同意、匿名唯讀、私密欄位隔離、比分更新、暫停與撤銷、勝負、撤銷連結與重新產生、重複升級、關閉房間測試通過');await db.close();
