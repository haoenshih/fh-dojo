'use client';
import {useMemo,useState,useEffect,useRef} from 'react';
import {heatTree,heatLinkPath,TREE} from '../lib/heat-tree.mjs';
import './heat-tree.css';
import BracketExport from './bracket-export.jsx';
export default function HeatTree({event,heats,entries,name,projection=false}){
 const graph=useMemo(()=>heatTree(heats,entries,event),[heats,entries,event]);
 const viewport=useRef(null),[viewWidth,setWidth]=useState(0),[zoom,setZoom]=useState('auto'),[focus,setFocus]=useState(null);
 useEffect(()=>{const el=viewport.current;if(!el)return;const update=()=>setWidth(el.clientWidth-2);update();const ro=new ResizeObserver(update);ro.observe(el);return()=>ro.disconnect()},[!!graph.columns.length]);
 useEffect(()=>{setFocus(null)},[event?.id]);
 const scale=zoom==='auto'?Math.max(.65,Math.min(1,(viewWidth||graph.width)/graph.width)):zoom;
 const actualName=id=>name(id)||'選手';
 if(!graph.columns.length)return <div className="ht-empty">等待賽務安排第一輪分組。</div>;
 const highlighted=new Set(focus?[focus,...graph.links.filter(l=>l.from===focus||l.to===focus).flatMap(l=>[l.from,l.to])]:[]);
 const final=graph.columns.at(-1);
 const nextPending=event.status==='running'&&final.nodes.every(n=>n.heat?.status==='done');
 return <section className={'ht-tree '+(projection?'ht-projection':'')} aria-label="多人賽分組晉級樹狀圖">
  <div className="ht-toolbar"><div className="ht-legend"><span><i className="ht-dot advance"/>晉級</span><span><i className="ht-dot out"/>淘汰</span><span><i className="ht-dot pending"/>待確認</span><span><i className="ht-line"/>已確認晉級路徑</span></div><div className="ht-controls" aria-label="樹狀圖縮放">{[['auto','適合寬度'],[1,'100%'],[1.25,'125%']].map(([v,label])=><button type="button" key={v} className="secondary" aria-pressed={zoom===v} onClick={()=>setZoom(v)}>{label}</button>)}{focus&&<button type="button" className="secondary" onClick={()=>setFocus(null)}>取消選取</button>}</div></div>
  {focus&&<div className="ht-focus" role="status">{graph.links.filter(l=>l.from===focus||l.to===focus).length?graph.links.filter(l=>l.from===focus||l.to===focus).map(l=>{const from=graph.columns.flatMap(c=>c.nodes).find(n=>n.id===l.from),to=graph.columns.flatMap(c=>c.nodes).find(n=>n.id===l.to);return <div key={l.from+'-'+l.to}>{from.heat?'第 '+from.heat.round+' 輪 '+from.heat.position+' 組':'冠軍'} → {to.champion?'冠軍':'第 '+to.heat.round+' 輪 '+to.heat.position+' 組'}：{l.players.map(actualName).join('、')}</div>}):'此組尚無已確認的連線'}</div>}
  {nextPending&&<p className="ht-next">本輪已確認，等待賽務產生下一輪／結算。下一輪分組未產生前不預畫連線。</p>}
  <div className="ht-viewport" ref={viewport} tabIndex={0} aria-label="可水平及垂直捲動的晉級表">
   <div style={{width:graph.width*scale,height:graph.height*scale}} className="ht-size"><div className="ht-canvas" style={{width:graph.width,height:graph.height,transform:`scale(${scale})`}}>
    <svg className="ht-wires" width={graph.width} height={graph.height} viewBox={`0 0 ${graph.width} ${graph.height}`} aria-hidden="true">{graph.links.map(l=><g key={l.from+'-'+l.to} className={focus&&l.from!==focus&&l.to!==focus?'ht-muted':''}><path d={heatLinkPath(l)} strokeWidth={Math.min(7,2+l.players.length)}><title>{l.players.map(actualName).join('、')}</title></path><circle cx={l.x2-3} cy={l.y2} r={4}/></g>)}</svg>
    {graph.columns.map(c=><div key={c.round} className="ht-col"><h4 style={{left:c.x,width:TREE.card}}>{c.label}{!c.nodes[0].champion&&<small>{c.nodes.length} 組</small>}</h4>{c.nodes.map(n=><article key={n.id} className={'ht-card '+(n.champion?'ht-champion':n.heat.status==='done'?'ht-done':'ht-wait')+(focus&&!highlighted.has(n.id)?' ht-muted':'')} style={{left:n.x,top:n.y,width:TREE.card,height:n.height}}>
     {n.champion?<><span>🏆 賽事冠軍</span><strong title={actualName(n.champion)}>{actualName(n.champion)}</strong></>:<><button type="button" className="ht-head" onClick={()=>setFocus(f=>f===n.id?null:n.id)} aria-pressed={focus===n.id}><span><b>第 {n.heat.position} 組</b><small>{n.heat.station} 號台 · 前 {n.heat.advance_count} 名晉級</small></span><span className="ht-status">{n.heat.status==='done'?'已完成':'待計分'}</span></button><div className="ht-players">{n.players.map(p=><div key={p.player_id} className={'ht-player '+(p.advanced?'ht-advance':n.heat.status==='done'?'ht-out':'')}><span className="ht-place">{n.heat.status==='done'&&p.place!=null?'#'+p.place:'—'}</span><span className="ht-name" title={actualName(p.player_id)}>{actualName(p.player_id)}</span><strong>{p.score??'—'}</strong><span className="ht-result">{p.advanced?'晉級':n.heat.status==='done'?'淘汰':'待定'}</span></div>)}{!n.players.length&&<div className="ht-player">等待名單同步</div>}</div></>}
    </article>)}</div>)}
   </div></div>
  </div>
 </section>
}
