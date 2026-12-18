import {ELEMENTS,ELEMENT_COLORS} from './duel-mastery.mjs';
export const MODES={once:'一次追加',chain:'連續攻擊',roll:'指定次數擲骰'};
export const ROLLERS={self:'我方',opponent:'對手'};
export const emptyOutcome=()=>({mode:'once',condition:'',amount:0,rolls:3,roller:'opponent',effects:[]});
const validInt=(v,max=1000000,min=0)=>String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
export function hasDice(s){return !!(s.extra_effects?.length||s.outcomes?.length||s.element_bonus?.trigger==='dice')}
export function normalizeNewSkill(s){
 const outcomes=s.outcomes||[];
 if(!Array.isArray(outcomes)||outcomes.length>10)throw Error('最多十組角色骰結果');
 if(String(s.name_ja||'').length>80)throw Error('日文名稱最多80字');
 const bn=s.element_bonus;
 if(bn&&(!ELEMENTS.includes(bn.element)||!['base','dice'].includes(bn.trigger)||!validInt(bn.amount)))throw Error('指定屬性加傷無效');
 if(bn?.trigger==='dice'&&!s.extra_effects?.length&&!outcomes.length&&!s.dice_condition?.trim())throw Error('請設定屬性追加的骰面條件');
 return {...s,name_ja:String(s.name_ja||'').trim(),ignore_weakness:!!s.ignore_weakness,element_bonus:bn?{...bn,amount:Number(bn.amount)}:null,outcomes:outcomes.map(o=>{
  if(!Object.hasOwn(MODES,o.mode)||!o.condition?.trim()||o.condition.length>500||!validInt(o.amount))throw Error('每組角色骰需設定骰面條件及傷害');
  if(o.mode==='roll'&&(!validInt(o.rolls,10,1)||!Object.hasOwn(ROLLERS,o.roller)))throw Error('擲骰次數或對象無效');
  if(!Array.isArray(o.effects)||o.effects.length>10)throw Error('每組效果最多十項');
  return {...o,condition:o.condition.trim(),amount:Number(o.amount),rolls:Number(o.rolls||3),roller:o.roller||'opponent',effects:o.effects.map(e=>{
   if(!['damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown'].includes(e.type)||!['self','opponent','own_reserve','opponent_reserve','own_team','opponent_team'].includes(e.target)||!validInt(e.amount)||!validInt(e.duration,99)||typeof e.condition!=='string'||e.condition.length>1000)throw Error('角色骰追加效果設定錯誤');
   const status=['shield','reduce','lock_swap','ongoing_damage','ongoing_heal'].includes(e.type);if(status?Number(e.duration)<1:Number(e.duration)!==0)throw Error('效果持續回合無效');if(e.type==='reduce'&&Number(e.amount)>100)throw Error('減傷不可超過100%');
   return {...e,amount:Number(e.amount),duration:Number(e.duration)};
  })};
 })};
}
export const skillElementBonus=(s,target,dice)=>s?.element_bonus?.element&&s.element_bonus.element===target?.own_element&&(s.element_bonus.trigger==='base'||dice===true)?Number(s.element_bonus.amount)||0:0;
export function skillTitle(s){const explicit=s.name_ja||'';if(explicit)return {cn:s.name,ja:explicit};const name=String(s.name||'');const m=name.match(/^(.+?)\s+([\u3040-\u30ff][\s\S]*)$/);return {cn:m?m[1]:name,ja:m?m[2]:''}}
export const outcomeLabel=o=>o.mode==='roll'?ROLLERS[o.roller]+'擲 '+o.rolls+' 次・每成功追加 '+o.amount+' 傷害':(o.amount?'追加 '+o.amount+' 傷害':'')+(o.mode==='chain'?'・繼續攻擊':'');
export const selectedSkill=(s,index,rolls)=>index==null?s:{...s,extra_effects:s.outcomes[index]?.mode==='roll'&&!rolls?.some(Boolean)?[]:s.outcomes[index]?.effects||[]};
export const resultPayload=(s,index,rolls,choices)=>({...choices,...(index==null?{}:{'$outcome':index}),...(index!=null&&s.outcomes[index]?.mode==='roll'?{'$rolls':rolls}:{})});
