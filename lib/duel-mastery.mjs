export const ELEMENTS=['草','火','水','雷','無','超','格','惡','鋼','飛','龍'];
export const ELEMENT_ICON_FILES={'草':'grass','火':'fire','水':'water','雷':'electric','無':'neutral','超':'psychic','格':'fighting','惡':'dark','鋼':'steel','飛':'flying','龍':'dragon'};
export const elementIcon=element=>ELEMENT_ICON_FILES[element]?'/fh-elements/'+ELEMENT_ICON_FILES[element]+'.webp':null;
export const elementLabel=element=>element==='雷'?'電（雷）':element;
export const ELEMENT_COLORS={'草':'#7be27a','火':'#ff9a55','水':'#57bfff','雷':'#ffe768','無':'#c3c7dc','超':'#e598ff','格':'#ff8c8c','惡':'#ac8ee4','鋼':'#c2e0ed','飛':'#99f1e8','龍':'#efb0ff'};
export const DEFAULT_MILESTONES=[1,10,20,30,50,70,100];
export const MASTERY_NAMES=['初始','熟練','精英','大師','宗師','傳奇','覺醒'];
export const WEAKNESS_BONUS=20;
export function weaknessBonus(skill,target,success=true){return success&&!skill?.ignore_weakness&&ELEMENTS.includes(skill?.element)&&skill.element===target?.weakness?WEAKNESS_BONUS:0}
export function tierFor(level,thresholds=DEFAULT_MILESTONES){let tier=0;for(let i=0;i<thresholds.length;i++)if(Number(level)>=thresholds[i])tier=i;return tier}
export function masteryLevel(xp,perLevel=1000,max=100){return Math.min(max,1+Math.floor(Math.max(0,Number(xp)||0)/Math.max(1,perLevel)))}
export function validIcon(path){return path==null||/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(path)}
export const PRIZES={16:[18,11,8,5,2,0],32:[35,20,14,7,4,1,0]};
export function prizeRows(size){return (PRIZES[size]||[]).map((points,i)=>({place:i<4?['冠軍','亞軍','季軍','殿軍'][i]:[8,16,32][i-4]+' 強止步',people:i<4?1:2**(i-2),points}))}
export const prizeTotal=size=>prizeRows(size).reduce((n,r)=>n+r.people*r.points,0);
