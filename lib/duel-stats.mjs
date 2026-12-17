export const percentage=(n,d)=>Number.isFinite(Number(n))&&Number(d)>0?Number(n)/Number(d)*100:null;
export const percentText=(n,d)=>{const p=percentage(n,d);return p===null?'—':p.toFixed(1)+'%'};
export const winRate=r=>percentage(r.wins,Number(r.wins)+Number(r.losses));
export const matchesText=r=>[r.wins,r.losses,r.draws].map(Number).join(' / ');
export const metrics={
 characters:{appeared:{name:'登場次數',score:r=>Number(r.appeared)},selected:{name:'編隊次數',score:r=>Number(r.selected)},win:{name:'勝率',score:winRate},bans:{name:'BAN 次數',score:r=>Number(r.bans)}},
 skills:{attempts:{name:'使用次數',score:r=>Number(r.attempts)},success:{name:'實體成功率',score:r=>percentage(r.successes,r.attempts)},dice:{name:'骰子成功率',score:r=>percentage(r.dice_successes,r.dice_attempts)}},
 combos:{selections:{name:'使用次數',score:r=>Number(r.selections)},win:{name:'勝率',score:winRate}}
};
export function statRows(data,tab,metric,search='',min=1){
 const rows=Array.isArray(data?.[tab])?data[tab]:[],score=metrics[tab]?.[metric]?.score||(()=>0),term=search.trim().toLowerCase();
 const sample=r=>tab==='characters'?(metric==='win'?Number(r.wins)+Number(r.losses):metric==='bans'?Number(r.bans):metric==='selected'?Number(r.selected):Number(r.appeared)):tab==='skills'?(metric==='dice'?Number(r.dice_attempts):Number(r.attempts)):(metric==='win'?Number(r.wins)+Number(r.losses):Number(r.selections));
 const label=r=>[r.name,r.character_name,r.character_code,r.skill_name,...(r.names||[])].filter(Boolean).join(' ');
 return rows.filter(r=>sample(r)>=min&&(!term||label(r).toLowerCase().includes(term))).slice().sort((a,b)=>{
  const aa=score(a),bb=score(b);if(aa===null&&bb!==null)return 1;if(bb===null&&aa!==null)return -1;
  return (bb??0)-(aa??0)||sample(b)-sample(a)||label(a).localeCompare(label(b),'zh-TW')
 });
}
