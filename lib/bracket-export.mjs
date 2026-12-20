import {BRACKET,singleBracket,bracketPath} from './single-bracket.mjs';
import {MATCH_TREE,matchTree,matchPath} from './match-tree.mjs';
import {TREE,heatTree,heatLinkPath} from './heat-tree.mjs';
export function exportModel({event,matches=[],heats=[],entries=[],registered,name=id=>id,draw=null}){
 const multi=event.participant_mode==='multi',single=!multi&&singleBracket(event,matches,registered,draw),g=single|| (multi?heatTree(heats,entries,event):matchTree(matches,event));
 const width=single?BRACKET.card:multi?TREE.card:MATCH_TREE.card;
 return {width:g.width,height:g.height,title:event.name||'FH 道館賽',subtitle:event.status==='open'?'籤表預覽':event.status==='finished'?'完賽籤表':'即時對戰籤表',columns:g.columns.map(c=>({label:c.label,x:c.x,nodes:c.nodes.map(n=>({x:n.x,y:n.y,width,height:single?BRACKET.height:multi?n.height:MATCH_TREE.height,head:n.champion?'冠軍':single?'':multi?'第 '+n.heat.position+' 組 · '+n.heat.station+' 號台':'第 '+n.match.position+' 場 · '+n.match.station+' 號台',rows:n.champion?[{label:name(n.champion),score:'',winner:true}]:n.players.map(p=>{const id=multi?p.player_id:p.id;return {label:id?name(id):single?(n.bye?'輪空・直接晉級':n.round===1&&single.preview?'空位':'待定'):'輪空',score:p.score??'—',winner:multi?p.advanced:single?!!id&&n.match?.winner===id:p.outcome==='win'}})}))})),links:g.links.map(l=>({d:single?bracketPath(l):multi?heatLinkPath(l):matchPath(l),color:single?(l.confirmed?'#57dfb4':'#8295b6'):multi?'#57dfb4':l.outcome==='loss'?'#ff9a9d':l.outcome==='bye'?'#8cc7fb':'#57dfb4',dashed:!!single&&!l.confirmed}))};
}
export async function saveBracketPNG(model){
 if(!model.columns.length)throw Error('目前沒有可匯出的籤表');
 const header=72,w=Math.max(model.width,360),h=model.height+header,scale=Math.min(1.5,8192/Math.max(w,h),Math.sqrt(20000000/(w*h)));
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale);
 const c=canvas.getContext('2d');if(!c)throw Error('瀏覽器不支援圖片匯出');
 c.scale(scale,scale);c.fillStyle='#101b2e';c.fillRect(0,0,w,h);c.font='bold 23px sans-serif';c.fillStyle='#f4f6ff';c.fillText(model.title,14,32,w-28);c.font='14px sans-serif';c.fillStyle='#b8d2e9';c.fillText('FH 道館賽 · '+model.subtitle,14,55,w-28);c.translate(0,header);
 for(const l of model.links){c.strokeStyle=l.color;c.lineWidth=2.5;c.setLineDash(l.dashed?[5,3]:[]);c.stroke(new Path2D(l.d))}c.setLineDash([]);
 for(const col of model.columns){c.font='bold 16px sans-serif';c.fillStyle='#94dfed';c.fillText(col.label,col.x+3,29);
  for(const n of col.nodes){c.fillStyle='#24334e';c.fillRect(n.x,n.y,n.width,n.height);c.strokeStyle='#7184a4';c.strokeRect(n.x,n.y,n.width,n.height);let y=n.y,hh=n.head?34:0;
   if(n.head){c.font='bold 13px sans-serif';c.fillStyle='#c7d7ed';c.fillText(n.head,n.x+8,y+21,n.width-16);y+=hh}
   const rowH=(n.height-hh)/Math.max(n.rows.length,1);
   for(const row of n.rows){if(row.winner){c.fillStyle='#204c49';c.fillRect(n.x+1,y,n.width-2,rowH)}c.fillStyle=row.winner?'#9affe0':'#f3f5ff';c.font='bold 14px sans-serif';c.fillText(row.label||'選手',n.x+8,y+rowH*.67,n.width-65);c.textAlign='right';c.fillText(String(row.score),n.x+n.width-8,y+rowH*.67,45);c.textAlign='left';y+=rowH}
  }
 }
 const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('無法建立圖片')),'image/png'));
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=(model.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,80)||'FH')+'-籤表.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
