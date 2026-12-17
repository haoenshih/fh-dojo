export const REQUEST_LABELS={pending:'待人工審核',approved:'已通過',rejected:'未通過',cancelled:'已取消'};
export function membershipStatus(until,now=Date.now()){
 if(!until)return {key:'free',label:'免費會員',days:0};
 const t=Date.parse(until),remaining=t-now;
 if(!Number.isFinite(t)||remaining<=0)return {key:'expired',label:'付費會員已到期',days:0};
 return {key:'premium',label:'付費會員',days:Math.ceil(remaining/86400000)};
}
export function membershipDate(value){return value?new Date(value).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—'}
export function membershipDateInput(value){const t=Date.parse(value);return Number.isFinite(t)?new Date(t+28800000).toISOString().slice(0,10):''}
export function memberStats(profiles,memberships,now=Date.now()){
 const map=new Map(memberships.map(m=>[m.player_id,m.premium_until]));
 return profiles.reduce((a,p)=>{a[membershipStatus(map.get(p.id),now).key]++;return a},{free:0,expired:0,premium:0});
}
export const hasPending=requests=>requests.some(r=>r.status==='pending');
export function planPayload(values){
 const name=String(values.name||'').trim(),days=Number(values.days),price_ntd=Number(values.price_ntd);
 if(!name||name.length>60||!Number.isInteger(days)||days<1||days>3660||!Number.isInteger(price_ntd)||price_ntd<1||price_ntd>1000000)throw Error('請輸入有效名稱、天數及新台幣整數金額');
 const instructions=String(values.instructions||'').trim();if(instructions.length>500)throw Error('付款說明最多 500 字');return {name,days,price_ntd,active:!!values.active,instructions};
}
