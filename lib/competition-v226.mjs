export const RANK_COLORS=['#ce9058','#b8c9de','#f7c65a','#74d9c5','#69b7ff','#c6a0ff','#ff8c9c','#ffdf78'];
export const DEFAULT_TIERS=['青銅','白銀','黃金','白金','鑽石','大師','宗師','傳說'].map((name,i)=>({name,min:[0,1100,1200,1300,1450,1600,1800,2000][i],image_path:null}));
export const defaultRule=()=>({algorithm:'fixed',elo_k:32,pair_limit:3,daily_gain_cap:0,min_account_days:0,casual_mode:'review',achievement_scope:'ranked',tiers:DEFAULT_TIERS.map(t=>({...t}))});
export function division(points,tiers=DEFAULT_TIERS){
 const val=Number(points);if(!Number.isFinite(val)||!tiers?.length)return null;
 let idx=0;for(let i=0;i<tiers.length;i++)if(val>=Number(tiers[i].min))idx=i;
 const t=tiers[idx],start=Number(t.min),end=idx<tiers.length-1?Number(tiers[idx+1].min):start+Math.max(3,start-Number(tiers[idx-1]?.min??0));
 const span=end-start, thresholds=[start,start+Math.ceil(span/3),start+Math.ceil(span*2/3),end];
 let sub=val>=thresholds[2]?2:val>=thresholds[1]?1:0;
 const next=idx===tiers.length-1&&sub===2?null:thresholds[sub+1],base=thresholds[sub];
 return {...t,idx,sub,label:t.name+' '+['III','II','I'][sub],color:RANK_COLORS[idx],next,progress:next===null?100:Math.max(0,Math.min(100,100*(val-base)/(next-base)))};
}
export function rankChange(previous,current,tiers){if(previous==null||current==null)return null;const a=division(previous,tiers),b=division(current,tiers);if(!a||!b)return null;const diff=b.idx*3+b.sub-a.idx*3-a.sub;return diff===0?null:{kind:diff>0?'up':'down',from:a.label,to:b.label}}
export const eloDelta=(a,b,k=32,outcome=1)=>Math.sign(outcome-1/(1+10**((b-a)/400)))*Math.round(Math.abs(k*(outcome-1/(1+10**((b-a)/400)))));
