import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
import {emptySkill} from '../lib/duel-catalog.mjs';
const db=new PGlite(),lab=new TestLab(db);const sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const q=(s,p=[])=>lab.rows(s,p);const rpc=(n,p=[])=>lab.rpc(n,p);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));await db.exec(sql('upgrade-v241.sql'));await db.exec(sql('upgrade-v242.sql'));

 await lab.bots(3);await lab.as(OWNER);
 const a=BOT(1),b=BOT(2);
 const chars=[];const fx=(type,target,amount,duration=0,condition='')=>({type,target,amount,duration,condition});
 const result=(mode,amount,more={})=>({mode,amount,condition:'倒立、趴臥',rolls:3,roller:'opponent',effects:[],...more});
 // save old record before migration; ensure unchanged.
 const original=(await q("insert into public.duel_characters(code,name,max_hp,status,skills) values('OLD','舊招式',100,'draft',$1::jsonb) returning *",[JSON.stringify([{...emptySkill(),name:'舊卡',outcomes:[result('once',7)]}])]))[0];
 await db.exec('reset role');await db.exec(sql('upgrade-v2421.sql'));await db.exec(sql('upgrade-v2425.sql'));await db.exec(sql('upgrade-v2425.sql'));await lab.as(OWNER);
 assert.deepEqual((await q('select skills from public.duel_characters where id=$1',[original.id]))[0].skills, original.skills);
 for(let i=0;i<3;i++){
  const skills=Array.from({length:7},(_,j)=>({...emptySkill(),name:'技能'+j,damage:10,element:'火'}));
  skills[0].outcomes=[result('heal',25,{target:'self',duration:0,faces:['standing'],condition:''}),result('damage',15,{target:'opponent',duration:0,faces:['back']})];skills[0].requirements=[{element:'火',count:2,icon_path:null},{element:'水',count:1}];
  skills[1].outcomes=[result('ignore_weakness',0,{faces:['down']}),result('shield',30,{target:'self',duration:2,faces:['left']})];
  skills[2].outcomes=[result('heal',20,{target:'own_reserve',duration:0,faces:['right']}),result('force_swap',1,{target:'opponent',duration:0,faces:['handstand'],condition:'實體裁判判定換角'}),result('element_bonus',25,{element:'水',faces:['back']})];
  skills[3].outcomes=[result('once',12),result('reduce',40,{target:'self',duration:2})];
  skills[0].outcomes.push(result('self_damage',25,{target:'self',duration:0,faces:['back']}));
  skills[1].outcomes.push(result('immune_base_next',0,{target:'self',duration:1,faces:['standing']}),result('once',40,{target:'opponent'}),result('chain',5,{target:'opponent_team'}));
  skills[2].outcomes.push(result('roll',40,{target:'opponent_reserve',faces:['handstand','down']}),result('once',12,{target:'own_team'}));
  chars.push((await q("insert into public.duel_characters(code,name,max_hp,status,weakness,own_element,skills) values($1,$2,400,'active','火','水',$3::jsonb) returning *",['Y'+i,'角色'+i,JSON.stringify(skills)]))[0]);
 }
 for(const [path,value] of [['{0,outcomes,0,faces}','["standing","standing"]'],['{0,outcomes,0,faces}','["invalid"]'],['{0,outcomes,0,duration}','1'],['{0,requirements,0,count}','0'],['{1,outcomes,1,duration}','0'],['{2,outcomes,1,condition}','""'],['{2,outcomes,3,target}','"invalid"'],['{1,outcomes,2,amount}','1']])await assert.rejects(q("update public.duel_characters set skills=jsonb_set(skills,$2::text[],$3::jsonb) where id=$1",[chars[0].id,path,value]),path);
 const slots=chars.map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
 await lab.as(a);const la=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['A',JSON.stringify(slots)]))[0];
 await lab.as(b);const lb=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['B',JSON.stringify(slots)]))[0];
 await lab.as(a);const id=await rpc('duel_create_room');let r=await rpc('duel_room_state',[id]);await lab.as(b);await rpc('duel_join_room',[r.code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await lab.as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await rpc('duel_claim_first',[id]);
 const state=()=>rpc('duel_room_state',[id]);
 const attack=async(uid,sk,ok,dice,choices={})=>{await lab.as(uid);const t=await state();await rpc('duel_battle_effect_act',[id,t.battle.revision,'attack',chars[0].skills[sk].id,ok,null,dice,choices]);return state()};
 r=await state();assert.equal(r.rosters.find(x=>x.player_id===a).roster[0].skills.find(s=>s.id===chars[0].skills[0].id).requirements[0].count,2);
 await db.exec('reset role');await q("update public.duel_battles set state_a=jsonb_set(state_a,'{hp}','[100,90,80]') where room_id=$1",[id]);
 r=await attack(a,0,true,true,{'$outcome':0});assert.equal(r.battle.state_a.hp[0],125);assert.equal(r.battle.state_b.hp[0],370);
 r=await attack(b,0,false,null);
 r=await attack(a,1,true,true,{'$outcome':0});assert.equal(r.battle.state_b.hp[0],360);assert.equal(r.recent_actions[0].detail.weakness_bonus,0);
 r=await attack(b,1,false,null);
 await assert.rejects(attack(a,2,true,true,{'$outcome':0}));r=await attack(a,2,true,true,{'$outcome':0,'extra_effects:0':{slot:1}});assert.equal(r.battle.state_a.hp[1],110);assert.equal(r.battle.state_b.hp[0],330);
 r=await attack(b,2,false,null);
 r=await attack(a,3,true,true,{'$outcome':0});assert.equal(r.battle.state_b.hp[0],288);
 r=await attack(b,3,false,null);
 r=await attack(a,2,true,true,{'$outcome':1});assert.equal(r.battle.state_b.active,0);assert.equal(r.battle.state_b.hp[0],258);assert.equal(r.recent_actions[0].detail.effects[0].manual,true);
 r=await attack(b,0,false,null);
 r=await attack(a,1,true,true,{'$outcome':1});assert.equal(r.battle.state_b.hp[0],228);assert.ok(r.battle.state_a.effects.some(e=>e.type==='shield'&&e.amount===30));
 r=await attack(b,1,false,null);
 r=await attack(a,2,true,true,{'$outcome':2});assert.equal(r.battle.state_b.hp[0],173);assert.equal(r.recent_actions[0].detail.element_bonus,25);
 r=await attack(b,2,false,null);r=await attack(a,0,true,true,{'$outcome':1});assert.equal(r.battle.state_b.hp[0],128);
 // New engine tests run after the complete previous regression above.
 await db.exec('reset role');
 await q("update public.duel_battles set state_a=jsonb_set(jsonb_set(state_a,'{hp}','[300,300,300]'),'{effects}','[]'),state_b=jsonb_set(jsonb_set(state_b,'{hp}','[300,300,300]'),'{effects}','[]') where room_id=$1",[id]);
 r=await attack(b,0,false,null);
 r=await attack(a,1,true,true,{'$outcome':2});assert.equal(r.battle.state_a.base_immunity,0);assert.equal(r.battle.state_b.hp[0],270);
 r=await attack(b,1,true,true,{'$outcome':3});assert.equal(r.battle.state_a.hp[0],240);assert.equal(r.recent_actions[0].detail.base_immune,true);assert.equal(r.recent_actions[0].detail.damage,0);assert.equal(r.battle.state_a.base_immunity,undefined);
 r=await attack(a,0,true,true,{'$outcome':2});assert.equal(r.battle.state_a.hp[0],215);assert.equal(r.battle.state_b.hp[0],240);
 r=await attack(b,2,false,null);
 await assert.rejects(attack(a,2,true,true,{'$outcome':3,'$rolls':[true,false,true]}));
 r=await attack(a,2,true,true,{'$outcome':3,'$rolls':[true,false,true],'extra_effects:0':{slot:2}});assert.deepEqual(r.battle.state_b.hp,[210,300,220]);
 r=await attack(b,0,false,null);
 r=await attack(a,1,true,true,{'$outcome':2});assert.equal(r.battle.state_a.base_immunity,0);
 r=await attack(b,1,true,true,{'$outcome':4});assert.equal(r.battle.state_a.base_immunity,0);assert.equal(r.battle.current_player,b);assert.equal(r.battle.state_a.hp[0],190);assert.equal(r.battle.state_a.hp[1],295);assert.equal(r.battle.state_a.hp[2],295);
 r=await attack(b,1,true,false);assert.equal(r.battle.state_a.base_immunity,undefined);assert.equal(r.battle.state_a.hp[0],170);
 r=await attack(a,2,true,true,{'$outcome':4});assert.deepEqual(r.battle.state_a.hp,[158,283,283]);
 r=await attack(b,2,false,null);
 r=await attack(a,1,true,true,{'$outcome':2});assert.equal(r.battle.state_a.base_immunity,0);
 r=await attack(b,3,false,null);assert.equal(r.battle.state_a.base_immunity,undefined);
 r=await attack(a,0,true,false);
 r=await attack(b,0,false,null);
 r=await attack(a,1,true,true,{'$outcome':2});
 await lab.as(b);await rpc('duel_battle_effect_act',[id,r.battle.revision,'swap',null,null,1,null,{}]);r=await state();assert.equal(r.battle.state_a.base_immunity,undefined);
 await db.exec('reset role');await q("update public.duel_battles set state_a=jsonb_set(state_a,'{hp}','[10,200,200]'),state_b=jsonb_set(state_b,'{hp}','[200,10,200]') where room_id=$1",[id]);
 r=await attack(a,0,true,true,{'$outcome':2});assert.equal(r.battle.state_a.hp[0],0);assert.equal(r.battle.state_b.hp[1],10);assert.equal(r.recent_actions[0].detail.simultaneous_miss,true);
 console.log('V2.42.5: past regression, new target validation, immunity with weakness/extra damage and chain, miss expiry, self damage, multi-roll reserve and team targets passed.');
}catch(e){console.error(e);process.exitCode=1}finally{await db.close()}
