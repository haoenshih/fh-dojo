import {ADVANCED_MODES,ADVANCED_PROTECTION,normalizeConditions,validNumber} from './duel-advanced.mjs';
import {ELEMENTS,ELEMENT_COLORS,validIcon} from './duel-mastery.mjs';
import {EFFECTS,TARGETS} from './duel-catalog.mjs';
import {normalizeEnergy,energyText} from './duel-energy.mjs';
// Effects whose automated settlement is already defined by the existing battle engine.
export const AUTO_EFFECTS=['damage','energy_damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown'];
export const MANUAL_EFFECTS=['lock_skill','skip_turn','reflect','force_swap','extend_cooldown','custom'];
export const STATUS_EFFECTS=['shield','reduce','lock_swap','ongoing_damage','ongoing_heal'];
export const MODES={once:'一次追加',chain:'連續攻擊',roll:'指定次數擲骰'};
// Avoid reading EFFECTS at module initialization (catalog imports this module).
export const outcomeModes=()=>({...MODES,...Object.fromEntries(Object.entries(EFFECTS).map(([k,v])=>[k,v+(MANUAL_EFFECTS.includes(k)?'（實體判定）':'')])),seal_enemy_skill:'封鎖敵方技能',immune_base_next:'免疫下一回合對方的基礎傷害（追加效果照受）',self_damage:'造成自己傷害',ignore_weakness:'此招式不計算弱點',element_bonus:'指定對手自身屬性加傷',extra_turn:'自己再進行一個回合',...ADVANCED_MODES});
export const TARGETED_OUTCOMES=['once','chain','roll'];
export const outcomeHasTarget=mode=>TARGETED_OUTCOMES.includes(mode)||AUTO_EFFECTS.includes(mode)||MANUAL_EFFECTS.includes(mode);
export const outcomeTarget=o=>['self_damage','immune_base_next'].includes(o?.mode)?'self':o?.target??'opponent';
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
// Only remove redundant leading face lists when matching icons are shown.
// Keep the stored description, semantic conditions, and unselected face names intact.
const FACE_TEXT={
 standing:['站立','直立'],back:['仰躺','仰臥'],down:['趴臥','俯臥','趴躺'],
 left:['橫躺（左）','橫躺(左)','橫躺左','左側躺','左躺'],
 right:['橫躺（右）','橫躺(右)','橫躺右','右側躺','右躺'],handstand:['倒立']
};
export function diceDescription(o){
 const original=String(o?.condition||'').trim(),ids=diceFaces(o);
 if(!original||!ids.length)return original;
 const selected=new Set(ids),aliases=Object.entries(FACE_TEXT).flatMap(([id,names])=>names.map(name=>({id,name}))).sort((a,b)=>b.name.length-a.name.length);
 let body=original.replace(/^(?:成功骰面|成功條件|骰面)\s*[:：]\s*/,'');
 const wrappers={'[':']','【':'】','（':'）','(':')'};
 const close=wrappers[body[0]];
 if(close)body=body.slice(1).trimStart();
 let pos=0,matched=0;
 for(;;){
  const face=aliases.find(f=>body.startsWith(f.name,pos));
  if(!face||!selected.has(face.id))return original;
  pos+=face.name.length;matched++;
  if(close&&body[pos]===close){
   pos++;
   return body.slice(pos).replace(/^[\s:：,，、。;；・]+/,'').trim();
  }
  if(pos===body.length)return close?original:'';
  const rest=body.slice(pos);
  const sep=rest.match(/^[\s、,，/／|｜・]+/);
  const conjunction=rest.match(/^\s*(?:或|與|及|和)\s*/);
  const nextPos=pos+(conjunction?.[0].length||sep?.[0].length||0);
  if(close&&body[nextPos]===close){
   pos=nextPos+1;
   return body.slice(pos).replace(/^[\s:：,，、。;；・]+/,'').trim();
  }
  const next=aliases.find(f=>body.startsWith(f.name,nextPos));
  if(next){pos=nextPos;continue}
  if(close||conjunction)return original;
  if(/^\s*[:：。;；]/.test(rest))return rest.replace(/^[\s:：。;；,，、・]+/,'').trim();
  if(sep){const text=body.slice(nextPos).trim();return /^(?:時|才|後|前|的|且|並|則|不)/.test(text)?original:text;}
  // Some old records concatenate multiple direction names and effect text without spaces.
  if(matched>1&&/^(?:追加|額外傷害|增加|造成|回復|恢復|獲得|護盾|減傷|觸發)/.test(rest))return rest;
  return original;
 }
}
export const emptyOutcome=()=>({mode:'once',condition:'',faces:[],amount:0,rolls:3,roller:'opponent',effects:[],target:'opponent',duration:0,element:'草'});
const validInt=(v,max=1000000,min=0)=>v!=null&&String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
export const outcomeEffect=o=>o?.mode==='self_damage'?{type:'damage',target:'self',amount:Number(o.amount),duration:0,condition:''}:AUTO_EFFECTS.includes(o?.mode)?{type:o.mode,target:o.target,amount:Number(o.amount),duration:Number(o.duration),condition:'',...(o.mode==='energy_damage'?{energy_element:o.energy_element,energy_scope:o.energy_scope,energy_max:o.energy_max}:{})}:null;
export const outcomeEffects=o=>[...(outcomeEffect(o)?[outcomeEffect(o)]:[]),...(o?.effects||[])];
export function hasDice(s){return !!(s.extra_effects?.length||s.outcomes?.length||s.element_bonus?.trigger==='dice')}
function validateEffect(e){
 if(!AUTO_EFFECTS.includes(e.type)||!Object.hasOwn(TARGETS,e.target)||!validInt(e.amount)||!validInt(e.duration,99)||typeof e.condition!=='string'||e.condition.length>1000)throw Error('角色骰追加效果設定錯誤');
 const status=STATUS_EFFECTS.includes(e.type);if(status?Number(e.duration)<1:Number(e.duration)!==0)throw Error('效果持續回合無效');if(e.type==='reduce'&&Number(e.amount)>100)throw Error('減傷不可超過100%');
 return normalizeEnergy({...e,amount:Number(e.amount),duration:Number(e.duration)});
}
export function normalizeRequirements(rows=[]){
 if(!Array.isArray(rows)||rows.length>ELEMENTS.length||new Set(rows.map(x=>x.element)).size!==rows.length)throw Error('所需屬性不得重複');
 return rows.map(x=>{if(!ELEMENTS.includes(x.element)||!validInt(x.count,20,1)||!validIcon(x.icon_path))throw Error('屬性需求無效（每種1～20）');return {element:x.element,count:Number(x.count),icon_path:x.icon_path||null}});
}
export function normalizeNewSkill(s,skills=[]){
 const outcomes=s.outcomes||[];
 const evolution=s.evolution||null;
 if(evolution&&(!/^[0-9a-f-]{36}$/.test(evolution.character_id)||!Array.isArray(evolution.skill_ids)||evolution.skill_ids.length!==4||new Set(evolution.skill_ids).size!==4||evolution.skill_ids.some(id=>!/^[0-9a-f-]{36}$/.test(id))))throw Error('進化需指定角色及四項不同招式');
 if(evolution&&outcomes.some(o=>o.mode==='chain'))throw Error('進化與連續攻擊不能設定於同一招式');
 
 if(s.copy_base!==undefined&&typeof s.copy_base!=='boolean')throw Error('複製基礎傷害設定無效');
 if(s.copy_base&&Number(s.damage)!==0)throw Error('複製基礎傷害需將原始傷害設定為0');
 if(!Array.isArray(outcomes)||outcomes.length>10)throw Error('最多十組角色骰結果');
 if(String(s.name_ja||'').length>80)throw Error('日文名稱最多80字');
 const bn=s.element_bonus;
 if(bn&&(!ELEMENTS.includes(bn.element)||!['base','dice'].includes(bn.trigger)||!validInt(bn.amount)))throw Error('指定屬性加傷無效');
 if(bn?.trigger==='dice'&&!s.extra_effects?.length&&!outcomes.length&&!s.dice_condition?.trim())throw Error('請設定屬性追加的骰面條件');
 return {...s,...(s.evolution!==undefined?{evolution:evolution?{character_id:evolution.character_id,skill_ids:evolution.skill_ids}:null}:{}),name_ja:String(s.name_ja||'').trim(),ignore_weakness:!!s.ignore_weakness,element_bonus:bn?{...bn,amount:Number(bn.amount)}:null,requirements:normalizeRequirements(s.requirements),outcomes:outcomes.map(o=>{
  const faces=o.faces===undefined?diceFaces(o):o.faces;
  if(!Array.isArray(faces)||faces.length>6||new Set(faces).size!==faces.length||faces.some(f=>!faceIds.includes(f)))throw Error('成功骰面只能選六種已知方向且不得重複');
  if(!Object.hasOwn(outcomeModes(),o.mode)||typeof o.condition!=='string'||(!o.condition.trim()&&!faces.length)||o.condition.length>500||!validInt(o.amount))throw Error('每組角色骰需設定骰面或文字條件及值');
  if(o.mode==='roll'&&(!validInt(o.rolls,10,1)||!Object.hasOwn(ROLLERS,o.roller)))throw Error('擲骰次數或對象無效');
  if(!Array.isArray(o.effects)||o.effects.length>10)throw Error('每組效果最多十項');
  const row=normalizeEnergy({...o,faces:faceIds.filter(f=>faces.includes(f)),condition:o.condition.trim(),amount:Number(o.amount),rolls:Number(o.rolls||3),roller:o.roller||'opponent',effects:o.effects.map(validateEffect)});
  if(o.auto_conditions!==undefined||o.condition_logic!==undefined){row.auto_conditions=normalizeConditions(o,skills);row.condition_logic=o.condition_logic||'all'}
  if(ADVANCED_PROTECTION.includes(o.mode)){if(!validNumber(o.amount,1,1000000))throw Error('請設定正數減傷／免疫門檻');row.target='self';row.duration=1}
  if(o.mode==='extra_turn'){row.target='self';row.amount=0;row.duration=0}
  if(o.mode==='force_enemy_skill'){row.target='opponent';row.amount=0;row.duration=1}
  if(o.mode==='copy_multiplier'){if(!s.copy_base||!validNumber(o.amount,1,10))throw Error('複製倍率限啟用複製基礎傷害的招式（1～10倍）');row.target='opponent';row.duration=0}
  if(o.mode==='seal_enemy_skill'){row.target='opponent';row.amount=0;row.duration=1}
  if(o.mode==='immune_base_next'){row.target='self';row.amount=0;row.duration=1}
  if(o.mode==='self_damage'){row.target='self';row.duration=0}
  if(TARGETED_OUTCOMES.includes(o.mode)){if(!Object.hasOwn(TARGETS,outcomeTarget(o)))throw Error('角色骰追加傷害目標無效');row.target=outcomeTarget(o)}
  if(AUTO_EFFECTS.includes(o.mode)){const e=validateEffect({...outcomeEffect(o),amount:o.amount,duration:o.duration});row.target=e.target;row.duration=e.duration}
  if(MANUAL_EFFECTS.includes(o.mode)){if(!Object.hasOwn(TARGETS,o.target)||!validInt(o.duration,99)||!row.condition)throw Error('實體判定結果需設定目標、持續回合及文字敘述');row.duration=Number(o.duration)}
  if(o.mode==='element_bonus'&&!ELEMENTS.includes(o.element))throw Error('請設定對手自身屬性');
  return row;
 })};
}
export const skillElementBonus=(s,target,dice)=>s?.element_bonus?.element&&s.element_bonus.element===target?.own_element&&(s.element_bonus.trigger==='base'||dice===true)?Number(s.element_bonus.amount)||0:0;
export function skillTitle(s){const explicit=s.name_ja||'';if(explicit)return {cn:s.name,ja:explicit};const name=String(s.name||'');const m=name.match(/^(.+?)\s+([\u3040-\u30ff][\s\S]*)$/);return {cn:m?m[1]:name,ja:m?m[2]:''}}
export function outcomeLabel(o){
 if(o.mode==='extra_turn')return '自己再進行一個回合（進化失敗亦可）';
 if(o.mode==='copy_multiplier')return '複製傷害 × '+o.amount;
 if(o.mode==='force_enemy_skill')return '指定對手下回合使用的招式';
 if(o.mode==='flat_reduce_next')return '對手下一回合自身受到傷害 −'+o.amount;
 if(o.mode==='threshold_immune_next')return '對手下一回合傷害 ≤ '+o.amount+' 時免疫';
 if(o.mode==='seal_enemy_skill')return '選擇對手一項招式，封鎖下一回合';
 if(o.mode==='energy_damage')return (o.target==='opponent'?'':TARGETS[o.target]+'：')+energyText(o);
 if(o.mode==='roll')return TARGETS[outcomeTarget(o)]+'：'+ROLLERS[o.roller]+'擲 '+o.rolls+' 次・每成功追加 '+o.amount+' 傷害';
 if(o.mode==='immune_base_next')return '免疫對方下一回合基礎傷害（追加效果照受）';
 if(o.mode==='self_damage')return '自身受到 '+o.amount+' 傷害';
 if(o.mode==='ignore_weakness')return '此結果不計算弱點';
 if(o.mode==='element_bonus')return '對'+o.element+'屬性 +'+o.amount+' 傷害';
 if(AUTO_EFFECTS.includes(o.mode)||MANUAL_EFFECTS.includes(o.mode))return (TARGETS[o.target]||'')+'：'+EFFECTS[o.mode]+(['lock_swap','reset_cooldown'].includes(o.mode)?'':' '+o.amount+(o.mode==='reduce'?'%':''))+(o.duration?'・'+o.duration+'回合':'')+(MANUAL_EFFECTS.includes(o.mode)?'（實體判定・不自動結算）':'');
 return (Number(o.amount)?TARGETS[outcomeTarget(o)]+'：追加 '+o.amount+' 傷害':'')+(o.mode==='chain'?'・繼續攻擊':'');
}
// Non-default damage targets use the same reserve-choice and effect indices as the SQL engine.
export function selectedSkill(s,index,rolls){
 if(index==null)return s;
 const o=s.outcomes[index];
 if(o?.mode==='roll'&&!rolls?.some(Boolean))return {...s,extra_effects:[]};
 const extra=outcomeEffects(o);
 if(TARGETED_OUTCOMES.includes(o?.mode)&&outcomeTarget(o)!=='opponent'){
  extra.push({type:'damage',target:outcomeTarget(o),amount:Number(o.amount)*(o.mode==='roll'?rolls.filter(Boolean).length:1),duration:0,condition:''});
 }
 return {...s,extra_effects:extra};
}
export const requiresSkillSeal=(s,index)=>index!=null&&['seal_enemy_skill','force_enemy_skill'].includes(s?.outcomes?.[index]?.mode);
export const resultPayload=(s,index,rolls,choices,sealedSkill)=>({...choices,...(index==null?{}:{'$outcome':index}),...(index!=null&&s.outcomes[index]?.mode==='roll'?{'$rolls':rolls}:{}),...(requiresSkillSeal(s,index)&&typeof sealedSkill==='string'?{'$sealed_skill':sealedSkill}:{})});
