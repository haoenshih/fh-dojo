import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER,sampleCatalog} from '../lib/test-lab-engine.mjs';
const STORE='00000000-0000-4000-8000-000000000002';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const req=n=>'26270000-0000-4000-8000-'+String(n).padStart(12,'0'),json=x=>JSON.stringify(x);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql','upgrade-v262.sql','upgrade-v2622.sql','upgrade-v2623.sql','upgrade-v2627.sql','upgrade-v2627.sql'])await db.exec(sql(f));
 await lab.bots(14);
 const r1=BOT(11),r2=BOT(12),other=BOT(13),spare=BOT(14),otherStore=req(99);
 await db.exec('reset role');await db.query("insert into public.stores(id,name,region) values($1,'其他道館','測試')",[otherStore]);
 for(const [r,s] of [[r1,STORE],[r2,STORE],[spare,STORE],[other,otherStore]])await db.query("insert into public.staff(user_id,store_id,role) values($1,$2,'referee')",[r,s]);
 let n=1;
 const pt=(m,rev,kind,side,id=req(n++))=>lab.rpc('fh_referee_point',[m.id,rev,kind,side,id]);
 const final=(m,rev,a,b,id=req(n++))=>lab.rpc('fh_referee_apply',['match',m.id,rev,'final',json({a,b}),id]);
 let t=await lab.createTournament({count:8,stations:2,target:4,format:'single'});t=await lab.start();let e=t.event.id;
 const first=t.matches.find(m=>m.station===1&&m.status==='pending'),next=t.matches.filter(m=>m.station===1&&m.status==='pending')[1],second=t.matches.find(m=>m.station===2&&m.status==='pending');
 assert.ok(first&&next&&second);
 const snap=()=>lab.rpc('fh_referee_snapshot',[e]);
 await lab.as(r1);assert.deepEqual((await snap()).allowed_stations,[1,2]);assert.equal((await snap()).auto_call,false);await assert.rejects(lab.rpc('fh_referee_assign',[e,1,r1,null]));
 await lab.as(OWNER);await assert.rejects(lab.rpc('fh_referee_assign',[e,1,other,null]));await lab.rpc('fh_referee_assign',[e,1,r1,null]);await lab.rpc('fh_referee_assign',[e,2,r2,null]);await assert.rejects(lab.rpc('fh_referee_assign',[e,1,r2,null]));assert.deepEqual((await snap()).allowed_stations,[1,2]);await lab.rpc('fh_referee_auto_call',[e,true]);
 await lab.as(spare);assert.deepEqual((await snap()).allowed_stations,[]);await assert.rejects(pt(first,0,'spin','a'));
 await lab.as(other);await assert.rejects(snap());await assert.rejects(lab.rpc('fh_referee_finish_stats',[e]));
 await lab.as(r1);assert.deepEqual((await snap()).allowed_stations,[1]);await assert.rejects(pt(second,0,'spin','a'));await assert.rejects(lab.rpc('fh_station_action',[e,2,second.id,'call']));await assert.rejects(lab.rpc('fh_referee_report',['match',second.id,'score','其他場地']));await assert.rejects(final(second,0,4,0));
 await lab.rpc('fh_station_action',[e,1,first.id,'call']);
 const id=req(n++);assert.equal(Number((await pt(first,0,'spin','a',id)).revision),1);assert.equal((await pt(first,0,'spin','a',id)).replayed,true);await assert.rejects(pt(first,0,'spin','b',id));await assert.rejects(pt(first,0,'spin','a'));
 await pt(first,1,'spin','b');await pt(first,2,'reset',null);await pt(first,3,'spin','a');await pt(first,4,'over','b');await pt(first,5,'burst','a');await pt(first,6,'undo',null);await pt(first,7,'xtreme','a');await assert.rejects(pt(first,8,'spin','b'));
 const snapshot=await snap(),m=snapshot.matches.find(x=>x.id===first.id);assert.deepEqual([m.score_a,m.score_b],[4,2]);assert.equal(snapshot.point_logs.length,8);
 const fid=req(n++);await final(first,8,4,2,fid);assert.equal((await final(first,8,4,2,fid)).replayed,true);
 const updated=await snap();assert.equal(updated.matches.find(x=>x.status==='pending').id,next.id);
 await db.exec('reset role');const calls=await lab.rows('select * from public.fh_station_calls where event_id=$1',[e]);assert.equal(calls.length,1);assert.equal(calls[0].match_id,next.id);assert.equal(calls[0].state,'called');const notices=await lab.rows("select player_id from public.fh_notifications where event_id=$1 and kind='call' and dedup_key=$2",[e,'call:'+calls[0].call_id]);assert.deepEqual(notices.map(x=>x.player_id).sort(),[next.a,next.b].sort());
 await lab.as(r1);const stats=await lab.rpc('fh_referee_finish_stats',[e]);assert.equal(stats.find(s=>s.player_id===first.a).spin,1);assert.equal(stats.find(s=>s.player_id===first.a).burst,0);assert.equal(stats.find(s=>s.player_id===first.a).xtreme,1);assert.equal(stats.find(s=>s.player_id===first.b).over,1);
 await lab.as(first.a);assert.deepEqual(await lab.rpc('fh_player_finish_stats',[first.a]),{spin:1,over:0,burst:0,xtreme:1,matches:1});await assert.rejects(lab.rows('select * from public.fh_referee_point_log'));
 await lab.as(null);await assert.rejects(lab.rpc('fh_player_finish_stats',[first.a]));
 // Direct changes cannot be misclassified as FINISH, nor can an earlier point be undone across a direct edit.
 await lab.as(r2);await pt(second,0,'burst','a');await lab.rpc('fh_referee_apply',['match',second.id,1,'live',json({a:1,b:0}),req(n++)]);await assert.rejects(pt(second,2,'undo',null));await pt(second,2,'xtreme','a');await final(second,3,4,0);const s2=await lab.rpc('fh_referee_finish_stats',[e]);assert.deepEqual(s2,stats);
 // Review-mode: live point entry, then the existing two-player confirmation; no bypass.
 t=await lab.createTournament({count:2,stations:1,target:4,format:'single'});await lab.rpc('fh_review_mode',[t.event.id,true]);t=await lab.start();e=t.event.id;const q=t.matches[0];
 await lab.as(OWNER);await lab.rpc('fh_referee_assign',[e,1,r1,null]);await lab.as(r1);await pt(q,0,'spin','a');await pt(q,1,'xtreme','a');await assert.rejects(final(q,2,4,0));await assert.rejects(lab.rpc('fh_referee_propose_current',[q.id,1]));assert.equal(await lab.rpc('fh_referee_propose_current',[q.id,2]),1);assert.deepEqual((await snap()).review_pending,[q.id]);await assert.rejects(pt(q,2,'minus','a'));
 await lab.as(q.a);await lab.rpc('fh_review_respond',[q.id,1,'confirm','']);await lab.as(q.b);await lab.rpc('fh_review_respond',[q.id,1,'confirm','']);await lab.as(r1);await lab.rpc('fh_review_finalize',[q.id,1,false,'']);assert.equal((await snap()).matches[0].status,'done');assert.equal((await lab.rpc('fh_referee_finish_stats',[e]))[0].total,2);
 // Same station assignment for official PLAKORO rooms.
 t=await lab.createTournament({count:4,stations:2,target:1,format:'single',rule:'bo1',sport:'PLAKORO寶可骰'});t=await lab.start();e=t.event.id;
 await lab.as(OWNER);await lab.rpc('fh_referee_assign',[e,1,r1,null]);await lab.rpc('fh_referee_assign',[e,2,r2,null]);await lab.as(r1);await assert.rejects(lab.rpc('fh_event_duel_launch',[t.matches.find(x=>x.station===2).id,false]));await assert.rejects(pt(t.matches.find(x=>x.station===1),0,'plus','a'));
 console.log('V2.62.7 DB：重複升級、場地分配與跨館拒絕、逐分版本／去重／重設／撤銷、完賽後同台自動叫號、可信 FINISH 統計、雙方確認及正式寶可骰隔離全部通過。');
}finally{await db.close()}
