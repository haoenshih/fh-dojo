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

const m216=fs.readFileSync(new URL('../supabase/upgrade-v216.sql',import.meta.url),'utf8');await db.exec(m216);
const ratings=(offset=0)=>rpc('duel_ratings',[offset]),act=(id,rev,action,skill=null,ok=null,slot=null,dice=null,choices={})=>rpc('duel_battle_effect_act',[id,rev,action,skill,ok,slot,dice,JSON.stringify(choices)]);
await as(null);let result=await ratings();const starts=result.starts_at;assert.equal(result.total,0);assert.equal(result.mine,null);assert.deepEqual(result.history,[]);await assert.rejects(ratings(-1));await assert.rejects(ratings(1));
for(const table of ['duel_rating_config','duel_rating_matches','duel_rating_ledger','duel_rating_board'])await assert.rejects(run('select * from public.'+table));
await as(a);assert.equal((await ratings()).mine.points,1000);assert.equal((await ratings()).mine.rank,null);await assert.rejects(run('update public.duel_rating_config set starts_at=now()'));
async function start(reverse=false){
 const first=reverse?b:a,second=reverse?a:b;await as(first);const id=await rpc('duel_create_room_mode',[false]),code=(await rpc('duel_room_state',[id])).code;
 await as(second);await rpc('duel_join_room',[code]);const secondL=reverse?la:lb;await rpc('duel_lock_roster',[id,secondL.id,secondL.revision]);
 await as(first);const firstL=reverse?lb:la;await rpc('duel_lock_roster',[id,firstL.id,firstL.revision]);await rpc('duel_claim_first',[id]);return id;
}
async function finish(id,reverse=false,draw=false){
 const first=reverse?b:a,second=reverse?a:b;await as(first);await act(id,1,'attack',sk(0,1),false);await as(second);await act(id,2,'attack',sk(0,1),false);
 await db.exec('reset role');
 if(draw)await run("update public.duel_battles set state_a=jsonb_set(jsonb_set(state_a,'{hp}','[5,0,0]'),'{effects}',$2::jsonb,true),state_b=jsonb_set(state_b,'{hp}','[5,0,0]') where room_id=$1",[id,JSON.stringify([{id:'fixture',type:'ongoing_damage',slot:0,amount:10,remaining:1}])]);
 else await run("update public.duel_battles set state_b=jsonb_set(state_b,'{hp}','[5,0,0]') where room_id=$1",[id]);
 await as(first);await act(id,3,'attack',sk(0,2),true);assert.equal((await rpc('duel_room_state',[id])).battle.phase,draw?'draw':'finished');
}
await finish(normal);await as(a);assert.equal((await ratings()).mine.games,0); // old duel ignored
const one=await start();await finish(one);result=await ratings();assert.equal(result.mine.points,1020);assert.equal(result.mine.wins,1);assert.equal(result.mine.current_streak,1);assert.equal(result.mine.best_streak,1);assert.equal(result.history[0].delta,20);
await as(b);assert.equal((await ratings()).mine.points,980);assert.equal((await ratings()).history[0].delta,-20);
const two=await start();await finish(two);await as(a);assert.equal((await ratings()).mine.current_streak,2);
const three=await start(false);await finish(three,false,true);await as(a);result=await ratings();assert.equal(result.mine.points,1040);assert.equal(result.mine.draws,1);assert.equal(result.mine.current_streak,0);assert.equal(result.mine.best_streak,2);
const four=await start(true);await finish(four,true);await as(a);assert.equal((await ratings()).mine.games,3);assert.equal((await ratings()).mine.points,1040);
await rpc('duel_review_consent',[one,s1,'request']);await as(b);await rpc('duel_review_consent',[one,s1,'accept']);await as(c);await rpc('duel_review_act',[one,4,'pause','檢查']);
await as(a);result=await ratings();assert.equal(result.mine.games,3);assert.equal(result.mine.points,1000);assert.equal(result.mine.losses,1); // fourth promoted
await as(c);await rpc('duel_review_act',[one,5,'undo','撤銷']);await rpc('duel_review_act',[one,6,'resume','重判']);
await as(a);assert.equal((await ratings()).mine.points,1000);await act(one,7,'attack',sk(0,2),true);result=await ratings();assert.equal(result.mine.points,1040);assert.equal(result.mine.games,3);assert.equal(result.history.filter(x=>x.result==='win').length,2);
const ignored=await start();await as(a);await rpc('duel_close_room',[ignored]);assert.equal((await ratings()).mine.games,3);
await as(null);result=await ratings();assert.equal(result.total,2);assert.equal(result.mine,null);assert.deepEqual(result.history,[]);assert.ok(!JSON.stringify(result).includes(a));assert.ok(!JSON.stringify(result).includes(one));assert.equal(result.leaderboard[0].points,1040);assert.equal(result.leaderboard[0].rank,1);
await db.exec('reset role');await db.exec(m216);await as(a);assert.equal((await ratings()).starts_at,starts);assert.equal((await ratings()).mine.points,1040);
await db.exec('reset role');assert.equal((await rpc('duel_rating_tier',[1099])),'bronze');assert.equal((await rpc('duel_rating_tier',[1100])),'silver');assert.equal((await rpc('duel_rating_tier',[2000])),'legend');
// Synthetic historical fixtures exercise floor and daily boundaries without 60 real matches.
await run("update public.duel_rating_config set starts_at='2020-01-01'"); // test database ONLY
for(let i=0;i<55;i++){
 const rid=(await run("insert into public.duel_rooms(code,player_a,player_b,ready_a,ready_b,status,first_player,started_at) values(upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),$1,$2,true,true,'started',$1,'2021-01-01'::timestamptz+$3::int*interval '1 day') returning id",[a,b,i])).rows[0].id;
 await run("insert into public.duel_battles(room_id,phase,winner,state_a,state_b) values($1,'finished',$2,'{}','{}')",[rid,b]);
 await run("insert into public.duel_battle_actions(room_id,revision,player_id,turn_number,action,detail) values($1,2,$2,1,'attack','{}'),($1,3,$3,2,'attack','{}')",[rid,a,b]);
}
const rows=(await run("select points,delta from public.duel_rating_ledger where player_id=$1 order by game_no limit 55",[a])).rows;
assert.equal(Number(rows[49].points),0);assert.equal(Number(rows[50].delta),0);assert.equal(Number(rows[54].points),0);

const v219=fs.readFileSync(new URL('../supabase/upgrade-v219.sql',import.meta.url),'utf8');
await db.exec(v219);await db.exec(v219);
await as(null);await assert.rejects(rpc('fh_player_card',[a,0]),/permission denied/);const board=await rpc('fh_duel_rank_movement',[10]);assert.equal(board.length,2);assert.ok(!JSON.stringify(board).includes(a));
await as(a);let card=await rpc('fh_player_card',[a,0]);assert.ok(card.history.length);assert.ok(card.history.every(h=>h.room_id));let friend=await rpc('fh_player_card',[b,0]);assert.ok(friend.history.every(h=>h.room_id===null));assert.ok((await rpc('fh_duel_room_results')).some(h=>h.room_id===one));
const blade=await rpc('fh_blade_create',['測試盃',5,4]);const code=(await rpc('fh_blade_state',[blade])).code;await as(b);await assert.rejects(rpc('fh_blade_state',[blade]),/權限/);await rpc('fh_blade_join',[code]);await as(c);await rpc('fh_blade_join',[code]);await as(d);await rpc('fh_blade_join',[code]);await as(o);await rpc('fh_blade_join',[code]);await assert.rejects(rpc('fh_blade_start',[blade]),/房主/);await as(a);await rpc('fh_blade_start',[blade]);
let played=0;for(let i=0;i<6;i++){const st=await rpc('fh_blade_state',[blade]);if(st.status==='finished')break;const m=st.matches.find(m=>!m.winner);assert.ok(m);await assert.rejects(rpc('fh_blade_score',[blade,m.id,2,1]),/比分/);await as(b);await assert.rejects(rpc('fh_blade_score',[blade,m.id,4,1]),/房主/);await as(a);await rpc('fh_blade_score',[blade,m.id,4,1]);played++}
assert.equal(played,4);const final=await rpc('fh_blade_state',[blade]);assert.equal(final.status,'finished');assert.ok(final.champion);assert.equal((await rpc('fh_blade_list'))[0].status,'finished');assert.equal((await rpc('fh_player_card',[a,0])).rating.points,card.rating.points);
console.log('V2.19：公開檔案隱私、排行榜、最近房間、5 人單淘汰輪空、比分、房主權限、既有積分保留通過');

await db.exec('reset role');const v221=fs.readFileSync(new URL('../supabase/upgrade-v221.sql',import.meta.url),'utf8');await db.exec(v221);await db.exec(v221);
await as(a);let settledRoom=await rpc('duel_room_state',[one]);let settlement=await rpc('fh_duel_settlement',[one,settledRoom.battle.revision]);assert.equal(settlement.rated,true);assert.equal(settlement.result,'win');assert.equal(settlement.points-settlement.before_points,settlement.delta);
assert.equal(await rpc('fh_duel_settlement',[one,settledRoom.battle.revision-1]),null);
await as(b);const theirSettlement=await rpc('fh_duel_settlement',[one,settledRoom.battle.revision]);assert.equal(theirSettlement.result,'loss');assert.equal(theirSettlement.delta,-20);
await as(d);assert.equal(await rpc('fh_duel_settlement',[one,settledRoom.battle.revision]),null);await as(null);await assert.rejects(rpc('fh_duel_settlement',[one,settledRoom.battle.revision]),/permission denied/);
await as(a);const closedRoom=await rpc('duel_room_state',[ignored]);assert.equal(await rpc('fh_duel_settlement',[ignored,closedRoom.battle.revision]),null);
assert.equal((await rpc('fh_player_card',[a,0])).rating.points,card.rating.points);
console.log('V2.21：真實本場帳本結算、版號防過期、雙方各自積分、非參賽者隔離、匿名拒絕與無資料變更通過');
await db.close();console.log('V2.16：舊戰績保留、雙方有效攻擊、勝負平局、連勝、同對手每日上限、反向房主、裁判撤銷遞補及重判、匿名隔離、重複升級、段位與零分下限測試通過');
