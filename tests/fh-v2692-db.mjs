import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {sportRanking} from '../lib/catalog.mjs';
import {TestLab,BOT,OWNER,sampleCatalog} from '../lib/test-lab-engine.mjs';
const STORE='00000000-0000-4000-8000-000000000002';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const req=n=>'26270000-0000-4000-8000-'+String(n).padStart(12,'0'),json=x=>JSON.stringify(x);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql','upgrade-v262.sql','upgrade-v2622.sql','upgrade-v2623.sql','upgrade-v2627.sql','upgrade-v2629.sql','upgrade-v2630.sql','upgrade-v2631.sql','upgrade-v269.sql','upgrade-v2692.sql','upgrade-v2692.sql'])await db.exec(sql(f));

 await lab.bots(8);
 await lab.as(OWNER);const initial=await lab.rpc('fh_point_admin',[]);const rule={...initial.rule,win_first:5,win_step:4,margin_first:3,margin_step:4,loss_step:5};
 await lab.as(BOT(1));await assert.rejects(lab.rpc('fh_point_save',[json(rule),initial.versions[0].id]));
 await lab.as(OWNER);await lab.rpc('fh_point_save',[json(rule),initial.versions[0].id]);await assert.rejects(lab.rpc('fh_point_save',[json(rule),initial.versions[0].id]));
 assert.equal((await lab.rpc('fh_point_settings',[])).tiers[1],25);
 assert.ok(await lab.rpc('fh_rank_appearance',[[BOT(1)]]));
 let t=await lab.createTournament({count:8,stations:1,target:4,format:'single'});let e=t.event.id;
 // capacity of lab events follows count; allow ninth entrant.
 await db.exec('reset role');await db.query('update public.events set capacity=9 where id=$1',[e]);
 await lab.as(BOT(1));await assert.rejects(lab.rpc('fh_event_bot_add',[e,'無權限']));
 await lab.as(OWNER);let b=await lab.rpc('fh_event_bot_add',[e,'補位測試']);assert.ok(b);
 await lab.rpc('fh_event_bot_remove',[e,b]);assert.equal((await lab.rows('select id from public.profiles where id=$1',[b])).length,0);
 b=await lab.rpc('fh_event_bot_add',[e,'補位測試2']);
 t=await lab.start();assert.equal(t.event.event_point_rule.win_first,5);
 const revision=await lab.rpc('fh_point_admin',[]);await lab.rpc('fh_point_save',[json({...rule,win_first:99}),revision.versions[0].id]);
 let sawBronze=false;
 for(let i=0;i<10&&t.event.status==='running';i++){
  if(t.matches.some(m=>m.group_name==='季軍賽'))sawBronze=true;
  for(const m of t.matches.filter(m=>m.status==='pending'))await lab.rpc('fh_referee_apply',['match',m.id,m.referee_revision,'final',json({a:4,b:2}),req(100+i*30+m.position)]);
  t=await lab.advance();
 }
 assert.equal(t.event.status,'finished');assert.equal(sawBronze,true);assert.ok(t.event.event_rank_awards.filter(a=>a.place===3).length<=1);assert.equal(t.event.event_points_size,9);
 assert.equal((await lab.rows('select id from public.profiles where id=$1',[b])).length,0);
 assert.ok(!t.matches.some(m=>m.a===b||m.b===b));assert.ok(!t.entries.some(x=>x.player_id===b));
 await db.exec('reset role');const totals=await lab.rows('select * from public.fh_event_individual_totals');assert.ok(totals.length>0);
 const rank=sportRanking({events:[t.event],matches:t.matches,profiles:[]},t.event.sport,'all','individual');
 for(const r of rank)assert.equal(Number(totals.find(x=>x.player_id===r.id)?.points),r.points);
 assert.equal((await lab.rows("select * from public.fh_season_games where player_a=$1 or player_b=$1",[b])).length,0);
 assert.equal((await lab.rows("select * from public.fh_event_draws where event_id=$1",[e])).length,0);
 
 await lab.as(OWNER);const v=await lab.rpc('fh_point_admin',[]);await lab.rpc('fh_point_save',[json({...v.rule,duel_win:37,duel_loss:13,duel_tiers:[0,1010,1200,1300,1450,1600,1800,2000]}),v.versions[0].id]);
 await lab.createDuel(false);let duel=await lab.autoDuel(true);assert.equal(duel.battle.phase,'finished');
 await db.exec('reset role');let ledger=await lab.rows('select * from public.duel_rating_ledger where room_id=$1',[lab.room]);assert.equal(ledger.length,2);assert.deepEqual(ledger.map(x=>Number(x.delta)).sort((a,b)=>a-b),[-13,37]);
 assert.equal((await lab.rows('select public.duel_rating_tier(1037) tier'))[0].tier,'silver');
 await lab.as(OWNER);const v2=await lab.rpc('fh_point_admin',[]);await lab.rpc('fh_point_save',[json({...v2.rule,duel_win:9,duel_loss:7}),v2.versions[0].id]);await db.exec('reset role');assert.deepEqual((await lab.rows('select delta from public.duel_rating_ledger where room_id=$1',[lab.room])).map(x=>Number(x.delta)).sort((a,b)=>a-b),[-13,37]);
 console.log('V2.69.2 scoring permissions, event and duel snapshots, JS/SQL agreement and bot lifecycle passed');
}finally{await db.close()}
