import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';import {emptySkill,emptyEffect} from '../lib/duel-catalog.mjs';import {emptyOutcome} from '../lib/duel-v242.mjs';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];

const q=(s,p=[])=>lab.rows(s,p),rpc=(n,p=[])=>lab.rpc(n,p),j=x=>JSON.stringify(x);
const fx=(more={})=>({...emptyEffect(),type:'energy_damage',amount:10,energy_element:'火',energy_scope:'all',energy_max:6,...more});
const out=(more={})=>({...emptyOutcome(),mode:'energy_damage',amount:5,faces:['standing'],energy_element:'火',energy_scope:'all',energy_max:6,...more});
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql'])await db.exec(sql(f));
 await lab.bots(3);await lab.as(OWNER);
 const old=(await q("insert into public.duel_characters(code,name,max_hp,status,skills) values('ENOLD','舊卡',100,'draft',$1::jsonb) returning *",[j([{...emptySkill(),name:'舊招式'}])]))[0];
 await db.exec('reset role');await db.exec(sql('upgrade-v2622.sql'));await db.exec(sql('upgrade-v2622.sql'));await db.exec(sql('upgrade-v2623.sql'));await db.exec(sql('upgrade-v2629.sql'));await lab.as(OWNER);
 assert.deepEqual((await q('select skills from public.duel_characters where id=$1',[old.id]))[0].skills,old.skills);
 const a=BOT(1),b=BOT(2),chars=[];
 for(let i=0;i<3;i++){
  const skills=Array.from({length:7},(_,n)=>({...emptySkill(),name:'能量'+n,damage:20,element:'火'}));
  skills[0].base_effects=[fx()];
  skills[1].requirements=[{element:'火',count:2,icon_path:null}];skills[1].base_effects=[fx({energy_scope:'excess'})];skills[1].outcomes=[out({energy_max:4,effects:[fx({energy_element:'水',amount:8})]})];
  skills[2].outcomes=[out({energy_element:'水',amount:10,target:'opponent_reserve'})];
  skills[3].base_effects=[fx({condition:'實體條件'})];skills[3].extra_effects=[fx({energy_element:'雷',amount:7})];skills[3].dice_condition='骰面成功';
  chars.push((await q("insert into public.duel_characters(code,name,max_hp,status,weakness,own_element,skills) values($1,$2,500,'active','火','水',$3::jsonb) returning *",['EN'+i,'能量角色'+i,j(skills)]))[0]);
 }
 for(const [path,v] of [['{0,base_effects,0,energy_max}',7.5],['{0,base_effects,0,amount}',50001],['{0,base_effects,0,energy_scope}','invalid'],['{0,base_effects,0,duration}',1],['{1,outcomes,0,energy_element}','bad'],['{1,outcomes,0,effects,0,energy_max}',0],['{1,outcomes,0,energy_max}','6']])await assert.rejects(q('update public.duel_characters set skills=jsonb_set(skills,$2::text[],$3::jsonb) where id=$1',[chars[0].id,path,j(v)]),path);
 const slots=chars.map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
 await lab.as(a);const la=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['A',j(slots)]))[0];
 await lab.as(b);const lb=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['B',j(slots)]))[0];
 await lab.as(a);const id=await rpc('duel_create_room');let r=await rpc('duel_room_state',[id]);await lab.as(b);await rpc('duel_join_room',[r.code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await lab.as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await rpc('duel_claim_first',[id]);
 const state=()=>rpc('duel_room_state',[id]);
 const attack=async(uid,sk,ok,dice,choices={})=>{await lab.as(uid);const t=await state();await rpc('duel_battle_effect_act',[id,t.battle.revision,'attack',chars[0].skills[sk].id,ok,null,dice,choices]);return state()};
 let missIndex=0;const miss=()=>attack(b,missIndex++%2,false,null);
 // Real frozen roster data retains all new effects.
 r=await state();assert.equal(r.rosters.find(x=>x.player_id===a).roster[0].skills[0].base_effects[0].energy_max,6);
 const before=r.battle.revision;
 for(const payload of [{},{$energy:{火:-1}},{$energy:{火:7}},{$energy:{火:'3'}},{$energy:{火:2.5}},{$energy:{火:3,水:1}},{$energy:{火:3},damage:999}])await assert.rejects(attack(a,0,true,null,payload),j(payload));
 await assert.rejects(attack(a,0,false,null,{$energy:{火:3}}));
 await assert.rejects(attack(b,0,true,null,{$energy:{火:3}}));
 await lab.as(a);assert.equal((await state()).battle.revision,before);
 r=await attack(a,0,true,null,{$energy:{火:3}});assert.equal(r.battle.state_b.hp[0],430);assert.deepEqual(r.recent_actions[0].detail.energy_counts,{火:3});assert.equal(r.recent_actions[0].detail.effects[0].amount,30);
 await miss();await assert.rejects(attack(a,1,true,true,{$outcome:0,$energy:{火:5,水:1}}));
 await assert.rejects(attack(a,1,true,true,{$outcome:0,$energy:{火:3}}));
 r=await attack(a,1,true,true,{$outcome:0,$energy:{火:3,水:2}});assert.equal(r.battle.state_b.hp[0],349);assert.deepEqual(r.recent_actions[0].detail.effects.map(e=>e.amount),[10,15,16]);
 await miss();r=await attack(a,2,true,false);assert.equal(r.battle.state_b.hp[0],309);
 await miss();r=await attack(a,3,true,false,{'base_effects:0':{apply:false}});assert.equal(r.battle.state_b.hp[0],269);
 await miss();r=await attack(a,0,true,null,{$energy:{火:0}});assert.equal(r.battle.state_b.hp[0],229);
 await miss();r=await attack(a,1,true,false,{$energy:{火:2}});assert.equal(r.battle.state_b.hp[0],189);assert.equal(r.recent_actions[0].detail.effects[0].amount,0);
 await miss();await assert.rejects(attack(a,2,true,true,{$outcome:0,$energy:{水:3}}));
 r=await attack(a,2,true,true,{$outcome:0,$energy:{水:3},'extra_effects:0':{slot:2}});assert.deepEqual(r.battle.state_b.hp,[149,500,470]);
 await miss();r=await attack(a,3,true,true,{'base_effects:0':{apply:true},$energy:{火:1,雷:2}});assert.equal(r.battle.state_b.hp[0],85);
 // Existing base immunity and shield rules remain: immunity only numbered base; energy is an effect, then weakness.
 await miss();await db.exec('reset role');await q("update public.duel_battles set state_b=jsonb_set(jsonb_set(jsonb_set(state_b,'{hp}','[300,500,470]'),'{base_immunity}','0',true),'{effects}',$2::jsonb,true) where room_id=$1",[id,j([{id:'fixture',type:'shield',slot:0,amount:15,remaining:2}])]);
 r=await attack(a,0,true,null,{$energy:{火:3}});assert.equal(r.battle.state_b.hp[0],265);assert.equal(r.recent_actions[0].detail.damage,0);assert.equal(r.recent_actions[0].detail.base_immune,true);
 console.log('V2.62.2 DB: old cards, idempotent migration, catalog validation, locked rules, exact count validation, zero, all/excess, shared counts, black-box, reserve, legacy, weakness, immunity and shield passed.');
}catch(e){console.error(e.message||e);process.exitCode=1}finally{await db.close()}
