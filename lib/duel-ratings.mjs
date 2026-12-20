export const TIERS=[
 {id:'bronze',label:'青銅',minimum:0,color:'#ce9058',mark:'I'},
 {id:'silver',label:'白銀',minimum:1100,color:'#b8c9de',mark:'II'},
 {id:'gold',label:'黃金',minimum:1200,color:'#f7c65a',mark:'III'},
 {id:'platinum',label:'白金',minimum:1300,color:'#74d9c5',mark:'IV'},
 {id:'diamond',label:'鑽石',minimum:1450,color:'#69b7ff',mark:'V'},
 {id:'master',label:'大師',minimum:1600,color:'#c6a0ff',mark:'VI'},
 {id:'grandmaster',label:'宗師',minimum:1800,color:'#ff8c9c',mark:'VII'},
 {id:'legend',label:'傳說',minimum:2000,color:'#d6ff55',mark:'VIII'}
];
export const tierFor=(points,tiers=TIERS)=>[...tiers].reverse().find(t=>Number(points)>=t.minimum)||tiers[0];
export const tierInfo=id=>TIERS.find(t=>t.id===id)||TIERS[0];
export function tierProgress(points,tiers=TIERS){const p=Number(points),t=tierFor(p,tiers),next=tiers[tiers.indexOf(t)+1];return {tier:t,next,remaining:next?Math.max(0,next.minimum-p):0,percent:next?Math.max(0,Math.min(100,(p-t.minimum)/(next.minimum-t.minimum)*100)):100}}
export const winRate=r=>Number(r?.wins)+Number(r?.losses)>0?(Number(r.wins)/(Number(r.wins)+Number(r.losses))*100).toFixed(1)+'%':'—';
export const signedDelta=n=>Number(n)>0?'+'+n:String(n);
