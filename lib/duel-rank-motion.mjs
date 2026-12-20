import {TIERS,tierFor} from './duel-ratings.mjs';
export const RANK_MOTION_PREF='fh-rank-motion-enabled-v1';
export const rankMemoryKey=uid=>'fh-rank-motion-seen-v1:'+uid;
export function rankSnapshot(mine,startsAt){
 if(!mine||!startsAt||typeof startsAt!=='string')return null;
 const points=Number(mine.points),games=Number(mine.games),streak=Number(mine.current_streak);
 if(![points,games,streak].every(x=>Number.isSafeInteger(x)&&x>=0))return null;
 return {season:startsAt,points,games,streak,tier:TIERS.some(t=>t.id===mine?.tier)?mine.tier:tierFor(points).id};
}
const valid=s=>s&&typeof s.season==='string'&&[s.points,s.games,s.streak].every(x=>Number.isSafeInteger(x)&&x>=0)&&TIERS.some(t=>t.id===s.tier);
export function rankChange(before,after){
 if(!valid(before)||!valid(after)||before.season!==after.season)return null;
 const delta=after.points-before.points,step=TIERS.findIndex(x=>x.id===after.tier)-TIERS.findIndex(x=>x.id===before.tier);
 if(!delta&&before.games===after.games&&before.streak===after.streak)return null;
 const changedGames=after.games-before.games,adjusted=changedGames<=0;
 const streak=!adjusted&&after.streak>=3&&after.streak>before.streak?after.streak:0;
 const kind=adjusted?'adjustment':step>0?'promotion':step<0?'demotion':delta>0?'gain':delta<0?'loss':streak?'streak':'settled';
 return {kind,delta,from:before.tier,to:after.tier,points:after.points,previous:before.points,games:changedGames,streak};
}
export function rankPreview(tier,tiers=TIERS){
 const i=tiers.findIndex(x=>x.id===tier);if(i<0)return null;
 return {kind:'preview',delta:20,from:tiers[Math.max(0,i-1)].id,to:tier,points:Math.max(1000,tiers[i].minimum),previous:Math.max(1000,tiers[i].minimum)-20,games:0,streak:i>=4?5:0,demo:true};
}
export const motionLabel={promotion:'段位晉升',demotion:'段位調整',gain:'積分增加',loss:'積分扣除',streak:'連勝紀錄',settled:'戰績已同步',adjustment:'積分重新結算',preview:'段位動畫預覽'};
// Local acknowledgement only, never sent to database. Per account, per browser.
const fallback=new Map();
export function acknowledgeRank(storage,uid,snapshot){
 if(!uid||!valid(snapshot))return null;
 const key=rankMemoryKey(uid);let before=fallback.get(key);
 try{const raw=storage?.getItem(key);if(raw!==null&&raw!==undefined)before=JSON.parse(raw)}catch{}
 const cue=rankChange(before,snapshot);fallback.set(key,snapshot);
 try{storage?.setItem(key,JSON.stringify(snapshot))}catch{}
 return cue;
}
