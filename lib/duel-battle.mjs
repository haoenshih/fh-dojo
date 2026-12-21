import {forcedSkill} from './duel-advanced.mjs';
export const effectiveRoster=(roster,state)=>(roster||[]).map((c,i)=>state?.evolved_forms?.[i]||c);
export function battleSides(room,uid){
 const side=room?.player_a===uid?'a':room?.player_b===uid?'b':null;
 if(!side||!room?.battle)return null;
 const other=side==='a'?'b':'a',ownRoster=room.rosters.find(r=>r.player_id===uid),oppRoster=room.rosters.find(r=>r.player_id===room['player_'+other]);
 if(!ownRoster||!oppRoster)return null;
 return {side,own:room.battle['state_'+side],opp:room.battle['state_'+other],ownRoster:{...ownRoster,roster:effectiveRoster(ownRoster.roster,room.battle['state_'+side])},oppRoster:{...oppRoster,roster:effectiveRoster(oppRoster.roster,room.battle['state_'+other])},ownName:room['name_'+side],oppName:room['name_'+other]};
}
export const canBattleAct=(battle,uid,fresh=true,busy=false)=>!!(fresh&&!busy&&!battle?.referee_paused&&battle?.current_player===uid&&['action','replace'].includes(battle.phase));
// A seal is scoped to the frozen roster slot and is independent of normal cooldown.
export const isSkillSealed=(state,skillId)=>!!state?.skill_seal&&state.skill_seal.slot===state.active&&state.skill_seal.skill_id===skillId;
export const sealOptions=(roster,state)=>roster?.roster?.[state?.active]?.skills||[];
export const sealChoiceValid=(roster,state,id)=>typeof id==='string'&&sealOptions(roster,state).some(s=>s.id===id);
export const isSkillAvailable=(battle,state,skillId,uid)=>canBattleAct(battle,uid)&&battle.phase==='action'&&state.hp[state.active]>0&&!isSkillSealed(state,skillId)&&(!forcedSkill(state)||forcedSkill(state)===skillId)&&(state.chain_skill?state.chain_skill===skillId:state.blocked!==skillId);
export const legalSwaps=state=>state.hp.map((hp,i)=>hp>0&&i!==state.active?i:-1).filter(i=>i>=0);
export function describeAction(log,name){
 const d=log.detail||{};const who=name(log.player_id);
 if(log.action==='attack'&&d.simultaneous_miss)return who+'｜'+d.skill+'：雙方同時倒下，攻擊方淘汰，對方無損（MISS）';
 if(log.action==='attack')return (d.evolution?.success?'【進化：'+d.evolution.to+'，最大HP '+d.evolution.max_hp+'】 ':d.evolution?'【進化失敗】 ':'')+(d.extra_turn?'【追加回合】 ':'')+who+'｜'+d.character+' 使用 '+d.skill+(d.success?(Number.isInteger(d.total_hp_delta)?'，技能結算 HP '+(d.total_hp_delta>=0?'−'+d.total_hp_delta:'+'+(-d.total_hp_delta))+'，':'，造成 '+d.damage+' 傷害，')+d.target+' 剩 '+d.hp_after+' HP'+(d.knockout?'（淘汰）':'')+(d.base_immune?' · 基礎傷害免疫':'')+(d.chain_continue?' · 連擊 '+d.chain_count+' 次':'')+(d.element_bonus?' · 屬性加傷 +'+d.element_bonus:'')+(d.energy_counts&&Object.keys(d.energy_counts).length?' · 實體能量 '+Object.entries(d.energy_counts).map(([el,n])=>(el==='雷'?'電':el)+' × '+n).join('、'):'')+(d.weakness_bonus?' · 弱點追加 +'+d.weakness_bonus+'（實際 '+d.weakness_damage+'）':'')+(d.dice===true?' · 骰子成功':d.dice===false?' · 骰子失敗':'')+(d.effects||[]).filter(e=>e.type==='seal_enemy_skill'&&!e.skipped).map(e=>' · 封鎖 '+e.skill_name+'（下回合）').join('')+(d.effects?.length?' · '+d.effects.filter(e=>!e.skipped&&!e.manual).length+' 次效果結算'+(d.effects.some(e=>e.manual)?' · 實體判定：'+d.effects.filter(e=>e.manual).map(e=>e.condition).join('；'):''):''):'，實體判定失敗，不扣血');
 if(log.action==='swap'||log.action==='forced_swap')return who+'｜'+(log.action==='forced_swap'?'強制':'主動')+'替換 '+d.from+' → '+d.to;
 return who+'｜關閉房間（未判定勝負）';
}
