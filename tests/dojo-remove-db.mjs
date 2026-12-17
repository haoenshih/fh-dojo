import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';import {TestLab,BOT,OWNER} from '../lib/test-lab-engine.mjs';
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql'];
const sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8'),db=new PGlite(),lab=new TestLab(db);
const cfg={count:4,stations:2,format:'single',target:4,groups:1,swiss:3};
try{
 await lab.init(files.map(sql).join('\n'));await db.exec(sql('upgrade-v2272.sql'));
 let t=await lab.createTournament(cfg),id=t.event.id,store=t.event.store_id;
 const status=(active,name='測試道館')=>lab.rpc('fh_set_dojo_active',[store,active,name,'測試原因']);
 const del=id=>lab.rpc('fh_delete_open_event',[id,'BOT 測試賽','誤建']);
 await db.exec('reset role');await lab.rows("insert into public.staff(user_id,store_id,role) values($1,$2,'manager'),($3,$2,'referee')",[BOT(1),store,BOT(2)]);
 await lab.as(BOT(1));await assert.rejects(status(false),/平台管理員/);await assert.rejects(lab.rows('update public.stores set active=false where id=$1',[store]));await lab.as(BOT(2));await assert.rejects(del(id));await lab.as(BOT(3));await assert.rejects(del(id));await lab.as(OWNER);await assert.rejects(status(false),/未開始/);await lab.as(BOT(1));await del(id);assert.equal((await lab.rows('select * from public.events where id=$1',[id])).length,0);
 t=await lab.createTournament(cfg);id=t.event.id;await lab.start();await lab.as(OWNER);await assert.rejects(del(id),/已開始/);await assert.rejects(status(false),/進行中/);
 t=await lab.auto(true);assert.equal(t.event.status,'finished');await assert.rejects(status(false,'wrong'));await status(false);
 await lab.as(BOT(1));assert.equal(await lab.rpc('can_manage',[store]),false);await lab.as(BOT(2));assert.equal(await lab.rpc('can_score',[store]),false);await lab.as(null);assert.equal((await lab.rows('select name from public.stores where id=$1',[store]))[0].name,'測試道館');
 assert.equal((await lab.rows('select * from public.matches where event_id=$1',[id])).length,3);
 await lab.as(OWNER);await assert.rejects(lab.rows("insert into public.events(store_id,name,starts_at,format,capacity) values($1,'禁止',now(),'single',2)",[store]),/已移除/);
 await db.exec('reset role');await assert.rejects(lab.rows("insert into public.duel_rooms(code,player_a,review_store_id) values('ABCDEF123456',$1,$2)",[BOT(1),store]),/已移除/);
 await lab.as(OWNER);await status(true);assert.equal((await lab.rows('select active from public.stores where id=$1',[store]))[0].active,true);assert.equal((await lab.rows('select * from public.fh_dojo_status_audit')).length,2);await lab.createTournament(cfg);
 console.log('V2.27.2：僅平台管理員移除/恢復、未開始快速刪除、進行中阻擋、直接修改拒絕、歷史賽果保存、停用道館新賽事及裁判指派拒絕，恢復正常通過。')
}finally{await db.close()}
