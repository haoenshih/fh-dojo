export const SPORTS=['戰鬥陀螺','PLAKORO寶可骰','寶可夢卡牌','航海王卡牌','四驅車'];
export const MODES={individual:'個人賽',team:'團體賽',multi:'多人同場'};
export const RULES={points:'積分制',bo1:'BO1（一戰一勝）',bo3:'BO3（三戰兩勝）',bo5:'BO5（五戰三勝）',custom:'自訂勝負條件'};
export const sportOf=e=>e?.sport||'戰鬥陀螺';
export const modeOf=e=>e?.participant_mode||'individual';
export const ruleOf=e=>e?.score_rule||'points';
export const boTarget=r=>({bo1:1,bo3:2,bo5:3})[r];
export function ruleLabel(e){if(modeOf(e)==='multi')return ruleOf(e)==='custom'?'同場分組・'+(e.score_direction==='lower'?'低分優先':'高分優先'):'同場分組・高分優先';return ruleOf(e)==='custom'?'自訂・'+(e.score_direction==='lower'?'低分勝':'高分勝'):RULES[ruleOf(e)]+(ruleOf(e)==='points'?' · '+e.target_score+' 分勝':'')}
export function scoreLimit(e){return ruleOf(e)==='custom'?1000000000:boTarget(ruleOf(e))||Number(e?.target_score||4)+3}
export function createEventPayload(v){let d={...v};for(const k of ['capacity','fee','stations','target_score','swiss_rounds','group_count','team_size','heat_size','heat_advancers'])d[k]=Number(d[k]);d.sport=(d.sport==='custom'?d.custom_sport:d.sport)?.trim();delete d.custom_sport;if(!d.sport)throw Error('請輸入競賽項目');d.starts_at=new Date(d.starts_at+':00+08:00').toISOString();d.premium_only=!!d.premium_only;d.revival_enabled=!!d.revival_enabled&&d.format==='single'&&d.participant_mode==='individual';if(d.participant_mode==='multi'){d.format='heats';d.score_rule=d.score_rule==='custom'?'custom':'points';}else if(d.format==='heats')throw Error('請選擇對戰賽制');d.target_score=boTarget(d.score_rule)||d.target_score;d.score_direction=d.score_rule==='custom'?d.score_direction:'higher';d.custom_rule=d.score_rule==='custom'?d.custom_rule.trim():'';if(d.score_rule==='custom'&&!d.custom_rule)throw Error('請輸入自訂規則');if(d.heat_advancers>Math.floor(d.heat_size/2))throw Error('每組晉級人數不可超過每組人數一半');return d}
