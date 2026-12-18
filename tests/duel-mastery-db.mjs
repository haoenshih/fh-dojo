import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
import {emptySkill} from '../lib/duel-catalog.mjs';
const db=new PGlite(),lab=new TestLab(db);const sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const q=(s,p=[])=>lab.rows(s,p);const rpc=(n,p=[])=>lab.rpc(n,p);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));await db.exec(sql('upgrade-v241.sql'));await db.exec(sql('upgrade-v241.sql'));
 console.log('migration repeated');
 await lab.bots(32);await lab.as(OWNER);
 const chars=[];
 for(let i=0;i<3;i++){
  const skills=Array.from({length:7},(_,j)=>({...emptySkill(),name:'技能'+j,damage:j===2?100:10,element:'火'}));
  skills[0].extra_effects=[{type:'damage',target:'opponent',amount:15,duration:0,condition:''}];skills[0].dice_condition='成功';
  chars.push((await q("insert into public.duel_characters(code,name,max_hp,status,weakness,skills) values($1,$2,100,'active',$3,$4::jsonb) returning *",['M'+i,'角色'+i,i===0?'火':'水',JSON.stringify(skills)]))[0]);
 }
 await assert.rejects(q("update public.duel_characters set weakness='冰' where id=$1",[chars[0].id]));
 await assert.rejects(q("update public.duel_characters set skills=jsonb_set(skills,'{0,element}','\"冰\"') where id=$1",[chars[0].id]));
 const a=BOT(1),b=BOT(2);
 const slots=chars.map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
 await lab.as(a);const la=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['A',JSON.stringify(slots)]))[0];
 await lab.as(b);const lb=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['B',JSON.stringify(slots)]))[0];
 async function room(){await lab.as(a);let id=await rpc('duel_create_room'),r=await rpc('duel_room_state',[id]);await lab.as(b);await rpc('duel_join_room',[r.code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await lab.as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await rpc('duel_claim_first',[id]);return id}
 const id=await room();const state=()=>rpc('duel_room_state',[id]);
 let r=await state();assert.equal(r.rosters[0].roster[0].weakness,'火');assert.ok((await rpc('fh_duel_vs_identity',[id]))[a]);await lab.as(BOT(3));await assert.rejects(rpc('fh_duel_vs_identity',[id]));await lab.as(a);
 // Strong against fire weakness: both success cases and no damage on failure.
 const attack=async(uid,skill,success,dice)=>{await lab.as(uid);const t=await state(),side=uid===a?'a':'b',c=chars[t.battle['state_'+side].active];await rpc('duel_battle_effect_act',[id,t.battle.revision,'attack',c.skills[skill].id,success,null,dice,{}]);return state()};
 const replace=async(uid,slot)=>{await lab.as(uid);const t=await state();await rpc('duel_battle_effect_act',[id,t.battle.revision,'forced_swap',null,null,slot,null,{}]);return state()};
 r=await attack(a,0,true,false);assert.equal(r.battle.state_b.hp[0],70);assert.equal(r.recent_actions[0].detail.weakness_bonus,20);
 r=await attack(b,0,false,null);assert.equal(r.battle.state_a.hp[0],100);
 r=await attack(a,1,true,null);assert.equal(r.battle.state_b.hp[0],40);
 r=await attack(b,1,true,null);assert.equal(r.battle.state_a.hp[0],70);
 r=await attack(a,0,true,true);assert.equal(r.battle.state_b.hp[0],0);assert.equal(r.recent_actions[0].detail.weakness_bonus,20);
 r=await replace(b,1);
 // Both sides made attacks; remaining two non-weakness enemies defeated.
 r=await attack(b,0,false,null);r=await attack(a,2,true,null);assert.equal(r.battle.state_b.hp[1],0);assert.equal(r.recent_actions[0].detail.weakness_bonus,0);
 r=await replace(b,2);r=await attack(b,0,false,null);r=await attack(a,1,true,null);r=await attack(b,1,false,null);r=await attack(a,2,true,null);assert.equal(r.battle.phase,'finished');
 const mastery=await rpc('fh_character_mastery',[a]);const got=mastery.characters.find(c=>c.character_id===chars[0].id);
 assert.equal(got.appearances,1);assert.equal(got.wins,1);assert.ok(got.xp>80);assert.equal(mastery.characters.find(c=>c.character_id===chars[1].id).xp,0);
 await rpc('fh_mastery_favorite',[chars[0].id]);assert.equal((await rpc('fh_character_mastery',[a])).favorite,chars[0].id);
 await lab.as(b);assert.equal((await rpc('fh_character_mastery',[a])).favorite,chars[0].id);await assert.rejects(q("update public.fh_mastery_config set appearance_xp=900 returning *").then(x=>{if(!x.length)throw Error('RLS')}));
 // Test both pools and exact prizes using valid finished complete brackets in isolated DB.
 await db.exec('reset role');
 const store='00000000-0000-4000-8000-000000000002';
 const sid=(await q("insert into public.fh_seasons(name,sport,starts_at,ends_at,initial_points,win_points,loss_points,status) values('獎分驗證','PLAKORO寶可骰',now()-interval '1 day',now()+interval '1 day',1000,20,20,'active') returning id"))[0].id;
 const prior=Number((await q('select points from public.duel_rating_board where player_id=$1',[a]))[0].points);
 const beforeSeason=Number((await q('select points from public.fh_season_calculate($1) where player_id=$2',[sid,a]))[0].points);

 for(const size of [16,32]){
  const event=(await q("insert into public.events(store_id,name,starts_at,format,capacity,sport,participant_mode,target_score,prize_pool) values($1,$2,now(),'single',$3,$5,'individual',4,$4) returning id",[store,'獎分'+size,size,size===16?50:100,size===16?'戰鬥陀螺':'PLAKORO寶可骰']))[0].id;
  const ids=Array.from({length:size},(_,i)=>BOT(i+1));for(const pid of ids)await q('insert into public.entries(event_id,player_id,checked_in) values($1,$2,true)',[event,pid]);
  await q("update public.events set status='running' where id=$1",[event]);let round=1,players=ids;
  while(players.length>1){const next=[];for(let i=0;i<players.length;i+=2){const a=players[i],b=players[i+1];await q("insert into public.matches(event_id,round,position,station,a,b,score_a,score_b,winner,status,finished_at) values($1,$2,$3,1,$4,$5,4,1,$4,'done',now())",[event,round,i/2+1,a,b]);next.push(a)}players=next;round++}
  await q("update public.events set status='finished',champion=$2 where id=$1",[event,players[0]]);
  await lab.as(BOT(32));await assert.rejects(rpc('fh_prize_confirm',[event,4,1]));await lab.as(OWNER);let preview=await rpc('fh_prize_preview',[event]);assert.equal(preview.semis.length,2);const awards=await rpc('fh_prize_confirm',[event,4,1]);assert.equal(awards.length,size);assert.equal(awards.reduce((s,x)=>s+x.points,0),size===16?50:100);assert.equal(awards.find(x=>x.place===3).player_id,preview.semis[0]);await assert.rejects(rpc('fh_prize_confirm',[event,4,1]));await db.exec('reset role');
 }
 assert.equal(Number((await q('select points from public.duel_rating_board where player_id=$1',[a]))[0].points),prior+35);
 assert.equal(Number((await q('select points from public.fh_season_calculate($1) where player_id=$2',[sid,a]))[0].points),beforeSeason+5*20+35);
 await lab.as(a);assert.equal((await rpc('fh_duel_rank_movement',[10]))[0].points,prior+35);const ps=await rpc('fh_profile_sports',[a]);assert.equal(ps['戰鬥陀螺'].rating.points,4*3+18);assert.equal(ps['PLAKORO寶可骰'].rating.points,prior+35);
 console.log('V2.41 weakness, mastery, permissions, bronze placement and both prize pools passed');
}catch(e){console.error(e);process.exitCode=1}finally{await db.close()}
