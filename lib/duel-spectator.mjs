export const validSpectatorToken=t=>typeof t==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t);
export const spectatorHref=t=>validSpectatorToken(t)?'/duel-screen#'+t:'';
export const readSpectatorToken=hash=>validSpectatorToken(hash?.slice(1))?hash.slice(1):'';
export const healthPercent=c=>Number(c?.max_hp)>0?Math.max(0,Math.min(100,Number(c.hp)/Number(c.max_hp)*100)):0;
export function spectatorHeadline(d){
 if(!d)return '等待觀戰連線';
 if(d.paused)return '裁判暫停';
 if(d.phase==='finished')return (d[d.winner]?.name||'勝方')+' 獲勝';
 if(d.phase==='draw')return '平局';
 return (d[d.current]?.name||'玩家')+(d.phase==='replace'?' · 選擇替補':' · 攻擊回合');
}
export function spectatorAction(a,d){
 const name=d?.[a.side]?.name||'玩家';
 if(a.action==='attack')return name+'｜'+(a.character||'角色')+' 使用 '+(a.skill||'招式')+' · '+(a.success?'成功（基礎傷害 '+(a.damage??0)+'）':'失敗')+(a.dice===true?' · 骰子成功':a.dice===false?' · 骰子失敗':'')+(a.weakness_damage>0?' · 弱點實際追加 '+a.weakness_damage:'')+(a.base_immune?' · 基礎傷害免疫':'')+(a.chain_count>1?' · 連擊 '+a.chain_count:'')+(a.knockout?' · K.O.':'')+(a.simultaneous_miss?' · 同時倒下規則：攻擊無效':'');
 return name+'｜'+(a.action==='forced_swap'?'強制替補':'交換角色')+' '+(a.from||'')+' → '+(a.to||'');
}
