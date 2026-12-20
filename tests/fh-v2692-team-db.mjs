import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {sportRanking} from '../lib/catalog.mjs';
import {TestLab,BOT,OWNER,sampleCatalog} from '../lib/test-lab-engine.mjs';
const STORE='00000000-0000-4000-8000-000000000002';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const req=n=>'26270000-0000-4000-8000-'+String(n).padStart(12,'0'),json=x=>JSON.stringify(x);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql','upgrade-v262.sql','upgrade-v2622.sql','upgrade-v2623.sql','upgrade-v2627.sql','upgrade-v2629.sql','upgrade-v2630.sql','upgrade-v2631.sql','upgrade-v269.sql','upgrade-v2692.sql'])await db.exec(sql(f));


 await lab.as(OWNER);const rule=await lab.rpc('fh_point_admin',[]);await lab.rpc('fh_point_save',[json({...rule.rule,team_win:37,team_loss:13,team_win_xp:200,team_loss_xp:30}),rule.versions[0].id]);await lab.bots(16);await db.exec('reset role');
 const ta=req(201),tb=req(202);
 await db.query("insert into public.teams(id,owner_id,name) values($1,$2,'A team'),($3,$4,'B team')",[ta,BOT(1),tb,BOT(8)]);
 for(let i=2;i<=7;i++)await db.query("insert into public.team_requests(team_id,player_id,status) values($1,$2,'accepted')",[ta,BOT(i)]);
 for(let i=9;i<=14;i++)await db.query("insert into public.team_requests(team_id,player_id,status) values($1,$2,'accepted')",[tb,BOT(i)]);
 const roster=(start,n)=>Array.from({length:n},(_,i)=>BOT(start+i));
 await lab.as(BOT(1));await lab.rpc('fh_team_role',[ta,BOT(2),'vice',true]);
 await lab.as(BOT(2));await lab.rpc('fh_team_identity_save',[ta,'ice','crown','hello',null,null]);
 await lab.as(BOT(2));await lab.rpc('fh_team_equip_title',[ta,'found']);assert.equal((await lab.rpc('fh_team_detail',[ta])).identity.equipped_title,'found');await assert.rejects(lab.rpc('fh_team_equip_title',[ta,'level50']));
 await lab.as(BOT(3));await assert.rejects(lab.rpc('fh_team_challenge',[ta,tb,STORE,'fixed',3,'戰鬥陀螺']));
 await lab.as(BOT(1));let bid=await lab.rpc('fh_team_challenge',[ta,tb,STORE,'fixed',3,'戰鬥陀螺']);
 await assert.rejects(lab.rpc('fh_team_challenge_action',[bid,'accept','']));
 await lab.as(BOT(8));await lab.rpc('fh_team_challenge_action',[bid,'accept','']);
 await lab.as(BOT(1));await lab.rpc('fh_team_lock_lineup',[bid,'a',roster(1,3)]);
 assert.equal((await lab.rpc('fh_team_battle_state',[bid])).lineups.length,1);
 await lab.as(null);assert.equal((await lab.rpc('fh_team_battle_state',[bid])).lineups.length,0);
 await lab.as(BOT(8));assert.equal((await lab.rpc('fh_team_battle_state',[bid])).lineups.length,0);
 await assert.rejects(lab.rpc('fh_team_lock_lineup',[bid,'b',[BOT(8),BOT(9),BOT(1)]]));
 await lab.rpc('fh_team_lock_lineup',[bid,'b',roster(8,3)]);
 assert.equal((await lab.rpc('fh_team_battle_state',[bid])).lineups.length,2);
 await assert.rejects(lab.rpc('fh_team_score',[bid,1,4,1]));
 await lab.as(OWNER);await assert.rejects(lab.rpc('fh_team_score',[bid,1,3,0]));
 await lab.rpc('fh_team_score',[bid,1,4,2]);await assert.rejects(lab.rpc('fh_team_score',[bid,1,4,2]));
 await lab.rpc('fh_team_score',[bid,2,4,0]);
 let state=await lab.rpc('fh_team_battle_state',[bid]);assert.equal(state.battle.status,'finished');assert.equal(state.battle.rated,true);
 await lab.as(BOT(1));await lab.rpc('fh_team_equip_title',[ta,'first_win']);assert.equal((await lab.rpc('fh_team_detail',[ta])).identity.equipped_title,'first_win');
 let board=await lab.rpc('fh_team_board',[]);assert.equal(Number(board[0].points),37);assert.equal(Number(board[0].xp),200);await lab.as(OWNER);const v=await lab.rpc('fh_point_admin',[]);await lab.rpc('fh_point_save',[json({...v.rule,team_win:99}),v.versions[0].id]);assert.equal(Number((await lab.rpc('fh_team_board',[]))[0].points),37);assert.equal((await lab.rpc('fh_team_detail',[ta])).achievements.first_win,true);
 async function start(mode,size,sport,arrA=roster(1,size),arrB=roster(8,size)){
 await lab.as(BOT(1));const id=await lab.rpc('fh_team_challenge',[ta,tb,STORE,mode,size,sport]);await lab.as(BOT(8));await lab.rpc('fh_team_challenge_action',[id,'accept','']);await lab.as(BOT(1));await lab.rpc('fh_team_lock_lineup',[id,'a',arrA]);await lab.as(BOT(8));await lab.rpc('fh_team_lock_lineup',[id,'b',arrB]);await lab.as(OWNER);return id;
 }
 bid=await start('wheel',3,'戰鬥陀螺');for(let i=1;i<=3;i++)await lab.rpc('fh_team_score',[bid,i,4,0]);state=await lab.rpc('fh_team_battle_state',[bid]);assert.equal(state.games[2].player_a,BOT(1));assert.equal(state.games[2].player_b,BOT(10));assert.equal(state.battle.rated,false);
 bid=await start('captain',5,'PLAKORO寶可骰',[...roster(2,4),BOT(1)],[...roster(9,4),BOT(8)]);for(let i=1;i<=4;i++)await lab.rpc('fh_team_score',[bid,i,i%2,1-i%2]);state=await lab.rpc('fh_team_battle_state',[bid]);assert.equal(state.games[4].player_a,BOT(1));await lab.rpc('fh_team_score',[bid,5,1,0]);
 bid=await start('mixed',5,'mixed');await lab.rpc('fh_team_score',[bid,1,4,0]);await lab.rpc('fh_team_score',[bid,2,1,0]);await lab.rpc('fh_team_score',[bid,3,4,0]);assert.equal((await lab.rpc('fh_team_battle_state',[bid])).battle.status,'finished');
 bid=await start('fixed',7,'戰鬥陀螺');for(let i=1;i<=4;i++)await lab.rpc('fh_team_score',[bid,i,4,2]);assert.equal((await lab.rpc('fh_team_battle_state',[bid])).battle.status,'finished');
 await db.exec('reset role');assert.equal((await lab.rows('select * from public.fh_event_individual_totals')).length,0);
 await lab.as(BOT(2));await lab.rpc('transition_team_member',[ta,BOT(2),'leave']);assert.ok(!(await lab.rpc('fh_team_detail',[ta])).roles.some(x=>x.player_id===BOT(2)));
 console.log('V2.69 DB：舊版升級、角色權限及退出清除、秘密名單、裁判權限、三人制、車輪戰、隊長決戰、混合賽及同日防刷分通過');
}finally{await db.close()}
