import {ELEMENTS,elementLabel} from './duel-mastery.mjs';
export const ENERGY_TYPE='energy_damage';
export const ENERGY_DEFAULT={energy_element:'火',energy_scope:'all',energy_max:6};
export const ENERGY_SCOPES={all:'全部擲出的指定能量',excess:'只計算超出發動需求的能量'};
export const ENERGY_LABEL='依指定能量數量追加傷害';
export const isEnergy=e=>e?.type===ENERGY_TYPE||e?.mode===ENERGY_TYPE;
const int=(v,min,max)=>(typeof v==='number'||typeof v==='string')&&String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
export function normalizeEnergy(e){
 if(!isEnergy(e))return e;
 if(!ELEMENTS.includes(e.energy_element)||!Object.hasOwn(ENERGY_SCOPES,e.energy_scope)||!int(e.energy_max,1,20)||!int(e.amount,1,50000)||Number(e.duration??0)!==0)throw Error('能量傷害設定無效：請選屬性、計算範圍、最高 1～20 顆、每顆 1～50,000 傷害（即時效果）');
 return {...e,amount:Number(e.amount),energy_max:Number(e.energy_max),duration:0};
}
export function energyRequired(skill,element){return Number((skill?.requirements||[]).find(x=>x.element===element)?.count)||0}
export function energyDamage(e,skill,count){
 if(!Number.isInteger(count)||count<0||count>Number(e.energy_max))return null;
 const used=e.energy_scope==='excess'?Math.max(0,count-energyRequired(skill,e.energy_element)):count;
 return used*Number(e.amount);
}
export function energyText(e){
 return (e.energy_scope==='excess'?'超出發動需求的':'擲出的')+elementLabel(e.energy_element)+'能量數量 × '+e.amount+' 追加傷害';
}
// Only triggered effects need physical counts. Multiple effects sharing an element
// reuse one count; the strictest configured bound governs the accepted input.
export function energySpecs(entries,choices){
 const grouped=new Map();
 for(const {key,e} of entries){
  if(!isEnergy(e)||(e.condition?.trim()&&choices[key]?.apply!==true))continue;
  const old=grouped.get(e.energy_element);
  if(old){old.max=Math.min(old.max,Number(e.energy_max));old.effects.push(e)}
  else grouped.set(e.energy_element,{element:e.energy_element,max:Number(e.energy_max),effects:[e]});
 }
 return [...grouped.values()];
}
export function energyCountValid(value,max){return Number.isInteger(value)&&value>=0&&value<=max}
export function energyPayload(entries,choices){
 const out={};for(const {element,max} of energySpecs(entries,choices)){const value=choices.$energy?.[element];if(energyCountValid(value,max))out[element]=value}
 return Object.keys(out).length?{$energy:out}:{};
}
