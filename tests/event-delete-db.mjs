import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql'];
const sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const db=new PGlite(),lab=new TestLab(db);
const root=()=>db.exec('reset role');
const q=(s,p=[])=>lab.rows(s,p);
const count=async(s,p=[])=>Number((await q(s,p))[0].n);
const cfg={count:4,stations:2,format:'single',target:4,groups:1,swiss:3};
const del=(id,n='BOT 測試賽',reason='測試錯誤')=>lab.rpc('fh_delete_event',[id,n,reason]);
try{
 await lab.init(files.map(sql).join('\n'));await root();await db.exec(sql('upgrade-v2271.sql'));
 let t=await lab.createTournament(cfg);t=await lab.auto(true);const id=t.event.id,store=t.event.store_id,match=t.matches[0].id;
 await lab.as(BOT(1));await assert.rejects(del(id));await root();
 const otherStore=(await q("insert into public.stores(name,region) values('其他店','台北') returning id"))[0].id;
 await q("insert into public.staff(user_id,store_id,role) values($1,$2,'manager'),($3,$4,'referee'),($5,$4,'manager')",[BOT(1),otherStore,BOT(2),store,BOT(3)]);
 await lab.as(BOT(1));await assert.rejects(del(id));await lab.as(BOT(2));await assert.rejects(del(id));await lab.as(null);await assert.rejects(del(id));
 await lab.as(BOT(3));await assert.rejects(del(id,'wrong'));await assert.rejects(del(id,'BOT 測試賽',''));assert.equal(await count('select count(*) n from public.fh_event_deletion_audit'),0);
 let remain=await lab.createTournament(cfg);const keep=remain.event.id;
 await lab.as(BOT(3));let result=await del(id);assert.equal(result.entries,4);assert.equal(result.matches,3);await root();
 for(const [table,col,v] of [['events','id',id],['entries','event_id',id],['matches','event_id',id],['score_audit','match_id',match]])assert.equal(await count('select count(*) n from public.'+table+' where '+col+'=$1',[v]),0);
 assert.equal(await count('select count(*) n from public.events where id=$1',[keep]),1);
 assert.equal(await count('select count(*) n from public.profiles where id=$1',[BOT(1)]),1);
 assert.equal(await count('select count(*) n from public.fh_season_games where game_id=$1',[match]),0);
 await lab.as(BOT(1));assert.equal(await count('select count(*) n from public.fh_event_deletion_audit'),0);await lab.as(BOT(3));assert.equal(await count('select count(*) n from public.fh_event_deletion_audit'),1);await assert.rejects(del(id));
 // official and superseded rooms, not an independent friendly room
 const independent=(await lab.createDuel(false)).id;const former=(await lab.createDuel(true)).id;const official=(await lab.createDuel(false)).id;await lab.autoDuel(true);
 await root();
 const eid=(await q("insert into public.events(store_id,name,starts_at,format,capacity,stations,sport,score_rule,target_score,status) values($1,'正式測試',now(),'single',2,1,'PLAKORO寶可骰','bo1',1,'running') returning id",[store]))[0].id;
 await q('insert into public.entries(event_id,player_id,checked_in,seed) values($1,$2,true,1),($1,$3,true,2)',[eid,BOT(1),BOT(2)]);
 const mid=(await q('insert into public.matches(event_id,round,position,station,a,b) values($1,1,1,1,$2,$3) returning id',[eid,BOT(1),BOT(2)]))[0].id;
 await q('insert into public.fh_event_duels(match_id,room_id,active,created_by) values($1,$2,false,$4),($1,$3,true,$4)',[mid,former,official,OWNER]);
 await lab.as(OWNER);const state=await lab.rpc('fh_event_duel_status',[mid]);await lab.rpc('fh_event_duel_confirm',[mid,state.revision]);
 await root();assert.ok(await count('select count(*) n from public.duel_battle_actions where room_id=$1',[official])>0);
 result=await (async()=>{await lab.as(BOT(3));return del(eid,'正式測試')})();assert.equal(result.rooms,2);await root();
 for(const table of ['duel_rooms','duel_battles','duel_battle_actions','duel_room_rosters','duel_room_bans','fh_event_duels','duel_review_snapshots','duel_review_audit','duel_spectator_shares']){
 const col=table==='duel_rooms'?'id':'room_id';assert.equal(await count('select count(*) n from public.'+table+' where '+col+'=any($1::uuid[])',[[former,official]]),0)
 }
 assert.equal(await count('select count(*) n from public.duel_rooms where id=$1',[independent]),1);
 // Multiplay scores and team snapshots cascade, not team identity.
 const mult=(await q("insert into public.events(store_id,name,starts_at,format,capacity,participant_mode,stations,score_rule,target_score,status) values($1,'多人',now(),'heats',4,'multi',1,'points',4,'running') returning id",[store]))[0].id;
 const heat=(await q('insert into public.heats(event_id,round,position,station,advance_count) values($1,1,1,1,1) returning id',[mult]))[0].id;
 await q('insert into public.heat_entries(heat_id,player_id,score) values($1,$2,3)',[heat,BOT(1)]);await lab.as(OWNER);await del(mult,'多人');await root();assert.equal(await count('select count(*) n from public.heat_entries where heat_id=$1',[heat]),0);
 // Team snapshots cascade without removing the actual team.
 const team=(await q("insert into public.teams(name,owner_id) values('測試戰隊',$1) returning id",[BOT(1)]))[0].id;
 const te=(await q("insert into public.events(store_id,name,starts_at,format,capacity,participant_mode,stations) values($1,'團體',now(),'single',2,'team',1) returning id",[store]))[0].id;
 await q('insert into public.entries(event_id,player_id) values($1,$2)',[te,BOT(1)]);
 await q("insert into public.event_teams(event_id,captain_id,team_id,team_name) values($1,$2,$3,'測試戰隊')",[te,BOT(1),team]);
 await q('insert into public.event_team_members(event_id,captain_id,player_id) values($1,$2,$2)',[te,BOT(1)]);
 await lab.as(OWNER);await del(te,'團體');await root();assert.equal(await count('select count(*) n from public.event_teams where event_id=$1',[te]),0);assert.equal(await count('select count(*) n from public.event_team_members where event_id=$1',[te]),0);assert.equal(await count('select count(*) n from public.teams where id=$1',[team]),1);
 // Ended season protection, active season reviews removable after deletion.
 t=await lab.createTournament(cfg);t=await lab.auto(true);await root();
 const sid=(await q("insert into public.fh_seasons(name,sport,starts_at,ends_at,status) values('封存','戰鬥陀螺',now()-interval '1 day',now()+interval '1 day','ended') returning id"))[0].id;
 await lab.as(OWNER);await assert.rejects(del(t.event.id),/已結算/);await root();assert.equal(await count('select count(*) n from public.events where id=$1',[t.event.id]),1);
 await q("update public.fh_seasons set status='active' where id=$1",[sid]);const reviewed=t.matches.find(m=>m.b).id;
 await q("insert into public.fh_competition_reviews(season_id,source,game_id,decision,reason,actor) values($1,'formal',$2,'exclude','測試',$3)",[sid,reviewed,OWNER]);
 await q("insert into public.fh_competition_audit(season_id,source,game_id,decision,reason,actor) values($1,'formal',$2,'exclude','測試',$3)",[sid,reviewed,OWNER]);
 await lab.as(OWNER);await del(t.event.id);await root();assert.equal(await count('select count(*) n from public.fh_competition_reviews where game_id=$1',[reviewed]),0);assert.equal(await count('select count(*) n from public.fh_competition_audit where game_id=$1',[reviewed]),0);
 console.log('V2.27.1：管理員、跨館及裁判拒絕、確認名稱、刪除原因、比分/報名/正式房間/多人比分級聯清除、獨立房間與其他賽事保留、已結算賽季保護、刪除稽核測試通過。')
}finally{await db.close()}
