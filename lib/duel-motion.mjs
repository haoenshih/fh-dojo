// Presentation only: derive cues from server snapshots, never mutate combat state.
const LIVE=['action','replace'];
const END=['finished','draw','abandoned'];
const SIDES=['a','b'];
const shield=e=>e.type==='shield'&&Number(e.amount)>0;
export function motionFrame(room){
 const b=room?.battle;if(!b||!Number.isInteger(b.revision))return null;
 return {id:room.id,revision:b.revision,phase:b.phase,turn:b.turn_number,current:b.current_player,winner:b.winner,paused:!!b.referee_paused,
  a:{active:b.state_a.active,hp:[...b.state_a.hp],effects:(b.state_a.effects||[]).map(e=>({...e}))},
  b:{active:b.state_b.active,hp:[...b.state_b.hp],effects:(b.state_b.effects||[]).map(e=>({...e}))}};
}
export function battleMotion(prev,room,uid){
 const next=motionFrame(room);
 if(!prev||!next||prev.id!==next.id||next.revision<=prev.revision)return null;
 const own=room.player_a===uid?'a':room.player_b===uid?'b':null;
 if(!own)return null;
 const result=next.phase==='finished'?(next.winner===uid?'victory':'defeat'):next.phase==='draw'?'draw':null;
 const base={revision:next.revision,kind:'sync',title:'已同步最新戰況',description:'',sides:{a:{changes:[]},b:{changes:[]}},turn:null,result:null};
 if(next.revision!==prev.revision+1)return base;
 const review=room.review_audit?.find(a=>a.revision===next.revision);
 if(review){
  const labels={pause:['pause','裁判暫停'],resume:['resume','裁判恢復'],undo:['undo','判定已撤銷']};
  const tuple=labels[review.action];if(!tuple)return base;
  return {...base,kind:tuple[0],title:tuple[1],description:review.action==='undo'?'已還原至動作前，等待裁判恢復':review.reason||''};
 }
 const action=room.recent_actions?.find(a=>a.revision===next.revision&&!a.undone);
 if(!action)return base;
 const actor=action.player_id===room.player_a?'a':action.player_id===room.player_b?'b':null;
 if(!actor)return base;
 const target=actor==='a'?'b':'a',d=action.detail||{},actorName=actor===own?'我方':'對手';
 const cue={...base,sides:{a:{changes:[]},b:{changes:[]}}};
 if(action.action==='close')return {...cue,kind:'close',title:'決鬥已中止'};
 if(action.action==='attack'){
  if(typeof d.success!=='boolean')return base;
  cue.kind=d.success?'hit':'miss';
  cue.title=actorName+(d.success?'招式成功':'招式失敗');
  cue.description=(d.skill||'')+(d.base_immune?' · 基礎傷害免疫':'')+(d.weakness_bonus?' · 弱點 +'+d.weakness_bonus:'');
  if(d.element)cue.sides[actor].element=d.element;
  if(d.weakness_bonus)cue.sides[target].weakness=true;
  cue.dice=d.success&&typeof d.dice==='boolean'?d.dice:null;
  cue.sides[actor].attack=d.success?'strike':'miss';
  if(d.success){
   cue.sides[target].impact=true;
   cue.sides[target].impactElement=d.element||'無';
   if(d.base_immune)cue.sides[target].baseImmune=true;
   // Target's statuses do not age during the attacker's action. A previously
   // surviving shield removed from that target is a confirmed depletion.
   const afterShieldIds=new Set(next[target].effects.filter(shield).map(e=>e.id));
   cue.sides[target].shieldBreak=prev[target].effects.some(e=>shield(e)&&e.slot===next[target].active&&e.id&&!afterShieldIds.has(e.id));
  }
 }else if(['swap','forced_swap'].includes(action.action)){
  cue.kind=action.action==='swap'?'swap':'forced_swap';
  cue.title=actorName+(cue.kind==='swap'?'交換角色':'替補上場');
  cue.description=[d.from,d.to].filter(Boolean).join(' → ');
  cue.sides[actor].swap=true;
  cue.sides[actor].swapFrom=prev[actor].active;
  cue.sides[actor].swapTo=next[actor].active;
 }else return base;
 for(const side of SIDES){
  const changes=next[side].hp.flatMap((hp,slot)=>{
   const before=prev[side].hp[slot],delta=hp-before;
   return Number.isFinite(delta)&&delta!==0?[{slot,delta,ko:before>0&&hp===0}]:[];
  });
  cue.sides[side].changes=changes;
  cue.sides[side].shieldGain=next[side].effects.some(e=>shield(e)&&e.slot===next[side].active&&!prev[side].effects.some(p=>p.id===e.id));
 }
 if(LIVE.includes(next.phase)&&(next.current!==prev.current||next.turn!==prev.turn||next.phase!==prev.phase)){
  cue.turn=next.phase==='replace'?(next.current===uid?'我方選擇替補':'等待對手替補'):(next.current===uid?'我方回合':'對手回合');
 }
 if(result&&(!END.includes(prev.phase)||prev.phase!==next.phase))cue.result=result;
 return cue;
}
// Persistent player preference only, not a server setting.
export const MOTION_KEY='fh-duel-motion-v1';
