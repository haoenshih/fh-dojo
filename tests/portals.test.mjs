import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staffAccess,scopedStores} from '../lib/staff.mjs';
import {portalAllowed,portalGroups,portalTab,portalGroup,scoreScope,publicEventHref} from '../lib/portals.mjs';
const role=(role,store_id='A',user_id='me')=>({role,store_id,user_id});
const access=(...rows)=>staffAccess(rows,'me');
const tabs=(portal,a)=>portalGroups(portal,a).flatMap(g=>g.items.map(([id])=>id));
test('玩家首頁只顯示五個整合功能，不顯示管理員和裁判',()=>{
 for(const a of [access(),access(role('owner'))]){
  assert.deepEqual(portalGroups('player',a).map(g=>g.id),['competition','duel','shop','social','account']);
  assert.deepEqual(tabs('player',a),['events','live','rank','seasonRank','duel','shop','teams','friends','dojoGlory','profile','notifications','pushSettings','resultReview','playerCard']);
  assert.equal(portalTab('player','memberAdmin',a),'events');
 }
 assert.equal(portalAllowed('admin',access()),false);
 assert.equal(portalAllowed('dojo',access(role('owner','A','other'))),false);
});
test('平台管理員與道館工作台分離，只有 owner 可進入平台管理',()=>{
 const a=access(role('owner'));
 assert.equal(portalAllowed('admin',a),true);
 assert.equal(portalAllowed('dojo',a),true);
 assert.equal(portalAllowed('admin',access(role('manager'))),false);
 assert.equal(portalTab('admin','referee',a),'platformHome');
 assert.equal(portalTab('dojo','catalogAdmin',a),'dojoHome');
 assert.equal(portalGroup('admin','platformStaff',a).id,'stores');
});
test('裁判僅有總覽及裁判，不能進入建立賽事或道館設定',()=>{
 const a=access(role('referee'));
 assert.equal(portalAllowed('dojo',a),true);
 assert.deepEqual(tabs('dojo',a),['dojoHome','referee','broadcast','duelReview','scoreReview','cardLookup','dojoLeagueDesk','teamLeagueDesk']);
 for(const t of ['staff','createEvent','eventOps','storeSettings','dojoGloryManage','dojoAnnouncements'])assert.equal(portalTab('dojo',t,a),'dojoHome');
});
test('混合職務依功能切換授權道館範圍',()=>{
 const a=access(role('manager','A'),role('referee','B'));
 const stores=['A','B','C'].map(id=>({id}));
 assert.ok(tabs('dojo',a).includes('eventOps'));
 assert.ok(tabs('dojo',a).includes('referee'));
 for(const tab of ['referee','duelReview','teamLeagueDesk','eventOps','createEvent','staff','storeSettings']){
  assert.deepEqual(scopedStores(stores,a,scoreScope(tab)?'referee':'admin').map(s=>s.id),scoreScope(tab)?['A','B']:['A']);
 }
});
test('道館公開賽況轉到玩家獨立入口，保留賽事與道館',()=>{
 const u=new URL(publicEventHref({id:'abc',store_id:'A'},'四驅車'),'https://example.org');
 assert.equal(u.pathname,'/player');assert.equal(u.searchParams.get('view'),'live');assert.equal(u.searchParams.get('event'),'abc');assert.equal(u.searchParams.get('store'),'A');assert.equal(u.searchParams.get('sport'),'四驅車');
});
test('榮耀管理僅平台 owner 可進入，玩家可看獨立賽季排名',()=>{
 const owner=access(role('owner')),manager=access(role('manager'));
 for(const t of ['seasonAdmin','competitionAdmin','achievementAdmin','rewardAdmin','rewardGrants','dojoRules']){
 assert.equal(portalTab('admin',t,owner),t);assert.equal(portalTab('admin',t,manager),'platformHome');assert.equal(portalTab('player',t,owner),'events');}
 assert.equal(portalTab('player','seasonRank',access()),'seasonRank');
});
test('測試中心僅在平台管理員總覽內，其他入口不可切換',()=>{
 const owner=access(role('owner')),manager=access(role('manager')),referee=access(role('referee'));
 assert.equal(portalTab('admin','testLab',owner),'testLab');
 assert.equal(portalGroup('admin','testLab',owner).id,'overview');
 for(const a of [manager,referee,access()])assert.equal(portalTab('admin','testLab',a),'platformHome');
 assert.equal(portalTab('player','testLab',owner),'events');assert.equal(portalTab('dojo','testLab',owner),'dojoHome');
});
test('通知設定屬於個人區，推播管理僅平台 owner',()=>{
 const owner=access(role('owner')),manager=access(role('manager'));
 assert.equal(portalGroup('player','pushSettings',access()).id,'account');
 assert.equal(portalTab('admin','pushAdmin',owner),'pushAdmin');
 assert.equal(portalTab('admin','pushAdmin',manager),'platformHome');
 assert.equal(portalTab('player','pushAdmin',owner),'events');
});

test('商城合併單一入口，貨幣與商品管理僅平台管理員',()=>{assert.equal(portalGroup('player','shop',access()).id,'shop');for(const t of ['shopAdmin','coinAdmin']){assert.equal(portalTab('admin',t,access(role('owner'))),t);assert.equal(portalTab('player',t,access(role('owner'))),'events')}});
