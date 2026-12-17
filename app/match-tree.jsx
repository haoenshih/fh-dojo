'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {MATCH_TREE as G,matchTree,matchPath} from '../lib/match-tree.mjs';
import './match-tree.css';
import BracketExport from './bracket-export.jsx';
import SingleBracket from './single-bracket.jsx';
import {singleBracket} from '../lib/single-bracket.mjs';
const LABEL={win:'勝',loss:'敗',bye:'輪空',pending:'待定',champion:'冠軍'};
export default function MatchTree(props){
 const graph=singleBracket(props.event,props.matches,props.registered,props.draw);
 return <>{graph?<SingleBracket graph={graph} name={props.name} projection={props.projection}/>:<ConnectedMatchTree {...props}/>}<BracketExport {...props}/></>;
}
function ConnectedMatchTree({event,matches,name,projection=false}){
 const graph=useMemo(()=>matchTree(matches,event),[matches,event]);
 const viewport=useRef(null),[width,W]=useState(0),[mode,Z]=useState('auto'),[player,P]=useState('');
 useEffect(()=>{P('')},[event?.id]);
 useEffect(()=>{const el=viewport.current;if(!el)return;const resize=()=>W(el.clientWidth-4);resize();if(typeof ResizeObserver==='undefined'){window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)}const ro=new ResizeObserver(resize);ro.observe(el);return()=>ro.disconnect()},[!!graph.columns.length]);
 const active=graph.players.includes(player)?player:'';
 const n=id=>name(id)||'選手';
 const scale=mode==='auto'?Math.max(.65,Math.min(1,(width||graph.width)/graph.width)):mode;
 const league=['swiss','round_robin'].includes(event?.format);
 const latest=graph.columns.at(-1);
 if(!latest)return <div className="mt-empty">等待賽務抽籤及安排第一輪。</div>;
 return <section className={'mt-tree '+(projection?'mt-project':'')} aria-label={league?'選手跨輪對戰路線圖':'淘汰賽晉級樹狀圖'}>
  <div className="mt-toolbar"><div className="mt-legend"><span><i className="win"/>勝出路線</span><span><i className="loss"/>敗後續賽路線</span><span><i className="bye"/>輪空路線</span>{graph.columns.at(-1).nodes[0].champion&&<span><i className="champion"/>冠軍</span>}</div><div className="mt-control"><label>追蹤選手 <select aria-label="追蹤選手" value={active} onChange={e=>P(e.target.value)}><option value="">全部路線</option>{graph.players.map(id=><option key={id} value={id}>{n(id)}</option>)}</select></label>{[['auto','適合寬度'],[1,'100%'],[1.25,'125%']].map(([v,label])=><button type="button" key={v} className="secondary" aria-pressed={mode===v} onClick={()=>Z(v)}>{label}</button>)}</div></div>
  {event.format==='single'&&<p className="mt-note">依實際抽籤、輪空及復活安排呈現晉級路線；未排定的配對不預畫。</p>}
  {league&&<p className="mt-note">{event.format==='swiss'?'瑞士制':'分組循環賽'}：連線代表同一選手的實際跨輪配對，敗者仍可繼續參賽。</p>}
  {event.status==='running'&&latest.nodes.every(x=>x.match?.status==='done')&&<p className="mt-note">等待下一輪安排／結算；尚未排定的配對不會預畫。</p>}
  <div className="mt-viewport" ref={viewport} tabIndex={0} aria-label="可捲動的連線式對戰表"><div className="mt-size" style={{width:graph.width*scale,height:graph.height*scale}}><div className="mt-canvas" style={{width:graph.width,height:graph.height,transform:`scale(${scale})`}}>
   <svg className="mt-wires" width={graph.width} height={graph.height} viewBox={`0 0 ${graph.width} ${graph.height}`} aria-hidden="true">{[...graph.links].sort((a,b)=>Number(a.player===active)-Number(b.player===active)).map((l,i)=><g key={i} className={'mt-link '+l.outcome+(active&&active!==l.player?' mt-dim':'')}><path className="mt-outline" d={matchPath(l)}/><path className="mt-path" d={matchPath(l)}/><circle cx={l.x1+2} cy={l.y1} r="3.4"/><circle cx={l.x2-4} cy={l.y2} r="3.4"/></g>)}</svg>
   {graph.columns.map(c=><div key={c.round}><h4 className="mt-column" style={{left:c.x,width:G.card}}>{c.label}<small>{c.nodes[0].champion?'':c.nodes.length+' 場'}</small></h4>{c.nodes.map(m=><article className={'mt-node '+(m.champion?'mt-champ':m.match.status==='done'?'mt-done':'mt-wait')+(active&&!m.players.some(p=>p.id===active)?' mt-dim':'')} key={m.id} style={{left:m.x,top:m.y,width:G.card,height:G.height}}>{m.champion?<><span>🏆 賽事冠軍</span><strong title={n(m.champion)}>{n(m.champion)}</strong></>:<><div className="mt-head"><span><b>{m.match.group_name||'第 '+m.match.position+' 場'}</b><small>{m.match.station} 號台 · 第 {m.match.position} 場</small></span><span>{m.match.status==='done'?'已完成':'待計分'}</span></div>{m.players.map((p,i)=><button disabled={!p.id} type="button" key={i} title={p.id?n(p.id):'輪空'} className={'mt-player '+p.outcome+(active&&active===p.id?' mt-selected':'')} aria-pressed={!!p.id&&active===p.id} onClick={()=>P(old=>old===p.id?'':p.id)}><span>{p.id?n(p.id):'輪空'}</span><strong>{p.score??'—'}</strong><small>{p.id?LABEL[p.outcome]:''}</small></button>)}</>}</article>)}</div>)}
  </div></div></div>
 </section>
}
