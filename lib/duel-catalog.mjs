import {normalizeNewSkill} from './duel-v242.mjs';
import {ELEMENTS,validIcon} from './duel-mastery.mjs';
import {ENERGY_LABEL,normalizeEnergy} from './duel-energy.mjs';
export const STATUS={draft:'草稿',active:'開放使用',disabled:'停用',banned:'全局禁用'};
export const EFFECTS={damage:'額外傷害',energy_damage:ENERGY_LABEL,heal:'回復',shield:'護盾',reduce:'減傷',lock_skill:'封鎖技能',lock_swap:'禁止交換',skip_turn:'跳過回合',ongoing_damage:'持續傷害',ongoing_heal:'持續回復',reflect:'反擊／反彈',force_swap:'強制交換',reset_cooldown:'解除冷卻',extend_cooldown:'延長冷卻',custom:'自訂效果'};
export const TARGETS={self:'自身上場角色',opponent:'對方上場角色',own_reserve:'我方備戰角色',opponent_reserve:'對方備戰角色',own_team:'我方全隊',opponent_team:'對方全隊'};
export const emptyEffect=()=>({type:'damage',target:'opponent',amount:0,duration:0,condition:''});
export const emptySkill=(id=globalThis.crypto.randomUUID())=>({id,name:'',damage:0,description:'',dice_condition:'',name_ja:'',ignore_weakness:false,element_bonus:null,outcomes:[],requirements:[],element:null,element_icon_path:null,base_effects:[],extra_effects:[]});
export const emptyCharacter=()=>({code:'',name:'',edition:'',max_hp:100,description:'',status:'draft',image_path:null,own_element:null,weakness:null,weakness_icon_path:null,mastery_theme:null,mastery_effect_path:null,skills:[]});
export const BUCKET='fh-duel-art';
export const IMAGE_TYPES={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
export const filterCharacters=(rows,search,status='all')=>rows.filter(r=>(status==='all'||r.status===status)&&[r.name,r.code,r.edition].some(x=>String(x||'').toLowerCase().includes(search.trim().toLowerCase())));
const integer=(v,max,min=0)=>String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
export function validateCharacter(c,referenceSkills=c.skills){
 const bad=msg=>{throw Error(msg)};
 if(!/^[A-Z0-9_-]{1,32}$/.test(c.code.trim().toUpperCase()))bad('角色編號只可使用 1～32 個英文字母、數字、-、_');
 if(!c.name.trim()||c.name.trim().length>80)bad('請輸入角色名稱（最多 80 字）');
 if(!integer(c.max_hp,1000000,1))bad('HP 請輸入 1～1,000,000 的整數');
 if(!Object.hasOwn(STATUS,c.status))bad('角色狀態無效');
 if(c.own_element!=null&&!ELEMENTS.includes(c.own_element))bad('角色自身屬性無效');
 if(c.weakness!=null&&!ELEMENTS.includes(c.weakness)||c.mastery_theme!=null&&!ELEMENTS.includes(c.mastery_theme)||!validIcon(c.weakness_icon_path)||!validIcon(c.mastery_effect_path))bad('弱點或養成特效設定有誤');
 if(c.skills.length>10||(['active','banned'].includes(c.status)&&c.skills.length<7))bad('公開角色必須設定 7～10 項招式');
 if(new Set(c.skills.map(s=>s.id)).size!==c.skills.length)bad('招式識別碼重複');
 for(const s of c.skills){
  if(s.evolution&&s.evolution.character_id===c.id)bad('進化不得指定同角色');
  if(s.element!=null&&!ELEMENTS.includes(s.element)||!validIcon(s.element_icon_path))bad('技能屬性或圖示無效');
  if(!s.name.trim()||s.name.trim().length>80||!integer(s.damage,1000000))bad('招式名稱或傷害不合法');
  if(s.extra_effects.length&&!s.dice_condition.trim())bad(s.name+'：追加效果需設定骰子成功條件');
  for(const es of [s.base_effects,s.extra_effects]){
   if(es.length>10)bad('每類效果最多 10 項');
   for(const e of es)if(!Object.hasOwn(EFFECTS,e.type)||!Object.hasOwn(TARGETS,e.target)||!integer(e.amount,1000000)||!integer(e.duration,99))bad('效果數值、類型、目標或回合數無效');
  }
 }
 return {code:c.code.trim().toUpperCase(),name:c.name.trim(),edition:c.edition.trim(), max_hp:Number(c.max_hp),description:c.description.trim(),status:c.status,image_path:c.image_path||null,own_element:c.own_element||null,weakness:c.weakness||null,weakness_icon_path:c.weakness_icon_path||null,mastery_theme:c.mastery_theme||null,mastery_effect_path:c.mastery_effect_path||null,skills:c.skills.map(s=>normalizeNewSkill({...s,name:s.name.trim(),damage:Number(s.damage),base_effects:s.base_effects.map(numericEffect),extra_effects:s.extra_effects.map(numericEffect)},referenceSkills))};
}
function numericEffect(e){return normalizeEnergy({...e,amount:Number(e.amount),duration:Number(e.duration)})}
