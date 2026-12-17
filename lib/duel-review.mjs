export const REVIEW_LABELS={pause:'暫停對戰',resume:'恢復對戰',undo:'撤銷最末行動'};
export function reviewControls(room,fresh=true,busy=false){
 const b=room?.battle,enabled=!!(fresh&&!busy&&room?.review_accepted&&room.status==='started'&&b&&['action','replace','finished','draw'].includes(b.phase));
 return {pause:enabled&&!b?.referee_paused,resume:enabled&&!!b?.referee_paused,undo:enabled&&!!b?.referee_paused&&!!room?.review_undoable};
}
export const reasonValid=v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=500;
export function consentMode(room,uid){
 if(!room?.battle||room.status!=='started'||![room.player_a,room.player_b].includes(uid))return 'none';
 if(room.review_accepted)return 'accepted';
 if(!room.review_store_id)return 'request';
 return room.review_requested_by===uid?'pending':'confirm';
}
