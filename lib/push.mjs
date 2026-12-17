export const PUSH_KINDS={call:'現場叫號',next_call:'下一場準備',registration:'報名',checkin:'報到',reminder:'開賽提醒',start:'開賽',result:'賽果',advance:'晉級',achievement:'成就',rank:'段位',champion:'冠軍'};
export const validId=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function validPushEndpoint(s){
 if(typeof s!=='string'||s.length>2048||!/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.microsoft\.com)\//i.test(s)||/[\s#\\]/.test(s))return false;
 try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.pathname!=='/'}catch{return false}
}
export function pushHref(id){return validId(id)?'/player?view=live&event='+id:'/player?view=notifications'}
export function keyBytes(key){return Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(key.length/4)*4,'=')),c=>c.charCodeAt(0))}
