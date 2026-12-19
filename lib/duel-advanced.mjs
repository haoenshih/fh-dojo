// Structured conditions operate on the beginning of the action, not user-entered descriptions.
export const ADVANCED_MODES={flat_reduce_next:'下一回合固定減傷',threshold_immune_next:'下一回合傷害門檻免疫',force_enemy_skill:'指定敵方下回合招式',copy_multiplier:'複製基礎傷害倍率'};
export const ADVANCED_PROTECTION=['flat_reduce_next','threshold_immune_next'];
export const validNumber=(v,min,max)=>v!==null&&String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
export function normalizeConditions(o,skills=[]){
 const rows=o.auto_conditions??[];
 if(!Array.isArray(rows)||rows.length>5||!['all','any'].includes(o.condition_logic??'all'))throw Error('自動條件最多五項，請設定全部／任一成立');
 return rows.map(c=>{
  if(c.type==='hp'){
   if(!['self','opponent'].includes(c.subject)||!['lte','gte','eq'].includes(c.op)||!validNumber(c.hp,0,1000000))throw Error('HP 條件設定無效');
   return {type:'hp',subject:c.subject,op:c.op,hp:Number(c.hp)};
  }
  if(c.type==='previous_success'&&skills.some(s=>s.id===c.skill_id))return {type:'previous_success',skill_id:c.skill_id};
  throw Error('請選擇本角色上一回合檢定成功的招式');
 });
}
export function conditionMet(o,own,opp){
 const rows=o?.auto_conditions||[];
 if(!rows.length)return true;
 const checks=rows.map(c=>{
  if(c.type==='hp'){const s=c.subject==='self'?own:opp,v=s?.hp?.[s.active];return Number.isInteger(v)&&(c.op==='lte'?v<=c.hp:c.op==='gte'?v>=c.hp:v===Number(c.hp))}
  const r=own?.last_turn_attack;
  return c.type==='previous_success'&&r?.success===true&&r.slot===own.active&&r.skill_id===c.skill_id;
 });
 return o.condition_logic==='any'?checks.some(Boolean):checks.every(Boolean);
}
export const copiedBase=(s,opp,o)=>s?.copy_base?(opp?.last_attack?.success===true?Number(opp.last_attack.printed_damage)||0:0)*(o?.mode==='copy_multiplier'?Number(o.amount):1):Number(s?.damage)||0;
export const forcedSkill=state=>state?.forced_skill&&state.forced_skill.slot===state.active?state.forced_skill.skill_id:null;
export const canForceSkill=(state,id)=>state?.blocked!==id&&!(state?.skill_seal?.slot===state?.active&&state.skill_seal.skill_id===id)&&(!forcedSkill(state)||forcedSkill(state)===id);
