export const INCIDENT_CATEGORIES={score:'比分異常',equipment:'器材／場地',absence:'出席／棄權',rules:'規則爭議',other:'其他異常'};
export const validScore=(v,limit=1000000000)=>String(v??'').trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=limit;
export function matchResultValid(e,a,b){
 const hi=Math.max(Number(a),Number(b)),lo=Math.min(Number(a),Number(b)),target=Number(e.target_score);
 if(!validScore(a)||!validScore(b)||hi===lo)return false;
 if(e.score_rule==='points')return lo<target&&hi>=target&&hi<=target+3;
 if(['bo1','bo3','bo5'].includes(e.score_rule))return hi===target&&lo<target;
 return e.score_rule==='custom';
}
export function heatResultValid(scores){return scores.length>0&&scores.every(s=>validScore(s.score))&&new Set(scores.map(s=>Number(s.score))).size===scores.length}
export const draftConflict=(draft,row)=>!!draft?.dirty&&Number(draft.revision)!==Number(row?.referee_revision);
export const rowId=i=>i.match_id||i.heat_id;
export const isHeld=(incidents,id)=>incidents.some(i=>rowId(i)===id&&i.held&&!i.closed_at);
