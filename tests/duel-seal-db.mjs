import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';import {emptySkill,emptyEffect} from '../lib/duel-catalog.mjs';import {emptyOutcome} from '../lib/duel-v242.mjs';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];

const q=(s,p=[])=>lab.rows(s,p),rpc=(n,p=[])=>lab.rpc(n,p),j=x=>JSON.stringify(x);
const seal=(more={})=>({...emptyOutcome(),mode:'seal_enemy_skill',faces:['standing'],amount:0,duration:1,target:'opponent',...more});
const fx=(more={})=>({...emptyEffect(),type:'damage',amount:500,target:'self',...more});
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql','upgrade-v2622.sql'])await db.exec(sql(f));
 await lab.bots(3);await lab.as(OWNER);
 const old=(await q("insert into public.duel_characters(code,name,max_hp,status,skills) values('SEOLD','舊卡',100,'draft',$1::jsonb) returning *",[j([{...emptySkill(),name:'舊招式',outcomes:[{...emptyOutcome(),mode:'lock_skill',condition:'實體封鎖',duration:2}]}])]))[0];
 await db.exec('reset role');await db.exec(sql('upgrade-v2623.sql'));await db.exec(sql('upgrade-v2623.sql'));await db.exec(sql('upgrade-v2629.sql'));await lab.as(OWNER);
 assert.deepEqual((await q('select skills from public.duel_characters where id=$1',[old.id]))[0].skills,old.skills);
 const a=BOT(1),b=BOT(2),chars=[];
 for(let i=0;i<3;i++){
  const skills=Array.from({length:7},(_,n)=>({...emptySkill(),name:'封鎖測試'+i+'-'+n,damage:10,element:'無'}));
  skills[0].outcomes=[seal(),{...emptyOutcome(),mode:'lock_skill',condition:'實體封鎖',duration:1},seal({effects:[fx(),fx({target:'opponent'})]})];
  skills[2].outcomes=[{...emptyOutcome(),mode:'chain',faces:['back'],amount:1}];
  skills[3].outcomes=[seal({effects:[fx({target:'opponent'})]})];
  chars.push((await q("insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,500,'active',$3::jsonb) returning *",['SE'+i,'封鎖角色'+i,j(skills)]))[0]);
 }
 for(const [path,v] of [['{0,outcomes,0,duration}',2],['{0,outcomes,0,amount}',1],['{0,outcomes,0,target}','self'],['{0,outcomes,0,duration}','1']])await assert.rejects(q('update public.duel_characters set skills=jsonb_set(skills,$2::text[],$3::jsonb) where id=$1',[chars[0].id,path,j(v)]),/封鎖敵方技能/);
 const slots=chars.map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
 await lab.as(a);const la=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['A',j(slots)]))[0];
 await lab.as(b);const lb=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['B',j(slots)]))[0];
 await lab.as(a);const id=await rpc('duel_create_room');let r=await rpc('duel_room_state',[id]);await lab.as(b);await rpc('duel_join_room',[r.code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await lab.as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await rpc('duel_claim_first',[id]);
 const state=()=>rpc('duel_room_state',[id]);
 const skill=(slot,n)=>chars[slot].skills[n].id;
 const attack=async(uid,sk,ok,dice,choices={},revision)=>{await lab.as(uid);const t=await state(),own=t.battle[uid===a?'state_a':'state_b'];await rpc('duel_battle_effect_act',[id,revision??t.battle.revision,'attack',skill(own.active,sk),ok,null,dice,choices]);return state()};
 const swap=async(uid,slot,forced=false)=>{await lab.as(uid);const t=await state();await rpc('duel_battle_effect_act',[id,t.battle.revision,forced?'forced_swap':'swap',null,null,slot,null,{}]);return state()};
 const payload=(slot,n,index=0)=>({$outcome:index,$sealed_skill:skill(slot,n)});
 const before=(await state()).battle.revision;
 for(const bad of [{$outcome:0},{$outcome:0,$sealed_skill:null},{$outcome:0,$sealed_skill:123},payload(1,1),payload(0,4)])await assert.rejects(attack(a,0,true,true,bad),/封鎖/);
 await assert.rejects(attack(a,0,true,false,{$sealed_skill:skill(0,1)}),/未觸發/);
 await assert.rejects(attack(a,0,false,null,payload(0,1)),/失敗/);
 await assert.rejects(attack(a,0,true,true,payload(0,1),before-1),/戰況/);
 await assert.rejects(attack(b,0,true,true,payload(0,1)),/戰況/);
 await lab.as(a);assert.equal((await state()).battle.revision,before);
 // Give the defender a cooldown independent of the new restriction.
 await attack(a,1,false,null);await attack(b,1,false,null);
 r=await attack(a,0,true,true,payload(0,0));
 assert.deepEqual(r.battle.state_b.skill_seal,{slot:0,skill_id:skill(0,0)});assert.equal(r.battle.state_b.blocked,skill(0,1));
 assert.equal(r.recent_actions[0].detail.effects.find(e=>e.type==='seal_enemy_skill').skill_name,chars[0].skills[0].name);
 await assert.rejects(attack(b,0,true,true,payload(0,1)),/封鎖/);
 await assert.rejects(attack(b,0,false,null),/封鎖/);
 await assert.rejects(attack(b,1,false,null),/冷卻/);
 // A legal chain keeps the seal until its entire turn finishes.
 r=await attack(b,2,true,true,{$outcome:0});assert.equal(r.battle.state_b.chain_skill,skill(0,2));assert.equal(r.battle.state_b.skill_seal.skill_id,skill(0,0));
 r=await attack(b,2,false,null);assert.equal(r.battle.state_b.skill_seal,undefined);assert.equal(r.battle.state_b.blocked,skill(0,2));
 await attack(a,1,false,null);
 r=await attack(b,0,true,true,{$outcome:1});assert.equal(r.battle.state_a.skill_seal,undefined);assert.equal(r.recent_actions[0].detail.effects[0].manual,true);
 // Voluntary replacement consumes the affected turn, unlike forced replacement.
 r=await attack(a,0,true,true,payload(0,1));assert.equal(r.battle.state_b.skill_seal.skill_id,skill(0,1));
 r=await swap(b,1);assert.equal(r.battle.state_b.skill_seal,undefined);assert.equal(r.battle.state_b.blocked,null);
 // A sealed target that is defeated is not transferred to the next character.
 r=await attack(a,3,true,true,payload(1,0));assert.equal(r.battle.state_b.hp[1],0);assert.equal(r.battle.state_b.skill_seal,undefined);assert.equal(r.recent_actions[0].detail.effects.at(-1).skipped,true);
 r=await swap(b,0,true);assert.equal(r.battle.current_player,b);assert.equal(r.battle.state_b.skill_seal,undefined);
 await attack(b,1,false,null);
 // Simultaneous MISS restores the defender, including any seal changes.
 const prev=(await state()).battle.state_b;
 r=await attack(a,0,true,true,payload(0,1,2));
 assert.equal(r.recent_actions[0].detail.simultaneous_miss,true);assert.deepEqual(r.battle.state_b,prev);
 assert.equal(r.battle.state_a.hp[0],0);
 console.log('V2.62.3 DB: migration twice, old cards, fixed settings, frozen roster, invalid inputs, out-of-turn, cooldown, seal, chain, miss, swap, KO, simultaneous MISS and audit passed.');
}catch(e){console.error(e.stack||e);process.exitCode=1}finally{await db.close()}
