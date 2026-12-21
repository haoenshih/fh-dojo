import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
import {sportRanking} from '../lib/catalog.mjs';
import {TestLab,BOT,OWNER,sampleCatalog} from '../lib/test-lab-engine.mjs';
const STORE='00000000-0000-4000-8000-000000000002';
const db=new PGlite(),lab=new TestLab(db),sql=f=>fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8');
const files=['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql','upgrade-v27.sql','upgrade-v28.sql','upgrade-v29.sql','upgrade-v210.sql','upgrade-v211.sql','upgrade-v213.sql','upgrade-v214.sql','upgrade-v215.sql','upgrade-v216.sql','upgrade-v219.sql','upgrade-v221.sql','upgrade-v223.sql','upgrade-v224.sql','upgrade-v225.sql','upgrade-v226.sql','upgrade-v2271.sql','upgrade-v2272.sql','upgrade-v228.sql','upgrade-v229.sql','upgrade-v230.sql','upgrade-v231.sql','upgrade-v232.sql','upgrade-v233.sql','upgrade-v234.sql','upgrade-v2341.sql','upgrade-v2342.sql','upgrade-v238.sql'];
const req=n=>'26270000-0000-4000-8000-'+String(n).padStart(12,'0'),json=x=>JSON.stringify(x);
try{
 await db.exec('create role service_role');await lab.init(files.map(sql).join('\n'));for(const f of ['upgrade-v241.sql','upgrade-v242.sql','upgrade-v2421.sql','upgrade-v2425.sql','upgrade-v260.sql','upgrade-v262.sql','upgrade-v262.sql','upgrade-v2622.sql','upgrade-v2623.sql','upgrade-v2627.sql','upgrade-v2629.sql','upgrade-v2630.sql','upgrade-v2631.sql','upgrade-v269.sql','upgrade-v2692.sql','upgrade-v2699.sql','upgrade-v2699.sql'])await db.exec(sql(f));


 await lab.bots(8);await lab.as(BOT(1));
 let d=await lab.rpc('fh_shop_view',[null]);assert.equal(d.products.length,30);
 await assert.rejects(lab.rpc('fh_shop_admin',[]));
 await assert.rejects(lab.rpc('fh_shop_adjust',[BOT(1),'fc',100,'無權限',req(1)]));
 await lab.rpc('fh_shop_claim',[null]);await lab.rpc('fh_shop_claim',[null]);
 d=await lab.rpc('fh_shop_view',[null]);assert.equal(d.wallet.fc,10);
 const p=d.products.find(x=>x.scope==='fc');
 await assert.rejects(lab.rpc('fh_shop_buy',[p.id,null]));
 await lab.as(OWNER);const a=await lab.rpc('fh_shop_admin',[]);
 await lab.rpc('fh_shop_rule_save',[json({...a.rule.settings,login:30}),a.rule.revision]);
 await assert.rejects(lab.rpc('fh_shop_rule_save',[json(a.rule.settings),a.rule.revision]));
 await lab.rpc('fh_shop_adjust',[BOT(1),'fc',1000,'測試發放',req(2)]);
 await lab.rpc('fh_shop_adjust',[BOT(1),'fc',1000,'測試發放',req(2)]);
 await assert.rejects(lab.rpc('fh_shop_adjust',[BOT(1),'fc',-2000,'餘額不足',req(3)]));
 await lab.as(BOT(1));await lab.rpc('fh_shop_buy',[p.id,null]);await assert.rejects(lab.rpc('fh_shop_buy',[p.id,null]));
 d=await lab.rpc('fh_shop_view',[null]);assert.equal(d.wallet.fc,1010-p.price);assert.equal(d.products.find(x=>x.id===p.id).owned,true);
 await lab.rpc('fh_equip_reward',[p.reward.kind,p.reward.id]);
 await assert.rejects(lab.rpc('fh_shop_buy',[d.products.find(x=>x.scope==='season').id,null]));
 await assert.rejects(lab.rpc('fh_shop_buy',[d.products.find(x=>x.scope==='team').id,null]));
 await lab.as(BOT(2));d=await lab.rpc('fh_shop_view',[null]);assert.equal(d.wallet.fc,0);assert.equal(d.products.find(x=>x.id===p.id).owned,false);
 await lab.rpc('fh_shop_claim',[null]);assert.equal((await lab.rpc('fh_shop_view',[null])).wallet.fc,30);
 await db.exec('reset role');await db.query("insert into public.teams(id,name,owner_id) values($1,'測試隊',$2)",[req(5),BOT(1)]);
 await lab.as(OWNER);await lab.rpc('fh_shop_adjust',[req(5),'team',200,'戰隊測試發放',req(6)]);
 await lab.as(BOT(1));d=await lab.rpc('fh_shop_view',[req(5)]);assert.equal(d.wallet.team,200);
 const t=d.products.find(x=>x.scope==='team');await lab.rpc('fh_shop_buy',[t.id,req(5)]);await lab.rpc('fh_shop_team_equip',[req(5),t.id]);
 assert.equal((await lab.rpc('fh_team_detail',[req(5)])).identity.shop_decoration,t.decoration);
 await lab.as(BOT(2));assert.equal((await lab.rpc('fh_shop_view',[req(5)])).wallet.team,0);await assert.rejects(lab.rpc('fh_shop_team_equip',[req(5),t.id]));
 await db.exec('reset role');await db.exec('set role anon');await assert.rejects(db.query('select * from public.fh_shop_ledger'));await assert.rejects(db.query('select public.fh_shop_claim(null)'));assert.ok((await db.query('select public.fh_shop_view(null)')).rows.length);
 console.log('V2.69.9 資料庫：商城、貨幣、權限、重複領取、購買裝備與戰隊隔離通過');
}finally{await db.close()}
