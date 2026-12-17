import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
import {shuffleDraw,eligible,podium} from '../lib/draw.mjs';
const db=new PGlite(),lab=new TestLab(db);
const f=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql'];
try{
 await lab.init(f.map(n=>fs.readFileSync(new URL('../supabase/'+n,import.meta.url),'utf8')).join('\n'));
 // migration is repeatable
 await db.exec(fs.readFileSync(new URL('../supabase/upgrade-v229.sql',import.meta.url),'utf8'));
 let t=await lab.createTournament({count:8,stations:2,target:4,format:'single'});
 const event=t.event.id,ids=eligible(t.entries),seeds=ids.slice(0,2),slots=shuffleDraw(ids,seeds,()=>.2);
 await lab.as(BOT(1));await assert.rejects(lab.rpc('fh_publish_draw',[event,slots,seeds,0]));
 await lab.as(null);await assert.rejects(lab.rpc('fh_publish_draw',[event,slots,seeds,0]));assert.equal((await lab.rows('select * from public.fh_event_draws')).length,0);
 await lab.as(OWNER);await assert.rejects(lab.rpc('fh_publish_draw',[event,[...slots.slice(0,7),slots[0]],seeds,0]));
 assert.equal(await lab.rpc('fh_publish_draw',[event,slots,seeds,0]),1);
 await db.exec('reset role');await lab.rows("insert into public.staff(user_id,store_id,role) values($1,$2,'referee'),($3,$2,'manager')",[BOT(1),t.event.store_id,BOT(2)]);await lab.as(BOT(1));await assert.rejects(lab.rpc('fh_publish_draw',[event,slots,seeds,1]));await lab.as(BOT(2));await assert.rejects(lab.rpc('fh_publish_draw',[event,slots,seeds,0]),/版本/);await lab.as(OWNER);
 await assert.rejects(lab.rpc('fh_publish_draw',[event,slots,seeds,0]),/版本/);
 await lab.as(null);assert.deepEqual((await lab.rows('select slots from public.fh_event_draws where event_id=$1',[event]))[0].slots,slots);
 await assert.rejects(lab.rpc('fh_start_draw',[event,1]));await assert.rejects(lab.rows('delete from public.fh_event_draws'));
 await lab.as(OWNER);await lab.rpc('checkin',[event,slots[0],false]);await assert.rejects(lab.rpc('fh_start_draw',[event,1]),/名單/);await lab.rpc('checkin',[event,slots[0],true]);
 const next=slots.slice().reverse();assert.equal(await lab.rpc('fh_publish_draw',[event,next,seeds,1]),2);await assert.rejects(lab.rpc('fh_start_draw',[event,1]),/最新/);
 await lab.start();t=await lab.tournament();assert.equal(t.event.status,'running');assert.deepEqual(t.matches.flatMap(m=>[m.a,m.b]),next);assert.deepEqual(t.entries.map(e=>e.player_id),next);
 await assert.rejects(lab.rpc('fh_publish_draw',[event,next,seeds,2]));await assert.rejects(lab.rpc('fh_start_draw',[event,2]));
 t=await lab.auto(true);assert.equal(t.event.status,'finished');assert.equal(t.matches.length,7);assert.equal(podium(t.event,t.matches).length,4);
 // Odd count keeps the existing engine's final-slot bye rule.
 t=await lab.createTournament({count:5,stations:2,target:4,format:'single'});const odd=eligible(t.entries);await lab.rpc('fh_publish_draw',[t.event.id,odd,[],0]);await lab.rpc('fh_start_draw',[t.event.id,1]);t=await lab.tournament();assert.equal(t.matches.at(-1).a,odd.at(-1));assert.equal(t.matches.at(-1).b,null);assert.equal(t.matches.at(-1).status,'done');
 console.log('V2.29 SQL：重複遷移、公開唯讀、無權限拒絕、版本衝突、報到變更拒絕、籤位實際落地、奇數輪空、頒獎通過');
}finally{await db.close()}
