// Reusable regression scenario. Runs only on a fresh isolated local test database.
import {BOT,OWNER} from './test-lab-engine.mjs';
import {emptySkill} from './duel-catalog.mjs';
import {emptyOutcome} from './duel-v242.mjs';
const assert={equal(a,b){if(a!==b)throw Error('測試結果不符：'+JSON.stringify(a)+'，預期 '+JSON.stringify(b))},async rejects(p,pattern){try{await p}catch(e){if(pattern.test(e.message))return;throw e}throw Error('應拒絕的行動成功：'+pattern)}};
export async function advancedDemo(lab){
 const db=lab.db,q=(s,p=[])=>lab.rows(s,p),rpc=(n,p=[])=>lab.rpc(n,p),j=x=>JSON.stringify(x);
 const a=BOT(1),b=BOT(2),chars=[];
 const out=(mode,amount,more={})=>({...emptyOutcome(),mode,amount,faces:['standing'],...more});
 const hp=n=>({type:'hp',subject:'self',op:'lte',hp:n});
 await lab.bots(3);await lab.as(OWNER);
 for(let i=0;i<3;i++){
  const skills=Array.from({length:9},(_,n)=>({...emptySkill(),name:'新規則'+i+'-'+n,damage:0,element:'無',ignore_weakness:true}));
  skills[0].damage=40;skills[0].outcomes=[out('once',30)];
  skills[1].copy_base=true;skills[1].outcomes=[out('copy_multiplier',2)];
  skills[2].outcomes=[out('once',60,{auto_conditions:[hp(40)]})];
  skills[3].outcomes=[out('heal',30,{target:'self',auto_conditions:[{type:'previous_success',skill_id:skills[0].id}]})];
  skills[4].outcomes=[out('flat_reduce_next',20,{target:'self',duration:1,auto_conditions:[hp(80)]})];
  skills[5].outcomes=[out('threshold_immune_next',40,{target:'self',duration:1})];
  skills[6].outcomes=[out('force_enemy_skill',0,{duration:1})];
  skills[7].damage=50;skills[8].damage=10;
  chars.push((await q("insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,500,'active',$3::jsonb) returning *",['AD'+i,'新規則'+i,j(skills)]))[0]);
 }
 let id;let revision=0;
 const skill=(slot,n)=>chars[slot].skills[n].id;
 const room=async(aa,bb)=>{
  const slots=ns=>chars.map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:ns.map(n=>c.skills[n].id)}));
  await lab.as(a);const la=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['A'+(++revision),j(slots(aa))]))[0];
  await lab.as(b);const lb=(await q('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,0) returning *',['B'+revision,j(slots(bb))]))[0];
  await lab.as(a);id=await rpc('duel_create_room');const r=await rpc('duel_room_state',[id]);await lab.as(b);await rpc('duel_join_room',[r.code]);await rpc('duel_lock_roster',[id,lb.id,lb.revision]);await lab.as(a);await rpc('duel_lock_roster',[id,la.id,la.revision]);await rpc('duel_claim_first',[id]);
 };
 const state=()=>rpc('duel_room_state',[id]);
 const attack=async(uid,n,ok=true,dice=null,choices={})=>{await lab.as(uid);const t=await state(),own=t.battle[uid===a?'state_a':'state_b'];await rpc('duel_battle_effect_act',[id,t.battle.revision,'attack',skill(own.active,n),ok,null,dice,choices]);return state()};
 const hit=(uid,n,choices={})=>attack(uid,n,true,true,{$outcome:0,...choices});
 const setHP=async(side,n)=>{await db.exec('reset role');await q('update public.duel_battles set state_'+side+'=jsonb_set(state_'+side+",'{hp,0}',to_jsonb($2::int)) where room_id=$1",[id,n]);await lab.as(a)};
 const hpA=r=>r.battle.state_a.hp[0], hpB=r=>r.battle.state_b.hp[0];
 await room([0,1,2,3],[0,7,8,1]);
 await setHP('a',41); await assert.rejects(hit(a,2),/條件/);
 await setHP('a',40);let r=await hit(a,2);assert.equal(hpB(r),440);await setHP('a',500);
 await hit(b,0);r=await hit(a,1);assert.equal(hpB(r),360);assert.equal(r.recent_actions[0].detail.copied_base,40);assert.equal(r.recent_actions[0].detail.base_amount,80);
 await attack(b,7,false);r=await attack(a,0,true,false);assert.equal(hpB(r),320);
 await attack(b,8,false);await setHP('a',100);r=await hit(a,3);assert.equal(hpA(r),130);
 await hit(b,0);await attack(a,0,false);await attack(b,7,false);await assert.rejects(hit(a,3),/條件/);
 // Copying a failed most recent skill yields zero, not the previous successful attack.
 r=await hit(a,1);assert.equal(hpB(r),320);assert.equal(r.recent_actions[0].detail.copied_base,0);
 await room([4,5,6,8],[0,7,8,1]);
 await setHP('a',81);await assert.rejects(hit(a,4),/條件/);await setHP('a',80);await hit(a,4);r=await hit(b,0);assert.equal(hpA(r),30); // 40+30-20
 await hit(a,5);r=await attack(b,7);assert.equal(hpA(r),0); // 50 must KO even when HP below 40
 await room([4,5,6,8],[0,7,8,1]);
 await hit(a,5);r=await attack(b,0,true,false);assert.equal(hpA(r),500);
 await hit(a,6,{$sealed_skill:skill(0,7)});await assert.rejects(attack(b,8),/指定/);
 await lab.as(b);let t=await state();await assert.rejects(rpc('duel_battle_effect_act',[id,t.battle.revision,'swap',null,null,1,null,{}]),/指定/);
 r=await attack(b,7);assert.equal(hpA(r),450);assert.equal(r.battle.state_b.forced_skill,undefined);
 await attack(a,8,false);await attack(b,8);
 await assert.rejects(hit(a,6,{$sealed_skill:skill(0,8)}),/冷卻/);
 return ['HP 40／41 條件','上一回合指定招式成功／失敗','複製基礎傷害 ×2／失敗為0','HP 80／81 與固定減傷20','40傷害門檻免疫／50傷害全收','指定招式／禁止換角與冷卻限制'];
}
