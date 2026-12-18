import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v260.sql'])await db.exec(sql(f));
 await lab.bots(4);await lab.as(OWNER);
 const rw=await lab.rows("select id,kind,effect from public.fh_rewards where id::text like '26000000-%'");assert.equal(rw.length,20);assert.equal(new Set(rw.map(r=>r.effect)).size,10);
 const frame=rw.find(r=>r.kind==='frame'&&r.effect==='magma'),a=BOT(1),b=BOT(2),ach='26000000-0000-4000-8000-000000001001';
 await lab.as(a);assert.equal((await lab.rpc('fh_collection')).rewards.some(r=>r.id===frame.id),false);
 await assert.rejects(lab.rpc('fh_equip_reward',['frame',frame.id]));await assert.rejects(lab.rpc('fh_operations_health'));await assert.rejects(lab.rpc('fh_showcase_save',['space','{00000000-0000-4000-8000-000000000099}',true,true,true]));
 await lab.as(OWNER);await lab.rpc('fh_award_manage',[ach,a,'grant','測試獎勵']);const health=await lab.rpc('fh_operations_health');assert.ok(health.tables.some(t=>t.name==='fh_showcase_prefs'&&t.rls&&!t.anon_select&&!t.anon_write));
 await lab.as(a);await lab.rpc('fh_equip_reward',['frame',frame.id]);await lab.rpc('fh_showcase_save',['city','{}',true,true,true]);assert.equal((await lab.rpc('fh_showcase',[a])).background,'city');
 let t=await lab.createTournament({count:2,stations:1,target:4,format:'single'});t=await lab.start();const m=t.matches[0],event=t.event.id;
 await lab.as(a);await assert.rejects(lab.rpc('fh_broadcast_set',[event,'intro',1,m.id,0,0]));
 await lab.as(OWNER);assert.equal(await lab.rpc('fh_broadcast_set',[event,'intro',1,m.id,0,0]),1);await assert.rejects(lab.rpc('fh_broadcast_set',[event,'score',1,m.id,0,0]));await assert.rejects(lab.rpc('fh_broadcast_set',[event,'awards',1,m.id,0,1]));await assert.rejects(lab.rpc('fh_broadcast_set',[event,'score',1,'00000000-0000-4000-8000-000000000099',0,1]));
 await lab.as(null);let s=await lab.rpc('fh_screen_snapshot',[event]);assert.equal(s.broadcast.mode,'intro');assert.equal(s.matches.length,1);assert.equal(s.matches[0].score_a,0);const cosmetics=await lab.rpc('fh_broadcast_identity',[event,m.id]);assert.equal(cosmetics[a].equipment.frame.id,frame.id);assert.equal(cosmetics[b],undefined);
 await assert.rejects(lab.rpc('fh_showcase',[a]));await assert.rejects(lab.rpc('fh_operations_health'));await assert.rejects(lab.rpc('fh_broadcast_set',[event,'score',1,m.id,0,1]));await assert.rejects(lab.rows('select * from public.fh_showcase_prefs'));
 assert.equal(await lab.rpc('fh_screen_snapshot',['00000000-0000-4000-8000-000000000099']),null);
 await lab.as(OWNER);await lab.rpc('fh_broadcast_set',[event,'score',1,null,0,1]);t=await lab.score(m.id,4,1);t=await lab.advance();assert.equal(t.event.status,'finished');await lab.as(OWNER);await lab.rpc('fh_broadcast_set',[event,'awards',1,m.id,0,2]);await lab.as(null);s=await lab.rpc('fh_screen_snapshot',[event]);assert.equal(s.event.status,'finished');assert.equal(s.matches[0].score_a,4);assert.equal(s.broadcast.mode,'awards');
 await lab.as(a);assert.equal((await lab.rpc('fh_showcase',[a])).stamps[0].visits,1);await lab.rpc('fh_showcase_save',['space','{}',false,false,false]);await lab.as(b);assert.equal((await lab.rpc('fh_showcase',[a])).stamps.length,0);await lab.as(null);assert.deepEqual(await lab.rpc('fh_broadcast_identity',[event,m.id]),{});
 await lab.as(OWNER);await lab.rpc('fh_award_manage',[ach,a,'revoke','測試撤銷']);await lab.as(a);assert.equal((await lab.rpc('fh_public_equipment',[a])).frame,undefined);
 console.log('V2.60 DB：重複遷移、20 款獎勵、發放撤銷、選手展示、實體完賽印章、匿名投影、導播版次/越權、營運檢查通過。');
}finally{await db.close()}
