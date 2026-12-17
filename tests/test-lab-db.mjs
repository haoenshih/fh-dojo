import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {TestLab,BOT,queue,OWNER} from '../lib/test-lab-engine.mjs';
const f=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql'];
const db=new PGlite(),lab=new TestLab(db);
try{
 await lab.init(f.map(n=>fs.readFileSync(new URL('../supabase/'+n,import.meta.url),'utf8')).join('\n'));
 const config={count:8,stations:2,target:4,groups:2,swiss:3};
 let t=await lab.createTournament({...config,format:'single',revival:true});assert.equal(t.entries.length,8);assert.ok(t.entries.every(x=>x.checked_in));
 t=await lab.start();assert.equal(queue(t.matches).length,2);
 await assert.rejects(lab.score(t.matches[2].id,4,1),/更早/);await assert.rejects(lab.score(t.matches[0].id,3,1),/勝分/);
 t=await lab.score(t.matches[0].id,2,1,true);assert.equal(t.matches[0].score_a,2);assert.equal(t.matches[0].status,'pending');
 const loser=t.matches[0].b;t=await lab.score(t.matches[0].id,4,1);await lab.ticket(loser);await assert.rejects(lab.ticket(loser,true),/本輪/);t=await lab.auto();t=await lab.ticket(loser,true);assert.equal(t.entries.find(x=>x.player_id===loser).revived_after_round,1);t=await lab.auto(true);assert.equal(t.event.status,'finished');assert.equal(t.matches.filter(m=>m.b).length,8);
 for(const [format,count,expected] of [['single',8,7],['single',11,10],['double',8,null],['round_robin',8,12],['swiss',9,12]]){
  await lab.createTournament({...config,count,format});t=await lab.auto(true);assert.equal(t.event.status,'finished');if(expected!==null)assert.equal(t.matches.filter(m=>m.b).length,expected);if(format==='double')for(const s of t.stats[0].rows)if(s.id!==t.event.champion)assert.equal(s.losses,2);if(format==='swiss')assert.equal(t.matches.filter(m=>!m.b).length,3)
 }
 for(const [mode,format,rule,direction] of [['team','single','bo3','higher'],['team','double','bo5','higher'],['team','round_robin','bo1','higher'],['team','swiss','custom','lower'],['individual','single','custom','lower'],['multi','heats','points','higher'],['multi','heats','custom','lower']]){
  t=await lab.createTournament({...config,mode,format,rule,direction,count:8,teamSize:2,heatSize:4,heatAdvance:2});t=await lab.auto(true);assert.equal(t.event.status,'finished');console.log(mode,format,rule,t.event.champion);if(format!=='round_robin')assert.ok(t.event.champion);if(mode==='multi')assert.ok(t.heats.length);else assert.ok(t.matches.length);
 }
 console.log('V2.28 BOT：團體四賽制、BO1/3/5、自訂低分及多人分組高低分通過');
 const store='00000000-0000-4000-8000-000000000002';
 await lab.as(BOT(1));const req=await lab.rpc('fh_dojo_apply',[store]);await assert.rejects(lab.rpc('fh_dojo_apply',[store]));
 await lab.as(BOT(2));assert.equal((await lab.rpc('fh_dojo_player',[BOT(1)])).pending,null);await assert.rejects(lab.rpc('fh_dojo_decide',[req,'accepted']));await assert.rejects(lab.rpc('fh_dojo_requests_list',[store]));
 await lab.as(OWNER);await lab.rpc('fh_dojo_save_profile',[store,'測試介紹',null,null]);assert.equal((await lab.rpc('fh_dojo_requests_list',[store])).length,1);await lab.rpc('fh_dojo_decide',[req,'accepted']);
 let card=await lab.rpc('fh_dojo_card',[store]);assert.equal(card.members.length,1);assert.equal(card.description,'測試介紹');assert.equal(card.stats['戰鬥陀螺'].wins,0);assert.equal(card.stats['PLAKORO寶可骰'].points,0);
 const before=card.stats['戰鬥陀螺'].points;
 t=await lab.createTournament({...config,format:'single',count:2});t=await lab.auto(true);card=await lab.rpc('fh_dojo_card',[store]);assert.ok(card.stats['戰鬥陀螺'].points>before);assert.equal(Number(card.stats['戰鬥陀螺'].wins)+Number(card.stats['戰鬥陀螺'].losses),1);assert.equal(card.stats['PLAKORO寶可骰'].points,0);
 const points=card.stats['戰鬥陀螺'].points;await lab.as(BOT(1));await lab.rpc('fh_dojo_leave',[BOT(1)]);assert.equal((await lab.rpc('fh_dojo_player',[BOT(1)])).can_join,false);await assert.rejects(lab.rpc('fh_dojo_apply',[store]));
 await lab.as(OWNER);card=await lab.rpc('fh_dojo_card',[store]);assert.equal(card.stats['戰鬥陀螺'].points,points);assert.equal(card.members.length,0);assert.equal((await lab.rpc('fh_dojo_board',['戰鬥陀螺',null]))[0].store_id,store);
 await lab.as(BOT(2));const req2=await lab.rpc('fh_dojo_apply',[store]);await db.exec('reset role');await db.query("insert into public.staff(user_id,store_id,role) values($1,$2,'manager'),($3,$2,'referee')",[BOT(3),store,BOT(4)]);
 await lab.as(BOT(4));await assert.rejects(lab.rpc('fh_dojo_decide',[req2,'accepted']));await lab.as(BOT(3));await lab.rpc('fh_dojo_decide',[req2,'accepted']);await lab.as(OWNER);
 await db.query("insert into public.fh_dojo_badges(name,sport,metric,target,emblem) values('測試冠軍積分','戰鬥陀螺','points',1,'crown')");
 assert.ok((await lab.rpc('fh_dojo_card',[store])).badges.some(b=>b.name==='測試冠軍積分'));
 await lab.rpc('fh_set_dojo_active',[store,false,'測試道館','測試封存']);await lab.as(BOT(2));assert.equal((await lab.rpc('fh_dojo_player',[BOT(2)])).membership,null);assert.equal((await lab.rpc('fh_dojo_player',[BOT(2)])).can_join,true);await assert.rejects(lab.rpc('fh_dojo_apply',[store]));
 await lab.as(OWNER);await lab.rpc('fh_set_dojo_active',[store,true,'測試道館','測試恢復']);assert.equal((await lab.rpc('fh_dojo_card',[store])).stats['戰鬥陀螺'].points,points);
 console.log('V2.28 道館：加入、隱私、審查權限、加入時間積分、項目隔離、退出及轉籍冷卻通過');
 let d=await lab.createDuel(true,'a');assert.equal(d.ban_choices.length,2);assert.equal(d.rosters.length,2);const s=d.rosters.find(r=>r.player_id===BOT(1)).roster[0].skills[0];
 await assert.rejects(lab.act('b','attack',s.id,false));d=await lab.act('a','attack',s.id,false);assert.equal(d.battle.state_b.hp[0],100);assert.equal(d.battle.state_a.blocked,s.id);
 const bSkill=d.rosters.find(r=>r.player_id===BOT(2)).roster[0].skills[0];d=await lab.act('b','attack',bSkill.id,true,null,true);assert.equal(d.battle.state_a.hp[0],50);await assert.rejects(lab.act('a','attack',s.id,false));d=await lab.act('a','swap',null,null,1);assert.equal(d.battle.state_a.blocked,null);d=await lab.autoDuel(true);assert.equal(d.battle.phase,'finished');assert.ok(d.battle.winner);
 d=await lab.createDuel(false,'b');assert.equal(d.battle.current_player,BOT(2));d=await lab.autoDuel(true);assert.equal(d.battle.phase,'finished');
 console.log('V2.27：獨立 DB → 報名、報到、四賽制、奇數輪空、多場地、計分驗證、復活券、BAN、先攻、回合鎖、失敗冷卻、追加效果、換角及自動結算通過。');
}finally{await db.close()}
