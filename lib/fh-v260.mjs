export const PIXEL_FX={
 magma:['熔岩暴君','ember','#ff7138','#ffe28a'],frost:['極地冰皇','ocean','#82e6ff','#eefbff'],storm:['雷霆戰神','violet','#a28dff','#f9ff83'],jade:['翡翠龍魂','mint','#4dda9c','#ddff9c'],solar:['日曜神冠','gold','#ffb84b','#fff5b1'],lunar:['月影幻境','violet','#bba2ff','#eaf0ff'],cosmic:['宇宙裂界','violet','#ac70ff','#5cddff'],neon:['電幻駭客','ocean','#3bf3de','#fd50bc'],rosefire:['緋紅鳳翼','rose','#ff6c94','#ffe4a1'],void:['深淵魔晶','violet','#9b77f1','#ff80ce']
};
export const BACKGROUNDS={equipment:'已裝備背景',volcano:'熔岩競技場',city:'霓虹都市',forest:'翡翠森林',palace:'王者殿堂',space:'星際之境',dojo:'夕照道館'};
export const pixelEffect=r=>Object.hasOwn(PIXEL_FX,r?.effect)?r.effect:null;
export const pixelArt=r=>pixelEffect(r)?'/fh-pixel/'+r.effect+'.png':null;
export const progressPercent=a=>a.earned?100:Math.max(0,Math.min(100,Math.floor(100*(Number(a.progress)||0)/Math.max(1,Number(a.target)||1))));
export function achievementRows(rows,{status='all',sport='all',search=''}={}){
 const q=search.trim().toLocaleLowerCase();
 return rows.filter(a=>(status==='all'||(status==='earned'?a.earned:!a.earned))&&(sport==='all'||a.sport===(sport==='general'?'all':sport))&&(!q||[a.name,a.description,...(a.rewards||[]).map(r=>r.name)].join(' ').toLocaleLowerCase().includes(q))).sort((a,b)=>Number(b.earned)-Number(a.earned)||progressPercent(b)-progressPercent(a)||a.name.localeCompare(b.name,'zh-Hant'));
}
export const BROADCAST_MODES={auto:'自動切換',intro:'選手入場',score:'動態比分',bracket:'賽制對戰圖',results:'完賽結果',awards:'頒獎典禮',break:'中場休息',stations:'所有場地'};
export function broadcastScene(data,model,config={}){
 const event=data.event,mode=Object.hasOwn(BROADCAST_MODES,config.mode)?config.mode:'auto',station=(mode==='auto'?model.stations.find(s=>s.station===Number(config.station)&&s.current)||model.stations.find(s=>s.current):model.stations.find(s=>s.station===Number(config.station)))||model.stations.find(s=>s.last)||model.stations[0];
 const explicitly=mode!=='auto'&&model.rows.find(r=>r.id===config.row_id&&r.station===station?.station);
 const row=explicitly||station?.current||station?.last||null;
 const actual=mode==='auto'?(event.status==='finished'?'awards':event.status==='open'?'bracket':!row?'stations':'score'):mode;
 return {mode:actual,row,station,seconds:config.until_at?Math.max(0,Math.ceil((Date.parse(config.until_at)-Date.now())/1000)):0};
}
export const scoreChange=(old,value)=>typeof old==='number'&&typeof value==='number'&&old!==value?value-old:0;
