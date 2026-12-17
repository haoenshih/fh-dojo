// Push only: never intercept navigations or cache application assets.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
const safeUrl=value=>typeof value==='string'&&/^\/player\?view=(notifications|live&event=[0-9a-f-]{36})$/i.test(value)?value:'/player?view=notifications';
self.addEventListener('push',event=>{
 let d={};try{d=event.data?.json()||{}}catch{}
 event.waitUntil(self.registration.showNotification(String(d.title||'FH 道館賽').slice(0,80),{body:String(d.body||'你有新的賽事通知。').slice(0,220),icon:'/fh-icon-192.png',badge:'/fh-icon-192.png',tag:'fh-'+String(d.id||'notice').slice(0,64),data:{url:safeUrl(d.url)}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=new URL(safeUrl(event.notification.data?.url),self.location.origin).href;
 event.waitUntil((async()=>{const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});const tab=tabs.find(c=>c.url.startsWith(self.location.origin+'/player'));if(tab){await tab.navigate(target);await tab.focus()}else await self.clients.openWindow(target)})());
});
