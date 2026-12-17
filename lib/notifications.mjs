export const PAGE_SIZE=30;
export const NOTICE_LABELS={registration:'報名',checkin:'報到',reminder:'開賽提醒',start:'開賽',call:'現場叫號',next_call:'下一場準備',push_test:'推播測試',result:'賽果',advance:'賽程',achievement:'成就',rank:'段位',champion:'冠軍',announcement:'公告'};
export const SCOPE_LABELS={all:'全平台',dojo:'道館成員',event:'賽事參賽者'};
export const noticeLabel=n=>n.kind==='announcement'?(SCOPE_LABELS[n.scope]||'')+'公告':NOTICE_LABELS[n.kind]||'通知';
export const noticeTime=t=>Number.isFinite(Date.parse(t))?new Intl.DateTimeFormat('zh-TW',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Taipei'}).format(new Date(t)):'';
export const badgeCount=n=>n>99?'99+':String(Math.max(0,n||0));
export const noticeEventHref=id=>'/player?'+new URLSearchParams({view:'live',event:id}).toString();
