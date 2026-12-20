'use client';
import {useEffect,useRef,useState} from 'react';
import {BRACKET as G,bracketPath} from '../lib/single-bracket.mjs';
import './single-bracket.css';
export default function SingleBracket({graph,name,projection=false}){
 const ref=useRef(null),[width,setWidth]=useState(0),[zoom,setZoom]=useState('auto');
 useEffect(()=>{const el=ref.current;if(!el)return;const resize=()=>setWidth(el.clientWidth-4);resize();if(!window.ResizeObserver){window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)}const ro=new ResizeObserver(resize);ro.observe(el);return()=>ro.disconnect()},[]);
 const scale=zoom==='auto'?Math.max(.72,Math.min(1,(width||graph.width)/graph.width)):zoom;
 const n=id=>name(id)||'選手';
 return <section className={'sb-tree '+(projection?'sb-projection':'')} aria-label="單淘汰晉級籤表">
  <div className="sb-tools"><div><strong>單淘汰　{graph.count} 人{graph.preview?'籤表預覽':'晉級籤表'}</strong><p>{graph.published?'已公開抽籤結果，等待正式開賽。':graph.preview?(Number.isInteger(graph.registered)?`目前報名 ${graph.registered}/${graph.count} 人，`:'')+'開賽抽籤後填入選手。':'選手及比分依實際抽籤與裁判紀錄更新。'}</p></div><div className="sb-zoom">{[['auto','適合寬度'],[1,'100%'],[1.25,'125%']].map(([v,l])=><button key={v} type="button" className="secondary" aria-pressed={zoom===v} onClick={()=>setZoom(v)}>{l}</button>)}</div></div>
  {!graph.fixed&&graph.preview&&<p className="sb-warning">容量示意：含輪空或復活時，正式籤表依實際配對更新，灰色線並非固定晉級路線。</p>}
  <div className="sb-legend"><span><i/>預定路線</span><span><i className="confirmed"/>已確認晉級</span><span>橫向捲動查看決賽</span>{graph.champion&&<b>冠軍：{n(graph.champion)}</b>}</div>
  <div className="sb-scroll" ref={ref} tabIndex={0} aria-label="可左右及上下捲動的單淘汰籤表"><div className="sb-size" style={{width:graph.width*scale,height:graph.height*scale}}><div className="sb-canvas" style={{width:graph.width,height:graph.height,transform:`scale(${scale})`}}>
   <svg className="sb-wires" width={graph.width} height={graph.height} aria-hidden="true">{graph.links.map(l=><path key={l.key} d={bracketPath(l)} className={l.confirmed?'confirmed':''}/>)}</svg>
   {graph.columns.map(c=><div key={c.label+c.x}><h4 className="sb-column" style={{left:c.x,width:G.card}}>{c.label}<small>{c.nodes.length} 場</small></h4>{c.nodes.map(m=><article key={m.key} className={'sb-match '+(m.match?.status==='done'?'done':'')} style={{left:m.x,top:m.y,width:G.card,height:G.height}} aria-label={`第 ${m.round} 輪第 ${m.position} 場`}>
     {m.players.map((p,i)=><div key={i} className={'sb-row '+(!p.id?'empty':m.match?.status==='done'&&m.match.winner===p.id?'winner':'')}><span title={p.id?n(p.id):undefined}>{p.id?n(p.id):m.bye?'輪空・直接晉級':m.round===1&&graph.preview?'空位':'待定'}</span><b>{p.id?p.score??'—':'—'}</b></div>)}
    </article>)}</div>)}
  </div></div></div>
 {graph.bronze&&<div className="panel"><h4>季軍賽</h4><p>{n(graph.bronze.a)} · {graph.bronze.score_a} : {graph.bronze.score_b} · {n(graph.bronze.b)}</p>{graph.bronze.winner&&<strong>季軍：{n(graph.bronze.winner)}</strong>}</div>}
 </section>
}
