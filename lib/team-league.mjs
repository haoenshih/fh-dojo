export const TEAM_THEMES={violet:'暮紫星域',ice:'極寒晶體',flame:'赤焰',gold:'黃金榮耀',forest:'青森',shadow:'暗影'};
export const TEAM_EMBLEMS={shield:'盾',crown:'王',bolt:'雷',star:'星',flame:'炎',blade:'刃',dragon:'龍',crystal:'晶'};
export const TEAM_MODES={fixed:'多人對抗',wheel:'車輪戰',captain:'隊長決戰（4+1）',mixed:'混合競技（5人）'};
export const TEAM_STATES={challenged:'等待接受',lineup:'秘密排陣',running:'進行中',finished:'已結束',cancelled:'已取消'};
export const TEAM_ROLES={member:'隊員',elite:'精英',vice:'副隊長'};
export const TEAM_REWARDS=[[1,'基礎戰隊徽章'],[5,'旗幟邊框'],[10,'動態戰隊徽章'],[15,'像素頭像框'],[20,'VS 入場特效'],[30,'傳說旗幟'],[50,'神話稱號與背景']];
export const TEAM_ACHIEVEMENTS=[['first_win','戰場新星','首場有效勝利'],['sweep','完全制霸','五人制零封對方'],['comeback','逆轉軍團','落後兩場逆轉勝'],['streak10','不敗傳說','有效對抗連勝10場'],['wins100','百戰軍團','累計100場有效勝利'],['cross10','跨館征服者','擊敗10個不同代表道館的戰隊']];
const bands=[[0,'青銅'],[100,'白銀'],[250,'黃金'],[500,'白金'],[900,'鑽石'],[1500,'傳奇'],[2300,'宗師'],[3500,'王者'],[5000,'神話']];
export function teamTier(points,thresholds=bands.map(([n])=>n)){return bands.filter(([n],i)=>Number(points)>=thresholds[i]).at(-1)?.[1]||'青銅'}
export function teamLevel(xp){const n=Math.max(0,Number(xp)||0),level=Math.min(50,1+Math.floor(Math.sqrt(n/50))),start=50*(level-1)**2,next=50*level**2;return {level,xp:n,start,next,percent:level===50?100:Math.min(100,(n-start)/(next-start)*100)}}
export function validLineup(ids,size){return ids.length===size&&ids.every(Boolean)&&new Set(ids).size===size}
