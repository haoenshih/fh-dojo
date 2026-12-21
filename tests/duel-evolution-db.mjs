import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';import {emptySkill,emptyEffect} from '../lib/duel-catalog.mjs';import {emptyOutcome} from '../lib/duel-v242.mjs';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];


import {battleSides} from '../lib/duel-battle.mjs';
const j=x=>JSON.stringify(x),out=()=>({...emptyOutcome(),mode:'extra_turn',target:'self',amount:0,duration:0,faces:['standing'],condition:'自己再進行一個回合。'});
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql','upgrade-v2622.sql','upgrade-v2623.sql','upgrade-v2627.sql','upgrade-v2629.sql','upgrade-v2630.sql','upgrade-v2631.sql','upgrade-v269.sql','upgrade-v2692.sql','upgrade-v2699.sql','upgrade-v270.sql','upgrade-v270.sql'])await db.exec(sql(f));
 await lab.bots(3);await lab.as(OWNER);
 const chars=[];
 for(let i=0;i<4;i++){
  const skills=Array.from({length:7},(_,n)=>({...emptySkill(),name:'測試'+i+'-'+n,damage:0,ignore_weakness:true}));
  if(i===0)skills[0].base_effects=[{...emptyEffect(),type:'heal',target:'self',amount:100,duration:0}];
  if(i===3){skills[0].damage=20;skills[0].evolution={character_id:chars[0].id,skill_ids:chars[0].skills.slice(0,4).map(s=>s.id)};skills[0].outcomes=[out()];skills[1].outcomes=[out()];}
  chars.push((await lab.rows("insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,$3,'active',$4::jsonb) returning *",['EV'+i,'進化測試'+i,i===3?100:200,j(skills)]))[0]);
 }
 const a=BOT(1),b=BOT(2);let serial=0,id;
 const rpc=(n,p)=>lab.rpc(n,p),state=()=>rpc('duel_room_state',[id]);
 async function room(){
  const slots=[chars[3],chars[1],chars[2]].map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
  await lab.as(a);const la=(await lab.rows("insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *",['A'+(++serial),j(slots)]))[0];
  await lab.as(b);const lb=(await lab.rows("insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *",['B'+serial,j(slots)]))[0];
  await lab.as(a);id=await rpc('duel_create_room',[]);const r=await state();await lab.as(b);await rpc('duel_join_room',[r.code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await lab.as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await rpc('duel_claim_first',[id]);return state();
 }
 async function attack(uid,s,dice,choices,success=true){await lab.as(uid);let r=await state();await rpc('duel_battle_effect_act',[id,r.battle.revision,'attack',s,success,null,dice,choices]);return state()}
 async function setHP(side,n){await db.exec('reset role');await lab.rows('update public.duel_battles set state_'+side+'=jsonb_set(state_'+side+",'{hp,0}',to_jsonb($2::int)) where room_id=$1",[id,n]);await lab.as(a)}
 const ev=chars[3].skills[0].id;
 let r=await room();assert.ok(r.rosters.find(x=>x.player_id===a).roster[0].skills[0].evolution_form);
 await setHP('a',40);
 await assert.rejects(attack(a,ev,true,{$outcome:0}),/進化骰/);
 r=await attack(a,ev,true,{$outcome:0,$evolution:true});assert.equal(r.battle.state_a.hp[0],40);assert.equal(r.battle.state_a.evolved_forms[0].max_hp,130);assert.equal(r.battle.current_player,a);assert.equal(r.battle.turn_number,2);assert.equal(battleSides(r,a).ownRoster.roster[0].name,chars[0].name);
 assert.equal(r.battle.state_a.evolved_forms[0].skills[0].id,chars[0].skills[0].id);
 await assert.rejects(attack(a,ev,true,{$outcome:0,$evolution:true}),/招式無效/);
 r=await attack(a,chars[0].skills[0].id,null,{});assert.equal(r.battle.current_player,b);assert.equal(r.battle.state_a.hp[0],130);
 // Evolution failure and character dice success: still extra turn, same name/HP, cooldown unchanged.
 r=await room();r=await attack(a,ev,true,{$outcome:0,$evolution:false});assert.equal(r.battle.current_player,a);assert.equal(r.battle.state_a.evolved_forms,undefined);assert.equal(r.battle.state_a.blocked,ev);assert.equal(r.recent_actions[0].detail.extra_turn,true);assert.equal(r.recent_actions[0].detail.evolution.success,false);
 await assert.rejects(attack(a,ev,true,{$outcome:0,$evolution:true}),/冷卻/);
 // Evolution succeeds independently of character dice, then passes turn.
 r=await room();r=await attack(a,ev,false,{$evolution:true});assert.equal(r.battle.current_player,b);assert.equal(r.battle.state_a.evolved_forms[0].max_hp,130);
 // Both dice fail. Failed base skill cannot assert either result.
 r=await room();await assert.rejects(attack(a,ev,null,{$evolution:true},false),/失敗/);r=await attack(a,ev,false,{$evolution:false});assert.equal(r.battle.current_player,b);assert.equal(r.battle.state_a.evolved_forms,undefined);
 // Opponent KO requires replacement before the granted extra turn.
 r=await room();await setHP('b',10);r=await attack(a,ev,true,{$outcome:0,$evolution:true});assert.equal(r.battle.phase,'replace');assert.equal(r.battle.current_player,b);assert.equal(r.battle.resume_player,a);
 await lab.as(b);await rpc('duel_battle_effect_act',[id,r.battle.revision,'forced_swap',null,null,1,null,{}]);r=await state();assert.equal(r.battle.phase,'action');assert.equal(r.battle.current_player,a);
 // The spectator sees the evolved max HP, not the base roster value.
 await db.exec('reset role');const spec=await lab.rows("select public.duel_spectator_roster(ra.roster,b.state_a) v from public.duel_battles b join public.duel_room_rosters ra on ra.room_id=b.room_id and ra.player_id=$2 where b.room_id=$1",[id,a]);assert.equal(spec[0].v[0].max_hp,130);
 await room();r=await attack(a,chars[3].skills[1].id,true,{$outcome:0});assert.equal(r.battle.current_player,a);
 console.log('V2.70 DB：進化成功/失敗、雙骰獨立、最大HP不回血、更新招式、額外回合及冷卻通過');
}finally{await db.close()}
