import {EFFECTS,TARGETS} from './duel-catalog.mjs';
import {isEnergy,energySpecs,energyCountValid,energyPayload,energyText,normalizeEnergy} from './duel-energy.mjs';
export const INSTANT=['damage','energy_damage','heal','reset_cooldown'];
export const STATUS=['shield','reduce','lock_swap','ongoing_damage','ongoing_heal'];
export function effectProblem(e){
 if(isEnergy(e)){try{normalizeEnergy(e)}catch(error){return error.message}}
 if(INSTANT.includes(e.type))return e.duration!==0?'即時效果持續回合必須為 0':'';
 if(STATUS.includes(e.type))return e.duration<1?'持續效果至少 1 回合':e.type==='reduce'&&e.amount>100?'減傷百分比不可超過 100':'';
 return '此效果尚未定義自動結算規則';
}
export function effectEntries(skill,dice){return ['base_effects','extra_effects'].flatMap(section=>section==='extra_effects'&&dice!==true?[]:(skill?.[section]||[]).map((e,i)=>({key:section+':'+i,section,e})))}
export function reserveChoices(e,own,opp){if(!['own_reserve','opponent_reserve'].includes(e.target))return [];const s=e.target==='own_reserve'?own:opp;return s.hp.map((hp,i)=>hp>0&&i!==s.active?i:-1).filter(i=>i>=0)}
export function effectInputIssues(skill,dice,choices,own,opp){
 const issues=[];const entries=effectEntries(skill,dice);if(skill.extra_effects?.length&&dice===null)issues.push('請確認實體角色骰子結果');
 for(const {key,e} of entries){
  const ch=choices[key];if(e.condition?.trim()&&typeof ch?.apply!=='boolean'){issues.push('請確認 '+EFFECTS[e.type]+' 條件');continue}
  if(e.condition?.trim()&&ch.apply===false)continue;
  const p=effectProblem(e);if(p)issues.push(EFFECTS[e.type]+': '+p);
  const reserves=reserveChoices(e,own,opp);if(reserves.length&&!reserves.includes(ch?.slot))issues.push('請選擇 '+TARGETS[e.target]);
 }
 for(const {element,max} of energySpecs(entries,choices))if(!energyCountValid(choices.$energy?.[element],max))issues.push('請確認 '+element+' 能量數量（0～'+max+'）');
 return issues;
}
export function effectChoicesPayload(skill,dice,choices){const entries=effectEntries(skill,dice);return {...Object.fromEntries(entries.filter(({key})=>Object.hasOwn(choices,key)).map(({key})=>[key,choices[key]])),...energyPayload(entries,choices)}}
export const swapLocked=state=>(state.effects||[]).some(e=>e.type==='lock_swap'&&e.slot===state.active);
export const effectLabel=e=>isEnergy(e)?energyText(e)+' · '+TARGETS[e.target]:EFFECTS[e.type]+' '+(e.type==='lock_swap'?'':e.amount+(e.type==='reduce'?'%':''))+' · '+TARGETS[e.target]+' · '+e.duration+' 回合';
