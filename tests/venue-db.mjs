import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
const db=new PGlite(),lab=new TestLab(db);
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql'];
const sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
try{
 await lab.init(files.map(sql).join('\n'));let t=await lab.createTournament({count:8,stations:2,target:4,format:'single'});const e=t.event.id;
 await db.exec('reset role');await db.exec(sql('upgrade-v230.sql'));await db.exec(sql('upgrade-v230.sql'));lab.venueEnabled=true;t=await lab.tournament();
 assert.equal(new Set(t.entries.map(x=>x.bib_no)).size,8);assert.ok(t.entries.every(x=>Number.isInteger(x.bib_no)));
 const player=t.entries[0].player_id,bib=t.entries[0].bib_no;
 await lab.checkin(player,false);await lab.as(player);let token=await lab.rpc('fh_issue_checkin',[e]);assert.equal(token.bib,bib);
 await assert.rejects(lab.rpc('fh_redeem_checkin',[e,token.code]));await assert.rejects(lab.rows('select * from public.fh_checkin_tokens'));
 const old=token;token=await lab.rpc('fh_issue_checkin',[e]);await lab.as(OWNER);await assert.rejects(lab.rpc('fh_redeem_checkin',[e,old.code]));assert.equal(await lab.rpc('fh_redeem_checkin',[e,token.code]),bib);await assert.rejects(lab.rpc('fh_redeem_checkin',[e,token.code]));
 // Manual check-in and cancellation invalidate an unused credential.
 await lab.checkin(player,false);await lab.as(player);token=await lab.rpc('fh_issue_checkin',[e]);await lab.checkin(player,true);await lab.checkin(player,false);await assert.rejects(lab.rpc('fh_redeem_checkin',[e,token.code]));await lab.checkin(player,true);
 // Stable number on cancel/re-register; never reuse previous bib.
 await lab.as(player);await lab.rpc('cancel_signup',[e]);await lab.rpc('register',[e]);await lab.checkin(player,true);t=await lab.tournament();assert.ok(t.entries.find(x=>x.player_id===player).bib_no>8);
 t=await lab.start();const first=t.matches[0],later=t.matches.find(m=>m.station===first.station&&m.id!==first.id);
 await db.exec('reset role');await lab.rows("insert into public.staff(user_id,store_id,role) values($1,$2,'referee')",[BOT(1),t.event.store_id]);
 await lab.as(BOT(2));await assert.rejects(lab.rpc('fh_station_action',[e,first.station,first.id,'call']));await assert.rejects(lab.rpc('fh_forfeit_match',[first.id,first.a,'缺席']));
 await lab.as(BOT(1));await assert.rejects(lab.rpc('fh_station_action',[e,first.station,later.id,'call']));await assert.rejects(lab.rpc('fh_station_action',[e,first.station,first.id,'playing']));
 await lab.rpc('fh_station_action',[e,first.station,first.id,'call']);
 await lab.as(null);const calls=await lab.rows('select * from public.fh_station_calls');assert.equal(calls[0].state,'called');await assert.rejects(lab.rows('select * from public.fh_forfeit_audit'));
 await lab.as(BOT(1));await lab.rpc('fh_station_action',[e,first.station,first.id,'playing']);await lab.rpc('live_score',[first.id,1,0]);await lab.rpc('fh_forfeit_match',[first.id,first.a,'缺席']);await assert.rejects(lab.rpc('fh_forfeit_match',[first.id,first.a,'重複']));
 t=await lab.tournament();const finished=t.matches.find(m=>m.id===first.id);assert.equal(finished.winner,first.b);assert.equal(finished.forfeit_by,first.a);assert.equal(finished.score_a,1);assert.equal(finished.score_b,0);assert.equal(t.calls.length,0);
 t=await lab.auto(true);assert.equal(t.event.status,'finished');assert.equal(t.matches.length,7);
 // Multi-player venue call works and disappears upon actual score submission.
 t=await lab.createTournament({count:8,stations:2,target:4,mode:'multi',format:'heats',heatSize:4,heatAdvance:2});t=await lab.start();const h=t.heats[0];t=await lab.venueAction(h.station,h.id,'call');assert.equal(t.calls[0].heat_id,h.id);t=await lab.auto(false);assert.equal(t.calls.length,0);
 console.log('V2.30 SQL：舊資料編號、遷移重跑、報到碼撤銷／重放拒絕、權限、場地順序、棄權保留比分、多人場地叫號與結算通過');
}finally{await db.close()}
