import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {TestLab,BOT,queue} from '../lib/test-lab-engine.mjs';
const f=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql'];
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
 let d=await lab.createDuel(true,'a');assert.equal(d.ban_choices.length,2);assert.equal(d.rosters.length,2);const s=d.rosters.find(r=>r.player_id===BOT(1)).roster[0].skills[0];
 await assert.rejects(lab.act('b','attack',s.id,false));d=await lab.act('a','attack',s.id,false);assert.equal(d.battle.state_b.hp[0],100);assert.equal(d.battle.state_a.blocked,s.id);
 const bSkill=d.rosters.find(r=>r.player_id===BOT(2)).roster[0].skills[0];d=await lab.act('b','attack',bSkill.id,true,null,true);assert.equal(d.battle.state_a.hp[0],50);await assert.rejects(lab.act('a','attack',s.id,false));d=await lab.act('a','swap',null,null,1);assert.equal(d.battle.state_a.blocked,null);d=await lab.autoDuel(true);assert.equal(d.battle.phase,'finished');assert.ok(d.battle.winner);
 d=await lab.createDuel(false,'b');assert.equal(d.battle.current_player,BOT(2));d=await lab.autoDuel(true);assert.equal(d.battle.phase,'finished');
 console.log('V2.27：獨立 DB → 報名、報到、四賽制、奇數輪空、多場地、計分驗證、復活券、BAN、先攻、回合鎖、失敗冷卻、追加效果、換角及自動結算通過。');
}finally{await db.close()}
