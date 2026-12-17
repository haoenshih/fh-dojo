import {nameKey,lineupIssues} from './duel-lineups.mjs';
export const activeNameCount=rows=>new Set(rows.filter(c=>c.status==='active').map(c=>nameKey(c.name))).size;
export const bansRevealed=room=>!!(room?.ban_enabled&&room.ban_ready_a&&room.ban_ready_b);
export function isBanned(room,c){
 if(!bansRevealed(room)||!c)return false;
 return (room.ban_choices||[]).some(b=>b.character_id===c.id||nameKey(b.character_name)===nameKey(c.name));
}
export const allowedCatalog=(room,rows)=>rows.filter(c=>c.status==='active'&&!isBanned(room,c));
export function roomLineupIssues(room,lineup,rows){
 const errors=lineupIssues(lineup,rows);
 if(room?.ban_enabled&&!bansRevealed(room))errors.unshift('雙方尚未完成 BAN 選');
 if(lineup?.slots?.some(s=>isBanned(room,rows.find(c=>c.id===s.character_id))))errors.unshift('編隊包含本場禁用角色或同名版本');
 return errors;
}
export const noDuplicateBanNames=room=>new Set((room?.ban_choices||[]).map(b=>nameKey(b.character_name))).size;
