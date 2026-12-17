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

await db.exec('reset role');
for(const f of ['upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v223.sql'])await db.exec(fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8'));
const event='20000000-0000-0000-0000-000000000001',match='30000000-0000-0000-0000-000000000001',later='30000000-0000-0000-0000-000000000002';
await db.exec(`insert into public.events(id,store_id,name,starts_at,format,capacity,stations,sport,participant_mode,score_rule,target_score,status) values ('${event}','${s1}','寶可骰道館',now(),'single',8,1,'PLAKORO寶可骰','individual','bo1',1,'running');
insert into public.entries(event_id,player_id,checked_in,seed) values ('${event}','${a}',true,1),('${event}','${b}',true,2),('${event}','${d}',true,3),('${event}','${o}',true,4);
insert into public.matches(id,event_id,round,position,station,a,b) values ('${match}','${event}',1,1,1,'${a}','${b}'),('${later}','${event}',1,2,1,'${d}','${o}');`);
await as(null);await assert.rejects(rpc('fh_my_event_duels'));await assert.rejects(rpc('fh_event_duel_launch',[match,false]));
await as(a);await assert.rejects(rpc('fh_event_duel_launch',[match,false]));assert.deepEqual(await rpc('fh_my_event_duels'),[]);
await as(d);await assert.rejects(rpc('fh_event_duel_launch',[match,false]));await assert.rejects(rpc('fh_event_duel_status',[match]));
await as(c);await assert.rejects(rpc('fh_event_duel_launch',[later,false]),/更早/);
assert.equal(await rpc('fh_event_duel_open_stations',[event,false]),1);assert.equal(await rpc('fh_event_duel_open_stations',[event,false]),0);let id=await rpc('fh_event_duel_launch',[match,false]);assert.equal(await rpc('fh_event_duel_launch',[match,true]),id);
await assert.rejects(rpc('fh_event_duel_confirm',[match,1]));await assert.rejects(rpc('submit_score',[match,1,0]));
await as(a);let mine=await rpc('fh_my_event_duels');assert.equal(mine.length,1);assert.equal(mine[0].room_id,id);assert.equal(mine[0].station,1);
let roomState=await rpc('duel_room_state',[id]);assert.equal(roomState.player_a,a);assert.equal(roomState.player_b,b);assert.equal(roomState.review_store_id,s1);assert.equal(roomState.review_accepted,true);
await as(d);await assert.rejects(rpc('duel_join_room',[roomState.code]));await assert.rejects(rpc('duel_room_state',[id]));assert.deepEqual(await rpc('fh_my_event_duels'),[]);
await as(a);await rpc('duel_close_room',[id]);await as(c);const newId=await rpc('fh_event_duel_launch',[match,false]);assert.notEqual(newId,id);id=newId;
await as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await as(b);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await as(a);await rpc('duel_claim_first',[id]);
await db.exec('reset role');await run("update public.duel_battles set state_b=jsonb_set(state_b,'{hp}','[5,0,0]') where room_id=$1",[id]);
await as(a);await rpc('duel_battle_effect_act',[id,1,'attack',sk(0,2),true,null,null,'{}']);
assert.equal((await rpc('duel_room_state',[id])).battle.phase,'finished');
await as(c);let status=await rpc('fh_event_duel_status',[match]);assert.equal(status.winner,a);await assert.rejects(rpc('fh_event_duel_confirm',[match,status.revision-1]));
await assert.rejects(rpc('submit_score',[match,0,1]));await rpc('fh_event_duel_confirm',[match,status.revision]);
let result=(await run('select * from public.matches where id=$1',[match])).rows[0];assert.equal(result.winner,a);assert.equal(result.score_a,1);assert.equal(result.score_b,0);assert.equal(result.status,'done');
await assert.rejects(rpc('duel_review_act',[id,status.revision,'pause','test']),/不可修改/);
await assert.rejects(rpc('fh_event_duel_confirm',[match,status.revision]));assert.ok(await rpc('fh_event_duel_launch',[later,false]).catch(()=>null));
await as(a);assert.deepEqual(await rpc('fh_my_event_duels'),[]);
await as(o);assert.equal((await run('select count(*)::int n from public.score_audit where match_id=$1',[match])).rows[0].n,1);
console.log('V2.23：舊資料、非參賽裁判、跨店拒絕、場地順序、固定選手、重試冪等、重賽、真實引擎、錯誤比分拒絕、版本鎖、正式確認與結果鎖定通過');

await db.exec('reset role');const migration24=fs.readFileSync(new URL('../supabase/upgrade-v224.sql',import.meta.url),'utf8');await db.exec(migration24);await db.exec(migration24);
await as(o);const rewards=(await run('select * from public.fh_rewards')).rows;assert.equal(rewards.length,11);
const settings={name:'S1',sport:'PLAKORO寶可骰',starts_at:new Date(Date.now()-86400000).toISOString(),ends_at:new Date(Date.now()+86400000).toISOString(),initial_points:1000,win_points:30,loss_points:10,carry_percent:50,scope:'both'};
const sid=await rpc('fh_season_save',[null,JSON.stringify(settings)]);await rpc('fh_season_transition',[sid,'activate']);
await assert.rejects(rpc('fh_season_save',[sid,JSON.stringify(settings)]));await assert.rejects(rpc('fh_season_transition',[sid,'close']));
await as(a);assert.equal((await rpc('fh_season_board',[sid])).mine.points,1030);assert.equal((await rpc('fh_season_board',[sid])).mine.peak_points,1030);await assert.rejects(rpc('fh_season_save',[null,JSON.stringify(settings)]));
assert.equal((await run('select * from public.fh_rewards')).rows.length,0);
assert.ok(await rpc('fh_refresh_achievements')>=1);assert.equal(await rpc('fh_refresh_achievements'),0);
let collection=await rpc('fh_collection');const badge=collection.rewards.find(r=>r.kind==='badge');assert.ok(badge);
await assert.rejects(rpc('fh_equip_reward',['avatar',badge.id]));await rpc('fh_equip_reward',['badge',badge.id]);assert.equal((await rpc('fh_public_equipment',[a])).badge.id,badge.id);
await as(b);assert.equal((await rpc('fh_public_equipment',[a])).badge.id,badge.id);await assert.rejects(rpc('fh_award_manage',['24100000-0000-4000-8000-000000000001',b,'grant','test']));
await as(o);await rpc('fh_award_manage',['24100000-0000-4000-8000-000000000001',a,'revoke','測試撤銷']);assert.deepEqual(await rpc('fh_public_equipment',[a]),{});
await as(a);await rpc('fh_refresh_achievements');assert.ok(!(await rpc('fh_collection')).rewards.some(r=>r.id===badge.id));
await db.exec('reset role');await run("update public.fh_seasons set ends_at=now()-interval '1 second' where id=$1",[sid]);
await run("update public.matches set finished_at=now()-interval '2 seconds' where id=$1",[match]);
await as(o);await rpc('fh_season_transition',[sid,'close']);assert.equal((await rpc('fh_season_board',[sid])).rows[0].points,1030);

// Owner-only definitions, hidden manual rewards, upload policy, and next-season carry.
const hidden='24100000-0000-4000-8000-000000000099',rid='24000000-0000-4000-8000-000000000011';
await as(o);await run("insert into public.fh_achievements(id,name,metric,target,hidden,reward_ids) values($1,'隱藏測試','manual',1,true,array[$2::uuid])",[hidden,rid]);
await run("insert into storage.objects(bucket_id,name) values('fh-reward-art','00000000-0000-4000-8000-000000000010.png')");
await as(b);assert.ok(!(await rpc('fh_collection')).achievements.some(a=>a.id===hidden));
await assert.rejects(run("insert into storage.objects(bucket_id,name) values('fh-reward-art','00000000-0000-4000-8000-000000000011.png')"));
await assert.rejects(run("insert into public.fh_rewards(name,kind) values('偽造','badge')"));
await as(o);await rpc('fh_award_manage',[hidden,b,'grant','測試隱藏成就']);
await as(b);assert.ok((await rpc('fh_collection')).achievements.find(a=>a.id===hidden).earned);await rpc('fh_equip_reward',['title',rid]);
await as(o);await rpc('fh_award_manage',[hidden,b,'revoke','測試撤銷頭銜']);assert.deepEqual(await rpc('fh_public_equipment',[b]),{});
const next={...settings,name:'S2',starts_at:new Date(Date.now()-500).toISOString(),ends_at:new Date(Date.now()+86400000).toISOString()};
const sid2=await rpc('fh_season_save',[null,JSON.stringify(next)]);await rpc('fh_season_transition',[sid2,'activate']);
const duplicate=await rpc('fh_season_save',[null,JSON.stringify({...next,name:'衝突賽季'})]);await assert.rejects(rpc('fh_season_transition',[duplicate,'activate']));
await db.exec('reset role');
await run("insert into public.matches(event_id,round,position,station,a,b,score_a,score_b,winner,status,finished_at) values($1,2,1,1,$2,$3,1,0,$2,'done',now())",[event,a,b]);
await as(a);assert.equal((await rpc('fh_season_board',[sid2])).mine.points,1045);assert.equal((await rpc('fh_season_board',[sid])).mine.points,1030);
console.log('V2.24：賽季獨立排行、正式房間去重、權限、賽季快照、徽章冪等解鎖、跨玩家裝備隔離、撤銷及重複 SQL 通過');

await db.exec('reset role');
const sql25=fs.readFileSync(new URL('../supabase/upgrade-v225.sql',import.meta.url),'utf8');await db.exec(sql25);await db.exec(sql25);
const bladeEvent='20000000-0000-0000-0000-000000000099';
await run("insert into public.events(id,store_id,name,starts_at,format,capacity,stations,sport,participant_mode,score_rule,target_score,status,champion) values($1,$2,'陀螺測試',now(),'single',8,1,'戰鬥陀螺','individual','points',4,'finished',$3)",[bladeEvent,s1,a]);
await run("insert into public.matches(event_id,round,position,station,a,b,score_a,score_b,winner,status,finished_at) values($1,1,1,1,$2,$3,4,0,$2,'done',now()-interval '3 seconds'),($1,2,1,1,$2,$3,0,4,$3,'done',now()-interval '2 seconds'),($1,3,1,1,$2,$3,4,0,$2,'done',now()-interval '1 second'),($1,4,1,1,$2,null,0,0,$2,'done',now())",[bladeEvent,a,b]);
await as(a);
let sports25=await rpc('fh_profile_sports',[a]);assert.equal(sports25['戰鬥陀螺'].wins,2);assert.equal(sports25['戰鬥陀螺'].losses,1);assert.equal(sports25['戰鬥陀螺'].games,3);assert.equal(sports25['戰鬥陀螺'].best_streak,1);assert.equal(sports25['戰鬥陀螺'].champions,1);assert.equal(sports25['戰鬥陀螺'].rating.points,6);assert.equal(sports25['PLAKORO寶可骰'].wins,2);assert.equal(sports25['PLAKORO寶可骰'].losses,0);assert.equal(sports25['PLAKORO寶可骰'].best_streak,2);
const queue=await rpc('fh_unseen_unlocks');assert.ok(queue.some(x=>x.id==='25100000-0000-4000-8000-000000000001'));assert.ok(!queue.some(x=>x.id==='24100000-0000-4000-8000-000000000001'));
await rpc('fh_ack_unlock',[queue[0].id]);assert.ok(!(await rpc('fh_unseen_unlocks')).some(x=>x.id===queue[0].id));
const bg='25000000-0000-4000-8000-000000000004';await rpc('fh_equip_reward',['background',bg]);assert.equal((await rpc('fh_public_equipment',[a])).background.id,bg);
const owned=(await rpc('fh_collection')).rewards.filter(x=>x.kind==='badge');await rpc('fh_set_featured',[owned.map(x=>x.id).slice(0,4)]);assert.equal((await rpc('fh_public_equipment',[a])).featured.length,Math.min(owned.length,4));
await assert.rejects(rpc('fh_set_featured',[[bg]]));await assert.rejects(rpc('fh_set_featured',[['24000000-0000-4000-8000-000000000001']]));await as(b);assert.equal((await rpc('fh_public_equipment',[a])).background.id,bg);await assert.rejects(rpc('fh_equip_reward',['frame','25000000-0000-4000-8000-000000000003']));
await assert.rejects(run("update public.fh_rewards set palette='ocean' where id=$1 returning id",[bg]).then(r=>{if(!r.rows.length)throw Error('denied')}));
await as(o);await run("update public.fh_rewards set palette='mint',effect='rainbow' where id=$1",[bg]);await run("update public.fh_seasons set show_hall=false where id=$1",[sid]);await assert.rejects(rpc('fh_hall',[sid]));await run("update public.fh_seasons set show_hall=true where id=$1",[sid]);assert.equal((await rpc('fh_hall',[sid]))[0].rank,1);await assert.rejects(run("update public.fh_seasons set win_points=999 where id=$1",[sid]));
await rpc('fh_award_manage',['25100000-0000-4000-8000-000000000001',a,'revoke','撤銷測試']);assert.ok(!(await rpc('fh_public_equipment',[a])).background);
await as(o);await rpc('fh_award_manage',['25100000-0000-4000-8000-000000000003',a,'grant','稱號測試']);
await as(a);await rpc('fh_equip_reward',['title','25000000-0000-4000-8000-000000000006']);assert.equal((await rpc('fh_public_titles',[[a,b]]))[a].name,'不敗傳說');
await as(null);assert.equal((await rpc('fh_public_titles',[[a]]))[a].name,'不敗傳說');await assert.rejects(rpc('fh_profile_sports',[a]));assert.ok((await rpc('fh_hall',[sid])).length);
console.log('V2.25：獨立項目勝敗、輪空排除、連勝、冠軍、既有正式房間去重、成就通知、裝備權限、名人堂公開控制及重複 SQL 通過');


await db.exec('reset role');const sql26=fs.readFileSync(new URL('../supabase/upgrade-v226.sql',import.meta.url),'utf8');await db.exec(sql26);await db.exec(sql26);
await as(o);
const settings26={name:'V226 陀螺',sport:'戰鬥陀螺',starts_at:new Date(Date.now()+60000).toISOString(),ends_at:new Date(Date.now()+86400000).toISOString(),initial_points:1000,win_points:20,loss_points:20,carry_percent:0,scope:'both'};
const season26=await rpc('fh_season_save',[null,JSON.stringify(settings26)]);
const {defaultRule}=await import('../lib/competition-v226.mjs');const cfg={...defaultRule(),algorithm:'elo',pair_limit:2,daily_gain_cap:20,min_account_days:0};
await assert.rejects(rpc('fh_competition_save',[season26,JSON.stringify({...cfg,tiers:cfg.tiers.map(t=>({...t,min:0}))})]));
await as(a);await assert.rejects(rpc('fh_competition_save',[season26,JSON.stringify(cfg)]));assert.equal(await rpc('fh_competition_rule',[season26]),null);
await as(o);await rpc('fh_competition_save',[season26,JSON.stringify(cfg)]);await rpc('fh_season_transition',[season26,'activate']);await assert.rejects(rpc('fh_competition_save',[season26,JSON.stringify(cfg)]));
await db.exec('reset role');await run("update public.fh_seasons set starts_at=now()-interval '1 minute' where id=$1",[season26]);
await as(o);let report26=await rpc('fh_competition_admin',[season26,0]);assert.equal(report26.games.length,3);assert.equal(report26.games.filter(x=>x.decision==='ranked').length,2);assert.equal(report26.games[0].reason,'同對手當日場次上限');
assert.equal(report26.games[2].delta_a,16);assert.equal(report26.games[1].delta_a,-17);
await as(a);let current26=await rpc('fh_current_competition',[a]);assert.equal(current26['戰鬥陀螺'].points,999);assert.equal(current26['戰鬥陀螺'].games,2);
let head26=await rpc('fh_head_to_head',[b]);assert.equal(head26['戰鬥陀螺'].wins,2);assert.equal(head26['戰鬥陀螺'].losses,1);assert.equal(head26['PLAKORO寶可骰'].wins,2);
assert.equal((await rpc('fh_dojo_honors',['戰鬥陀螺']))[0].events,1);
await assert.rejects(rpc('fh_competition_admin',[season26,0]));await assert.rejects(rpc('fh_competition_review',[season26,'formal',report26.games[2].game_id,'exclude','test']));
await as(o);await rpc('fh_competition_review',[season26,'formal',report26.games[2].game_id,'exclude','測試排除']);report26=await rpc('fh_competition_admin',[season26,0]);assert.equal(report26.games[2].decision,'excluded');assert.equal(report26.games[0].decision,'ranked');
await rpc('fh_competition_review',[season26,'formal',report26.games[2].game_id,'reset','恢復預設']);report26=await rpc('fh_competition_admin',[season26,0]);assert.equal(report26.games[0].decision,'excluded');
await db.exec('reset role');
const bladeRoom='60000000-0000-0000-0000-000000000001',bladeGame='60000000-0000-0000-0000-000000000002';
await run("insert into public.fh_blade_rooms(id,code,host,title,capacity,target,status,champion,updated_at) values($1,'123456789ABC',$2,'交流賽',4,4,'finished',$2,now()-interval '0.5 seconds')",[bladeRoom,a]);
await run("insert into public.fh_blade_matches(id,room_id,round,position,a,b,score_a,score_b,winner) values($1,$2,1,1,$3,$4,4,0,$3)",[bladeGame,bladeRoom,a,d]);
await as(o);report26=await rpc('fh_competition_admin',[season26,0]);assert.equal(report26.games.find(g=>g.game_id===bladeGame).decision,'friendly');
await rpc('fh_competition_review',[season26,'blade',bladeGame,'approve','現場核對']);report26=await rpc('fh_competition_admin',[season26,0]);let approved=report26.games.find(g=>g.game_id===bladeGame);assert.equal(approved.decision,'ranked');assert.equal(approved.delta_a,4);assert.equal(approved.reason,'每日正向加分上限適用');
await as(a);const points26=(await rpc('fh_season_board',[season26])).mine.points;assert.equal(points26,1003);assert.equal((await rpc('fh_profile_sports',[a]))['戰鬥陀螺'].wins,2);
await db.exec('reset role');await run("update public.fh_seasons set ends_at=now()-interval '0.1 seconds' where id=$1",[season26]);
await as(o);await rpc('fh_season_transition',[season26,'close']);assert.equal((await rpc('fh_competition_admin',[season26,0])).games.find(g=>g.game_id===bladeGame).delta_a,4);
await assert.rejects(rpc('fh_competition_review',[season26,'blade',bladeGame,'exclude','已結算不可變更']));await db.exec('reset role');await run("update public.fh_blade_matches set winner=$1 where id=$2",[d,bladeGame]);
await as(a);assert.equal((await rpc('fh_season_board',[season26])).mine.points,points26);await as(o);assert.equal((await rpc('fh_competition_admin',[season26,0])).games.find(g=>g.game_id===bladeGame).winner,a);
await as(null);assert.ok(await rpc('fh_competition_rule',[season26]));await assert.rejects(rpc('fh_head_to_head',[b]));
console.log('V2.26：新舊賽季隔離、Elo、同對手及每日上限、交流房審查、雙項目交手、權限、年度凍結明細及重複 SQL 通過');
await db.close();
