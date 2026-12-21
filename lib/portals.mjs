export const PORTALS={
 player:{label:'玩家大廳',path:'/player',accent:'#c8ff38',groups:[
  {id:'competition',label:'主頁',icon:'▦',items:[['events','主頁'],['live','即時賽況'],['rank','競技排行榜'],['seasonRank','賽季排行榜']]},
  {id:'duel',label:'決鬥',icon:'⚔',items:[['duel','決鬥中心']]},
  {id:'shop',label:'商城',icon:'▣',items:[['shop','商城']]},
  {id:'social',label:'社群',icon:'◈',items:[['teams','戰隊'],['friends','好友'],['dojoGlory','道館榮耀']]},
  {id:'account',label:'個人',icon:'◉',items:[['profile','個人'],['notifications','通知中心'],['pushSettings','通知設定'],['resultReview','賽果確認'],['playerCard','選手證']]}]},
 dojo:{label:'道館工作台',path:'/dojo',accent:'#65caff',groups:[
  {id:'overview',label:'總覽',icon:'▦',items:[['dojoHome','道館總覽']]},
  {id:'events',label:'賽務',icon:'▤',items:[['eventOps','賽務管理','manage'],['createEvent','建立賽事','manage'],['dojoAnnouncements','公告與提醒','manage']]},
  {id:'judging',label:'裁判',icon:'✓',items:[['referee','專業裁判控制台','score'],['broadcast','專業轉播','score'],['duelReview','決鬥裁判','score'],['scoreReview','賽果審查','score'],['cardLookup','選手證查驗','score'],['dojoLeagueDesk','道館對抗賽','score'],['teamLeagueDesk','戰隊對抗裁判台','score']]},
  {id:'settings',label:'設定',icon:'⚙',items:[['storeSettings','道館資料','manage'],['dojoGloryManage','道館主頁','manage'],['staff','人員權限','manage']]}]},
 admin:{label:'平台管理中心',path:'/admin',accent:'#c9a7ff',groups:[
  {id:'overview',label:'總覽',icon:'▦',items:[['platformHome','平台總覽'],['testLab','賽事模擬測試'],['platformAnnouncements','平台公告'],['pushAdmin','推播設定'],['operations','營運監控中心']]},
  {id:'stores',label:'道館',icon:'▤',items:[['platformStores','道館管理'],['dojoGloryManage','道館主頁'],['dojoLeagueDesk','道館對抗賽'],['teamLeagueDesk','戰隊對抗裁判台'],['platformStaff','跨店人員權限']]},
  {id:'catalog',label:'角色',icon:'⚔',items:[['catalogAdmin','角色與技能管理']]},
  {id:'membership',label:'會員',icon:'★',items:[['memberAdmin','會員管理']]},
  {id:'commerce',label:'商城',icon:'▣',items:[['shopAdmin','商城商品管理'],['coinAdmin','FH Coin 獲取設定']]},
  {id:'glory',label:'榮耀',icon:'✦',items:[['pointAdmin','積分與段位設定'],['seasonAdmin','賽季管理'],['competitionAdmin','競技規則與審查'],['achievementAdmin','成就管理'],['rewardAdmin','徽章與頭像'],['rewardGrants','獎勵發放'],['dojoRules','道館榮耀規則']]}]}
};
export const DEFAULT_TAB={player:'events',dojo:'dojoHome',admin:'platformHome'};
export const portalAllowed=(portal,access)=>portal==='player'||(portal==='dojo'&&!!access?.canReferee)||(portal==='admin'&&!!access?.owner);
export function portalGroups(portal,access){
 if(!portalAllowed(portal,access))return [];
 return (PORTALS[portal]?.groups||[]).map(g=>({...g,items:g.items.filter(([, ,require])=>!require||(require==='manage'?access.canAdmin:access.canReferee))})).filter(g=>g.items.length);
}
export function portalTab(portal,requested,access){
 if(portal==='player'&&requested==='member')return 'profile';
 const groups=portalGroups(portal,access);return groups.some(g=>g.items.some(([id])=>id===requested))?requested:DEFAULT_TAB[portal]||'events';
}
export function portalGroup(portal,tab,access){return portalGroups(portal,access).find(g=>g.items.some(([id])=>id===tab))||portalGroups(portal,access)[0]}
export const scoreScope=tab=>['dojoHome','broadcast','referee','duelReview','scoreReview','cardLookup','dojoLeagueDesk','teamLeagueDesk'].includes(tab);
export const storeScope=tab=>['dojoHome','eventOps','createEvent','broadcast','referee','duelReview','scoreReview','cardLookup','storeSettings','dojoGloryManage','dojoLeagueDesk','teamLeagueDesk','staff','dojoAnnouncements','platformStores','platformStaff'].includes(tab);
export function publicEventHref(e,sport='all'){
 const q=new URLSearchParams({view:'live',event:e.id,store:e.store_id});if(sport!=='all')q.set('sport',sport);return '/player?'+q.toString();
}
export function portalUrl(current,portal,tab,sport='all'){
 const u=new URL(current);u.searchParams.set('view',tab);if(portal==='player'&&sport!=='all')u.searchParams.set('sport',sport);else u.searchParams.delete('sport');
 return u;
}
