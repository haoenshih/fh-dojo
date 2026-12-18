import {ELEMENTS,ELEMENT_COLORS,validIcon} from './duel-mastery.mjs';
import {EFFECTS,TARGETS} from './duel-catalog.mjs';
// Effects whose automated settlement is already defined by the existing battle engine.
export const AUTO_EFFECTS=['damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown'];
export const MANUAL_EFFECTS=['lock_skill','skip_turn','reflect','force_swap','extend_cooldown','custom'];
export const STATUS_EFFECTS=['shield','reduce','lock_swap','ongoing_damage','ongoing_heal'];
export const MODES={once:'一次追加',chain:'連續攻擊',roll:'指定次數擲骰'};
// Avoid reading EFFECTS at module initialization (catalog imports this module).
export const outcomeModes=()=>({...MODES,...Object.fromEntries(Object.entries(EFFECTS).map(([k,v])=>[k,v+(MANUAL_EFFECTS.includes(k)?'（實體判定）':'')])),ignore_weakness:'此招式不計算弱點',element_bonus:'指定對手自身屬性加傷'});
export const ROLLERS={self:'我方',opponent:'對手'};
export const DICE_FACES=[
 {id:'standing',label:'站立',glyph:'立',file:'dir_standing.webp'},
 {id:'back',label:'仰躺',glyph:'仰',file:'dir_back.webp'},
 {id:'down',label:'趴臥',glyph:'趴',file:'dir_down.webp'},
 {id:'left',label:'橫躺（左）',glyph:'左',file:'dir_landscape01.webp'},
 {id:'right',label:'橫躺（右）',glyph:'右',file:'dir_landscape02.webp'},
 {id:'handstand',label:'倒立',glyph:'倒',file:'dir_handstand.webp'}
];
const faceIds=DICE_FACES.map(f=>f.id);
export function diceFaces(o){
 if(Array.isArray(o?.faces))return faceIds.filter(k=>o.faces.includes(k));
 const s=String(o?.condition||'');
 const found=[/站立|直立/,/仰躺|仰臥/,/趴臥|俯臥|趴躺/,/橫躺[（( ]*左|左側躺|左躺/,/橫躺[（( ]*右|右側躺|右躺/,/倒立/];
 return faceIds.filter((k,i)=>found[i].test(s));
}
export const emptyOutcome=()=>({mode:'once',condition:'',faces:[],amount:0,rolls:3,roller:'opponent',effects:[],target:'opponent',duration:0,element:'草'});
const validInt=(v,max=1000000,min=0)=>v!=null&&String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
export const outcomeEffect=o=>AUTO_EFFECTS.includes(o?.mode)?{type:o.mode,target:o.target,amount:Number(o.amount),duration:Number(o.duration),condition:''}:null;
export const outcomeEffects=o=>[...(outcomeEffect(o)?[outcomeEffect(o)]:[]),...(o?.effects||[])];
export function hasDice(s){return !!(s.extra_effects?.length||s.outcomes?.length||s.element_bonus?.trigger==='dice')}
function validateEffect(e){
 if(!AUTO_EFFECTS.includes(e.type)||!Object.hasOwn(TARGETS,e.target)||!validInt(e.amount)||!validInt(e.duration,99)||typeof e.condition!=='string'||e.condition.length>1000)throw Error('角色骰追加效果設定錯誤');
 const status=STATUS_EFFECTS.includes(e.type);if(status?Number(e.duration)<1:Number(e.duration)!==0)throw Error('效果持續回合無效');if(e.type==='reduce'&&Number(e.amount)>100)throw Error('減傷不可超過100%');
 return {...e,amount:Number(e.amount),duration:Number(e.duration)};
}
export function normalizeRequirements(rows=[]){
 if(!Array.isArray(rows)||rows.length>ELEMENTS.length||new Set(rows.map(x=>x.element)).size!==rows.length)throw Error('所需屬性不得重複');
 return rows.map(x=>{if(!ELEMENTS.includes(x.element)||!validInt(x.count,20,1)||!validIcon(x.icon_path))throw Error('屬性需求無效（每種1～20）');return {element:x.element,count:Number(x.count),icon_path:x.icon_path||null}});
}
export function normalizeNewSkill(s){
 const outcomes=s.outcomes||[];
 if(!Array.isArray(outcomes)||outcomes.length>10)throw Error('最多十組角色骰結果');
 if(String(s.name_ja||'').length>80)throw Error('日文名稱最多80字');
 const bn=s.element_bonus;
 if(bn&&(!ELEMENTS.includes(bn.element)||!['base','dice'].includes(bn.trigger)||!validInt(bn.amount)))throw Error('指定屬性加傷無效');
 if(bn?.trigger==='dice'&&!s.extra_effects?.length&&!outcomes.length&&!s.dice_condition?.trim())throw Error('請設定屬性追加的骰面條件');
 return {...s,name_ja:String(s.name_ja||'').trim(),ignore_weakness:!!s.ignore_weakness,element_bonus:bn?{...bn,amount:Number(bn.amount)}:null,requirements:normalizeRequirements(s.requirements),outcomes:outcomes.map(o=>{
  const faces=o.faces===undefined?diceFaces(o):o.faces;
  if(!Array.isArray(faces)||faces.length>6||new Set(faces).size!==faces.length||faces.some(f=>!faceIds.includes(f)))throw Error('成功骰面只能選六種已知方向且不得重複');
  if(!Object.hasOwn(outcomeModes(),o.mode)||typeof o.condition!=='string'||(!o.condition.trim()&&!faces.length)||o.condition.length>500||!validInt(o.amount))throw Error('每組角色骰需設定骰面或文字條件及值');
  if(o.mode==='roll'&&(!validInt(o.rolls,10,1)||!Object.hasOwn(ROLLERS,o.roller)))throw Error('擲骰次數或對象無效');
  if(!Array.isArray(o.effects)||o.effects.length>10)throw Error('每組效果最多十項');
  const row={...o,faces:faceIds.filter(f=>faces.includes(f)),condition:o.condition.trim(),amount:Number(o.amount),rolls:Number(o.rolls||3),roller:o.roller||'opponent',effects:o.effects.map(validateEffect)};
  if(AUTO_EFFECTS.includes(o.mode)){const e=validateEffect({...outcomeEffect(o),amount:o.amount,duration:o.duration});row.target=e.target;row.duration=e.duration}
  if(MANUAL_EFFECTS.includes(o.mode)){if(!Object.hasOwn(TARGETS,o.target)||!validInt(o.duration,99)||!row.condition)throw Error('實體判定結果需設定目標、持續回合及文字敘述');row.duration=Number(o.duration)}
  if(o.mode==='element_bonus'&&!ELEMENTS.includes(o.element))throw Error('請設定對手自身屬性');
  return row;
 })};
}
export const skillElementBonus=(s,target,dice)=>s?.element_bonus?.element&&s.element_bonus.element===target?.own_element&&(s.element_bonus.trigger==='base'||dice===true)?Number(s.element_bonus.amount)||0:0;
export function skillTitle(s){const explicit=s.name_ja||'';if(explicit)return {cn:s.name,ja:explicit};const name=String(s.name||'');const m=name.match(/^(.+?)\s+([\u3040-\u30ff][\s\S]*)$/);return {cn:m?m[1]:name,ja:m?m[2]:''}}
export function outcomeLabel(o){
 if(o.mode==='roll')return ROLLERS[o.roller]+'擲 '+o.rolls+' 次・每成功追加 '+o.amount+' 傷害';
 if(o.mode==='ignore_weakness')return '此結果不計算弱點';
 if(o.mode==='element_bonus')return '對'+o.element+'屬性 +'+o.amount+' 傷害';
 if(AUTO_EFFECTS.includes(o.mode)||MANUAL_EFFECTS.includes(o.mode))return (TARGETS[o.target]||'')+'：'+EFFECTS[o.mode]+(['lock_swap','reset_cooldown'].includes(o.mode)?'':' '+o.amount+(o.mode==='reduce'?'%':''))+(o.duration?'・'+o.duration+'回合':'')+(MANUAL_EFFECTS.includes(o.mode)?'（實體判定・不自動結算）':'');
 return (Number(o.amount)?'追加 '+o.amount+' 傷害':'')+(o.mode==='chain'?'・繼續攻擊':'');
}
export const selectedSkill=(s,index,rolls)=>index==null?s:{...s,extra_effects:s.outcomes[index]?.mode==='roll'&&!rolls?.some(Boolean)?[]:outcomeEffects(s.outcomes[index])};
export const resultPayload=(s,index,rolls,choices)=>({...choices,...(index==null?{}:{'$outcome':index}),...(index!=null&&s.outcomes[index]?.mode==='roll'?{'$rolls':rolls}:{})});
