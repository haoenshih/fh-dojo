import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
import {emptySkill} from '../lib/duel-catalog.mjs';
const db=new PGlite(),lab=new TestLab(db);const sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const q=(s,p=[])=>lab.rows(s,p);const rpc=(n,p=[])=>lab.rpc(n,p);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));await db.exec(sql('upgrade-v241.sql'));await db.exec(sql('upgrade-v242.sql'));await db.exec(sql('upgrade-v242.sql'));
 await db.exec(sql('upgrade-v2421.sql'));
 console.log('V2.42 migration repeated; regression against V2.42.1');
 await lab.bots(4);await lab.as(OWNER);
 const a=BOT(1),b=BOT(2),c=BOT(3);
 const chars=[];const fx=(type,target,amount,duration=0,condition='')=>({type,target,amount,duration,condition});
 const result=(mode,amount,more={})=>({mode,amount,condition:'倒立、趴臥',rolls:3,roller:'opponent',effects:[],...more});
 for(let i=0;i<3;i++){
  const skills=Array.from({length:7},(_,j)=>({...emptySkill(),name:'技能'+j,damage:10,element:'火'}));
  skills[0]={...skills[0],ignore_weakness:true,base_effects:[fx('damage','opponent',7),fx('heal','self',8)],extra_effects:[fx('damage','opponent',15)],dice_condition:'倒'};
  skills[1].outcomes=[result('chain',20),result('once',5)];
  skills[2].outcomes=[result('roll',40),result('once',5)];skills[2].element_bonus={element:'水',amount:30,trigger:'dice'};
  skills[3].damage=400;skills[3].base_effects=[fx('damage','self',400)];
  chars.push((await q("insert into public.duel_characters(code,name,max_hp,status,weakness,own_element,skills) values($1,$2,400,'active','火','水',$3::jsonb) returning *",['Z'+i,'角色'+i,JSON.stringify(skills)]))[0]);
 }
 await assert.rejects(q("update public.duel_characters set skills=jsonb_set(skills,'{2,outcomes,0,rolls}','100') where id=$1",[chars[0].id]));
 // Reload catalog state.
 for(let i=0;i<3;i++)chars[i]=(await q('select * from public.duel_characters where id=$1',[chars[i].id]))[0];
 const aid='24200000-0000-4000-8000-000000000101',rid='24200000-0000-4000-8000-000000000001';
 await rpc('fh_award_manage',[aid,a,'grant','測試限定獎勵']);
 await lab.as(a);await rpc('fh_equip_reward',['character_fx',rid]);assert.equal((await rpc('fh_public_equipment',[a])).character_fx.id,rid);
 await lab.as(b);await assert.rejects(rpc('fh_equip_reward',['character_fx',rid]));await assert.rejects(rpc('fh_award_manage',[aid,b,'grant','unauthorized']));
 const slots=chars.map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
 await lab.as(a);const la=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['A',JSON.stringify(slots)]))[0];
 await lab.as(b);const lb=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['B',JSON.stringify(slots)]))[0];
 async function room(){await lab.as(a);let id=await rpc('duel_create_room'),r=await rpc('duel_room_state',[id]);await lab.as(b);await rpc('duel_join_room',[r.code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await lab.as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await rpc('duel_claim_first',[id]);return id}
 const id=await room(),state=()=>rpc('duel_room_state',[id]);
 const attack=async(uid,sk,ok,dice,choices={},rev=null)=>{await lab.as(uid);const t=await state(),side=uid===a?'a':'b',ch=chars[t.battle['state_'+side].active];await rpc('duel_battle_effect_act',[id,rev??t.battle.revision,'attack',ch.skills[sk].id,ok,null,dice,choices]);return state()};
 let r=await state();assert.equal(r.rosters.find(x=>x.player_id===a).roster[0].limited_fx.id,rid);assert.equal(r.rosters[0].roster[0].own_element,'水');assert.equal((await rpc('fh_duel_vs_identity',[id]))[a].equipment.character_fx.id,rid);
 // basic + base effect; no weakness despite matched element.
 await db.exec('reset role');await q("update public.duel_battles set state_a=jsonb_set(state_a,'{hp,0}','100') where room_id=$1",[id]);
 r=await attack(a,0,true,false);assert.equal(r.battle.state_b.hp[0],383);assert.equal(r.battle.state_a.hp[0],108);assert.equal(r.recent_actions[0].detail.weakness_bonus,0);
 r=await attack(b,0,false,null);
 const turn=r.battle.turn_number,revision=r.battle.revision;
 r=await attack(a,1,true,true,{'$outcome':0});
 assert.equal(r.battle.current_player,a);assert.equal(r.battle.turn_number,turn);assert.equal(r.battle.state_b.hp[0],333);assert.equal(r.battle.state_a.chain_count,1);
 await assert.rejects(attack(a,2,true,true,{'$outcome':1}));
 await assert.rejects(attack(a,1,true,true,{'$outcome':1}));
 await assert.rejects(attack(b,1,true,true,{'$outcome':0}));
 await assert.rejects(attack(a,1,true,true,{'$outcome':0},revision));
 await lab.as(a);await assert.rejects(rpc('duel_battle_effect_act',[id,r.battle.revision,'swap',null,null,1,null,{}]));
 r=await attack(a,1,true,true,{'$outcome':0});assert.equal(r.battle.state_a.chain_count,2);assert.equal(r.battle.state_b.hp[0],283);
 r=await attack(a,1,true,false);assert.equal(r.battle.state_b.hp[0],253);assert.equal(r.battle.current_player,b);assert.equal(r.battle.turn_number,turn+1);assert.equal(r.battle.state_a.chain_skill,undefined);
 r=await attack(b,1,false,null);await assert.rejects(attack(a,1,true,true,{'$outcome':0}));
 await assert.rejects(attack(a,2,true,true,{'$outcome':0,'$rolls':[true,false]}));
 await assert.rejects(attack(a,2,true,true,{'$outcome':0,'$rolls':[true,false,1]}));
 r=await attack(a,2,true,true,{'$outcome':0,'$rolls':[true,false,true]});assert.equal(r.battle.state_b.hp[0],113);assert.equal(r.recent_actions[0].detail.element_bonus,30);assert.equal(r.recent_actions[0].detail.roll_successes,2);
 r=await attack(b,2,false,null);r=await attack(a,0,true,true);assert.equal(r.battle.state_b.hp[0],81);assert.equal(r.recent_actions[0].detail.weakness_bonus,0);
 r=await attack(b,0,false,null);
 // defender restored exactly after double knockout.
 const before=r.battle.state_b;r=await attack(a,3,true,null);assert.deepEqual(r.battle.state_b,before);assert.equal(r.battle.state_a.hp[0],0);assert.equal(r.battle.phase,'replace');assert.equal(r.battle.current_player,a);assert.equal(r.recent_actions[0].detail.simultaneous_miss,true);assert.equal(r.recent_actions[0].detail.success,false);
 await lab.as(a);await rpc('duel_battle_effect_act',[id,r.battle.revision,'forced_swap',null,null,1,null,{}]);r=await state();assert.equal(r.battle.current_player,b);
 // Verify no bonus when all three rolls fail, chain stops at KO and terminal simultaneous winner.
 const id2=await room();await lab.as(a);let t=await rpc('duel_room_state',[id2]);
 const act2=(uid,skill,success,dice,choices={})=>rpc('duel_battle_effect_act',[id2,t.battle.revision,'attack',skill,success,null,dice,choices]);
 await act2(a,chars[0].skills[2].id,true,true,{'$outcome':0,'$rolls':[false,false,false]});t=await rpc('duel_room_state',[id2]);assert.equal(t.battle.state_b.hp[0],370);assert.equal(t.recent_actions[0].detail.element_bonus,0);assert.equal(t.recent_actions[0].detail.dice,false);
 await lab.as(b);await act2(b,chars[0].skills[0].id,false,null);t=await rpc('duel_room_state',[id2]);
 await db.exec('reset role');await q("update public.duel_battles set state_b=jsonb_set(state_b,'{hp,0}','20') where room_id=$1",[id2]);
 await lab.as(a);await act2(a,chars[0].skills[1].id,true,true,{'$outcome':0});t=await rpc('duel_room_state',[id2]);assert.equal(t.battle.phase,'replace');assert.equal(t.battle.state_a.chain_skill,undefined);assert.equal(t.battle.current_player,b);
 const finalId=await room();await db.exec('reset role');await q("update public.duel_battles set state_a=jsonb_set(state_a,'{hp}','[25,0,0]'),state_b=jsonb_set(state_b,'{hp}','[25,0,0]') where room_id=$1",[finalId]);
 await lab.as(a);await rpc('duel_battle_effect_act',[finalId,1,'attack',chars[0].skills[3].id,true,null,null,{}]);const end=await rpc('duel_room_state',[finalId]);assert.equal(end.battle.phase,'finished');assert.equal(end.battle.winner,b);assert.deepEqual(end.battle.state_b.hp,[25,0,0]);
 await lab.as(OWNER);await rpc('fh_award_manage',[aid,a,'revoke','測試撤銷']);
 await lab.as(a);assert.equal((await rpc('fh_public_equipment',[a])).character_fx,undefined);await assert.rejects(rpc('fh_equip_reward',['character_fx',rid]));
 console.log('V2.42 basic effects, ignore weakness, chain, revision, multi-roll, attribute bonus, simultaneous MISS and limited rewards passed');
}catch(e){console.error(e);process.exitCode=1}finally{await db.close()}
