import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER,sampleCatalog} from '../lib/test-lab-engine.mjs';
const STORE='00000000-0000-4000-8000-000000000002';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const req=n=>'26200000-0000-4000-8000-'+String(n).padStart(12,'0'),json=x=>JSON.stringify(x);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql','upgrade-v262.sql'])await db.exec(sql(f));
 await lab.bots(9);
 const other=req(99);await db.exec('reset role');await db.query("insert into public.stores(id,name,region) values($1,'隔壁','測試')",[other]);await db.query("insert into public.staff(user_id,store_id,role) values($1,$2,'referee'),($3,$4,'referee')",[BOT(8),STORE,BOT(9),other]);
 const samples=json([{area:'query',kind:'slow',count:3,max_ms:3200,url:'must not persist'},{area:'rpc',kind:'timeout',count:1,max_ms:18000}]);
 await lab.as(null);await assert.rejects(lab.rpc('fh_ops_report',['player',samples]));await assert.rejects(lab.rpc('fh_ops_dashboard'));await assert.rejects(lab.rpc('fh_ops_probe'));
 await lab.as(BOT(1));await assert.rejects(lab.rpc('fh_ops_report',['admin',samples]));await assert.rejects(lab.rpc('fh_ops_report',['player',json([{area:'url-secret',kind:'slow',count:1,max_ms:3}])]));assert.equal(await lab.rpc('fh_ops_report',['player',samples]),true);assert.equal(await lab.rpc('fh_ops_report',['player',samples]),false);await assert.rejects(lab.rpc('fh_ops_dashboard'));await assert.rejects(lab.rows('select * from public.fh_ops_reports'));
 await lab.as(OWNER);const dash=await lab.rpc('fh_ops_dashboard');assert.equal(dash.reports_24h,1);assert.equal(dash.totals.slow,3);assert.equal(dash.recent[0].samples[0].url,undefined);assert.ok((await lab.rpc('fh_ops_probe')).db_ms>=0);
 let t=await lab.createTournament({count:4,stations:2,target:4,format:'single'});t=await lab.start();const m=t.matches[0],event=t.event.id;
 const action=async(kind,id,rev,a,p,n)=>lab.rpc('fh_referee_apply',[kind,id,rev,a,json(p),req(n)]);
 const snap=()=>lab.rpc('fh_referee_snapshot',[event]);
 await lab.as(BOT(9));await assert.rejects(snap());await assert.rejects(action('match',m.id,0,'live',{a:1,b:0},1));await assert.rejects(lab.rpc('fh_referee_report',['match',m.id,'score','他館']));
 await lab.as(m.a);await assert.rejects(snap());await assert.rejects(action('match',m.id,0,'live',{a:1,b:0},1));
 await lab.as(BOT(8));assert.equal((await snap()).matches[0].referee_revision,0);
 const result=await action('match',m.id,0,'live',{a:1,b:0},1);assert.equal(Number(result.revision),1);assert.equal(result.replayed,false);
 assert.equal((await action('match',m.id,0,'live',{a:1,b:0},1)).replayed,true);
 await assert.rejects(action('match',m.id,0,'live',{a:2,b:0},1));await assert.rejects(action('match',m.id,0,'live',{a:2,b:0},2));
 await lab.as(OWNER);await assert.rejects(lab.rpc('live_score',[m.id,2,0]));await db.exec('reset role');await lab.rpc('live_score',[m.id,2,0]);await lab.as(OWNER);assert.equal(Number((await snap()).matches.find(x=>x.id===m.id).referee_revision),2);
 await lab.as(BOT(8));await assert.rejects(action('match',m.id,1,'live',{a:3,b:0},3));const issue=await lab.rpc('fh_referee_report',['match',m.id,'score','現場比分爭議']);assert.equal((await snap()).incidents[0].held,true);await assert.rejects(lab.rpc('fh_referee_resolve',[issue,'錯誤權限']));await assert.rejects(action('match',m.id,2,'final',{a:4,b:0},4));await assert.rejects(lab.rpc('submit_score',[m.id,4,0]));await db.exec('reset role');await assert.rejects(lab.rpc('submit_score',[m.id,4,0]),/未處理異常/);
 await lab.as(OWNER);await lab.rpc('fh_referee_resolve',[issue,'已確認實際比分']);await assert.rejects(lab.rpc('fh_referee_resolve',[issue,'重複結案']));assert.equal((await snap()).incidents[0].resolution,'已確認實際比分');
 await lab.as(BOT(8));assert.equal(Number((await action('match',m.id,2,'final',{a:4,b:1},5)).revision),3);assert.equal((await action('match',m.id,2,'final',{a:4,b:1},5)).replayed,true);
 const historical=await lab.rpc('fh_referee_report',['match',m.id,'score','完賽後發現需審查']);assert.equal((await snap()).incidents.find(x=>x.id===historical).held,false);await assert.rejects(action('match',m.id,3,'final',{a:4,b:2},6));assert.equal((await snap()).matches.find(x=>x.id===m.id).score_b,1);
 await lab.as(null);await assert.rejects(snap());await assert.rejects(lab.rows('select * from public.fh_referee_incidents'));await assert.rejects(lab.rows('select * from public.fh_referee_actions'));
 // Multi: live score changes the version, rejected stale and tied result, hold blocks old path.
 t=await lab.createTournament({count:4,stations:1,target:4,format:'heats',mode:'multi',heatSize:4,heatAdvance:2});t=await lab.start();const h=t.heats[0],he=t.heatEntries.filter(x=>x.heat_id===h.id),scores=he.map((x,i)=>({player_id:x.player_id,score:i+1}));
 await lab.as(BOT(8));let r=await action('heat',h.id,0,'live',scores,7);assert.ok(Number(r.revision)>0);let rev=Number(r.revision);
 await assert.rejects(action('heat',h.id,0,'final',scores,8));await assert.rejects(action('heat',h.id,rev,'final',scores.map(x=>({...x,score:1})),8));let hi=await lab.rpc('fh_referee_report',['heat',h.id,'equipment','場地暫停']);await assert.rejects(lab.rpc('submit_heat',[h.id,json(scores),true]));await db.exec('reset role');await assert.rejects(lab.rpc('submit_heat',[h.id,json(scores),true]),/未處理異常/);
 await lab.as(OWNER);await lab.rpc('fh_referee_resolve',[hi,'場地已恢復']);await lab.as(BOT(8));r=await action('heat',h.id,rev,'final',scores,9);assert.ok(Number(r.revision)>rev);assert.equal((await lab.rpc('fh_referee_snapshot',[t.event.id])).heats[0].status,'done');
 // Review-mode officially protected: new direct score must not bypass the original confirmation.
 t=await lab.createTournament({count:2,stations:1,target:4,format:'single'});await lab.rpc('fh_review_mode',[t.event.id,true]);t=await lab.start();const q=t.matches[0];await lab.as(BOT(8));await assert.rejects(action('match',q.id,0,'final',{a:4,b:0},10));assert.equal(await lab.rpc('fh_review_propose',[q.id,4,1,0,'']),1);
 await lab.as(q.a);await lab.rpc('fh_review_respond',[q.id,1,'confirm','']);await lab.as(q.b);await lab.rpc('fh_review_respond',[q.id,1,'confirm','']);await lab.as(BOT(8));await lab.rpc('fh_review_finalize',[q.id,1,false,'']);assert.equal((await lab.rpc('fh_referee_snapshot',[t.event.id])).matches[0].score_b,1);
 // Official physical PLAKORO (BO1) is not a generic score shortcut; a report is a note, not a forced pause.
 t=await lab.createTournament({count:2,stations:1,target:1,format:'single',rule:'bo1',sport:'PLAKORO寶可骰'});t=await lab.start();const official=t.matches[0];await lab.as(BOT(8));await assert.rejects(action('match',official.id,0,'final',{a:1,b:0},11));const oid=await lab.rpc('fh_referee_report',['match',official.id,'rules','依原正式決鬥流程']);assert.equal((await lab.rpc('fh_referee_snapshot',[t.event.id])).incidents.find(x=>x.id===oid).held,false);
 await lab.as(OWNER);for(const c of sampleCatalog().slice(0,3))await db.query("insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,$3,'active',$4)",[c.code,c.name,c.max_hp,json(c.skills)]);
 const chars=await lab.rows('select * from public.duel_characters order by code');const slots=chars.slice(0,3).map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
 await lab.as(BOT(8));const room=await lab.rpc('fh_event_duel_launch',[official.id,false]);for(const player of [official.a,official.b]){await lab.as(player);await lab.rpc('duel_lock_draft',[room,json(slots),0])}await lab.as(official.a);await lab.rpc('duel_claim_first',[room]);
 await db.exec('reset role');await db.query("update public.duel_battles set state_b=jsonb_set(state_b,'{hp}','[1,0,0]') where room_id=$1",[room]);
 await lab.as(official.a);const rd=await lab.rpc('duel_room_state',[room]);const sk=chars[0].skills[1];await lab.rpc('duel_battle_effect_act',[room,rd.battle.revision,'attack',sk.id,true,null,null,'{}']);
 await lab.as(BOT(8));const os=await lab.rpc('fh_event_duel_status',[official.id]);assert.equal(os.phase,'finished');await lab.rpc('fh_event_duel_confirm',[official.id,os.revision]);const finished=(await lab.rpc('fh_referee_snapshot',[t.event.id])).matches[0];assert.equal(finished.status,'done');assert.equal(finished.winner,official.a);assert.equal(Number(finished.referee_revision),1);
 // A referee who is a competitor/team member cannot adjudicate or mark their own dispute closed.
 await db.exec('reset role');await db.query("insert into public.staff(user_id,store_id,role) values($1,$2,'manager')",[official.a,STORE]);await lab.as(official.a);await assert.rejects(lab.rpc('fh_referee_resolve',[oid,'不可自行結案']));await assert.rejects(lab.rpc('fh_referee_report',['match',official.id,'score','不可自己暫停']));
 console.log('V2.62 DB：重複升級、遙測隱私／節流／權限、跨館拒絕、版本衝突、重送去重、暫停與歷史異常、多人與原雙方確認全部通過。');
}finally{await db.close()}
