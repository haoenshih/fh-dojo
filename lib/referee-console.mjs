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
export const FINISH_TYPES=[{id:'spin',label:'SPIN FINISH',points:1},{id:'over',label:'OVER FINISH',points:2},{id:'burst',label:'BURST FINISH',points:2},{id:'xtreme',label:'XTREME FINISH',points:3}];
export const usesFinishScoring=e=>e?.sport==='戰鬥陀螺'&&e.score_rule==='points'&&e.participant_mode!=='multi';
export function arenaStation(allowed,selected,rows=[]){
 const available=(allowed||[]).map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=16);
 if(available.includes(Number(selected)))return Number(selected);
 return available.find(n=>rows.some(r=>r.status==='pending'&&Number(r.station)===n))??available[0]??null;
}
export const pointAtTarget=(e,r)=>['points','bo1','bo3','bo5'].includes(e?.score_rule)&&Math.max(Number(r?.score_a),Number(r?.score_b))>=Number(e.target_score);
export function arenaCanUndo(row,logs=[]){
 const ordered=logs.filter(l=>l.match_id===row.id).slice().sort((a,b)=>Number(b.revision)-Number(a.revision));
 const last=ordered[0];if(!last||Number(last.revision)!==Number(row.referee_revision)||Number(last.after_a)!==Number(row.score_a)||Number(last.after_b)!==Number(row.score_b))return false;
 const cutoff=Number(ordered.find(l=>l.kind==='reset')?.revision??-1),undone=new Set(ordered.map(l=>l.undo_of).filter(Boolean));
 const prior=ordered.find(l=>Number(l.revision)>cutoff&&!['undo','reset'].includes(l.kind)&&!undone.has(l.request_id));
 return !!prior&&Number(prior.after_a)===Number(row.score_a)&&Number(prior.after_b)===Number(row.score_b)&&ordered.filter(l=>Number(l.revision)>=Number(prior.revision)).length===Number(row.referee_revision)-Number(prior.revision)+1;
}
export const arenaPointLabel=k=>FINISH_TYPES.find(x=>x.id===k)?.label||({plus:'手動 +1',minus:'手動 −1',undo:'撤銷',reset:'重設比分'}[k]||k);
export function finishBreakdown(row){const values=FINISH_TYPES.map(x=>({...x,count:Math.max(0,Number(row?.[x.id])||0)})),total=values.reduce((a,x)=>a+x.count,0);return {total,items:values.map(x=>({...x,share:total?Math.round(x.count/total*1000)/10:0}))}}
export function refereeHref(event,store,station='all'){const q=new URLSearchParams();if(event)q.set('event',event);if(store)q.set('store',store);if(station!=='all'&&Number.isInteger(Number(station)))q.set('station',String(station));return '/referee'+(q.size?'?'+q.toString():'')}
