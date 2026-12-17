import {qrMatrix} from './duel-rooms.mjs';
export const CLUB_SPORTS=['戰鬥陀螺','PLAKORO寶可骰'];
export const CLUB_MODES={fixed:'固定配對・勝場制',aggregate:'團體累計總分',gauntlet:'車輪戰・勝者留場',homeaway:'主客場雙回合'};
export const CLUB_TITLES={leader:'道館長',deputy:'副道館長',chief:'首席選手',member:'正式成員',trainee:'見習成員'};
export const CLUB_STATUS={pending:'等待對方接受',accepted:'已接受／計分中',review:'待雙方確認',finished:'正式完賽',cancelled:'已取消'};
export const CLUB_ACTIVITY={practice:'練習活動',exchange:'交流活動',announcement:'道館活動',other:'其他',event:'正式賽事',battle:'道館對抗賽'};
export const CLUB_METRICS={xp:'經驗值',level:'等級',wins:'正式勝場',champions:'正式冠軍',hosted:'主辦正式賽',big_hosted:'32 人以上實際報到賽事',members:'現役成員',battle_wins:'道館對抗勝利',battle_streak:'歷史最長對抗連勝',battle_points:'道館對抗積分'};
export const CLUB_RARITIES={bronze:'青銅',silver:'白銀',gold:'黃金',platinum:'白金',diamond:'鑽石',legend:'傳說'};
export const CLUB_ANIMATIONS={none:'靜態',shine:'流光',pulse:'呼吸光',float:'浮動',spark:'星光'};
export const CLUB_EMBLEMS={shield:'盾',crown:'冠',flame:'炎',star:'星',wing:'翼',diamond:'鑽'};
export const isUUID=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export const dojoUrl=(id,origin)=>{if(!isUUID(id))throw Error('道館識別碼無效');const u=new URL('/club',origin);u.searchParams.set('dojo',id);return u.href};
export const dojoQR=(id,origin)=>qrMatrix(dojoUrl(id,origin));
export const twLocal=value=>value?new Date(new Date(value).getTime()+28800000).toISOString().slice(0,16):'';
export const twISO=value=>{if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value||''))throw Error('請輸入有效台灣時間');const d=new Date(value+':00+08:00');if(!Number.isFinite(d.getTime())||twLocal(d)!==value)throw Error('請輸入有效台灣時間');return d.toISOString()};
export const dayKey=value=>twLocal(value).slice(0,10);
export const todayTW=()=>dayKey(new Date().toISOString());
export function monthShift(month,delta=0){const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,7)}
export function monthInfo(month){
 const [y,m]=month.split('-').map(Number),first=new Date(Date.UTC(y,m-1,1)),last=new Date(Date.UTC(y,m,0)),end=monthShift(month,1)+'-01';
 return {days:Array.from({length:last.getUTCDate()},(_,i)=>month+'-'+String(i+1).padStart(2,'0')),offset:first.getUTCDay(),from:twISO(month+'-01T00:00'),to:twISO(end+'T00:00')};
}
export function activityOnDay(row,day){const a=Date.parse(row.starts_at),b=Date.parse(row.ends_at);const lo=Date.parse(day+'T00:00:00+08:00');return a<lo+86400000&&b>lo}
export const localTime=s=>twLocal(s).replace('T',' ');
export function levelTier(level){return ['bronze','silver','gold','platinum','diamond','legend'][Math.max(0,Math.min(5,Math.floor((Math.max(1,Number(level)||1))/10)))]}
export function xpProgress(stat){const xp=Math.max(0,Number(stat?.xp)||0),max=Math.max(1,Number(stat?.xp_per_level)||1000);return {xp,max,level:1+Math.floor(xp/max),progress:xp%max}}
export function eligibleDelegates(rows,sport){return rows.filter(x=>sport===CLUB_SPORTS[0]?x.blade_rep:x.dice_rep)}
export function validRoster(players,size,eligible){return players.length===size&&players.every(p=>p&&eligible.some(m=>m.player_id===p))&&new Set(players).size===size}
export function validBattleScore(a,b,target,sport){if(String(a).trim()===''||String(b).trim()==='')return false;a=Number(a);b=Number(b);target=Number(target);return Number.isInteger(a)&&Number.isInteger(b)&&Number.isInteger(target)&&target>=1&&a>=0&&b>=0&&Math.min(a,b)<target&&Math.max(a,b)>=target&&Math.max(a,b)<=(sport===CLUB_SPORTS[0]?target+2:target)}
export const nameAt=(roster,side,pos)=>roster?.find(r=>r.side===side&&r.position===pos)?.player_name||'待定';
