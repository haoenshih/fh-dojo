'use client';
import {useEffect,useState} from 'react';
import {eligible,validDraw,shuffleDraw,swapSlots,podium,firstKnockoutPairs} from '../lib/draw.mjs';
import {screenHref} from '../lib/projection.mjs';
import './live-v229.css';

export function usePublishedDraw(db,eventId,enabled){
 const [state,S]=useState({id:null,row:null,error:''});
 useEffect(()=>{if(!db||!eventId||!enabled)return;let stopped=false,seq=0;
 async function load(){const n=++seq;const {data,error}=await db.from('fh_event_draws').select('event_id,slots,seeds,revision,published_at').eq('event_id',eventId).maybeSingle();if(!stopped&&n===seq)S({id:eventId,row:data||null,error:error?.message||''})}
 load();const timer=setInterval(load,8000);
 const ch=db.channel('fh-draw-'+eventId+'-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'*',schema:'public',table:'fh_event_draws',filter:'event_id=eq.'+eventId},load).subscribe();
 return()=>{stopped=true;clearInterval(timer);db.removeChannel(ch)};
 },[db,eventId,enabled]);
 return state.id===eventId?state:{row:null,error:''};
}
export function DrawReveal({draw,entries,name,projection=false}){
 if(!draw)return <div className="lv-empty">等待主辦人公開抽籤結果。</div>;
 if(!validDraw(draw.slots,eligible(entries)))return <div className="lv-empty">報到名單已更新，等待重新抽籤。</div>;
 return <section className={'lv-draw-reveal '+(projection?'lv-draw-project':'')} aria-label="公開抽籤結果"><div className="lv-section-head"><h3>公開抽籤結果</h3><span>第 {draw.revision} 版 · {draw.slots.length} 位</span></div><div className="lv-draw-grid" key={draw.event_id+':'+draw.revision}>{firstKnockoutPairs(draw.slots).map(({a,b},j)=><article key={a} style={{animationDelay:Math.min(j*110,1800)+'ms'}}><small>第 {j+1} 場{!b?' · 輪空':''}</small>{[a,b].map((id,i)=><div key={i}><span>{id?name(id):'輪空'}</span>{draw.seeds?.includes(id)&&<b>種子 {draw.seeds.indexOf(id)+1}</b>}</div>)}</article>)}</div></section>
}
export default function DrawCenter({db,event,entries,name,refresh}){
 const state=usePublishedDraw(db,event.id,true),published=state.row;
 const ids=eligible(entries),key=ids.join(',');
 const [slots,S]=useState([]),[seeds,T]=useState([]),[selected,X]=useState(-1),[error,E]=useState(''),[busy,B]=useState(false),[base,V]=useState(0),[motion,M]=useState(0),[message,Q]=useState('');
 useEffect(()=>{S([]);T([]);X(-1);V(0);E('');Q('')},[key]);
 const valid=validDraw(slots,ids),current=published?.revision||0;
 const same=valid&&current===base&&JSON.stringify(slots)===JSON.stringify(published?.slots)&&JSON.stringify(seeds)===JSON.stringify(published?.seeds);
 function load(){if(!published||!validDraw(published.slots,ids)){E('目前沒有符合報到名單的公開籤表');return}S(published.slots);T(published.seeds||[]);V(current);X(-1);E('');Q('已載入公開籤表')}
 function shuffle(){try{S(shuffleDraw(ids,seeds));X(-1);M(x=>x+1);V(current);E('');Q('抽籤完成，尚未公開')}catch(e){E(e.message)}}
 async function action(start){
  if(busy)return;
  if(!valid||base!==current){E('籤表已變更，請重新讀取或抽籤');return}
  if(start&&!same)return;
  if(!confirm(start?'依已公開籤表開賽，並直接建立第一輪？':'公開這版抽籤結果？觀眾投影將同步更新。'))return;
  B(true);E('');
  try{const {data,error}=await db.rpc(start?'fh_start_draw':'fh_publish_draw',start?{p_event:event.id,p_expected:base}:{p_event:event.id,p_slots:slots,p_seeds:seeds,p_expected:base});if(error)throw error;if(start)await refresh();else{V(data);Q('已公開，等待同步最新版本');}}
  catch(e){E(e.message||String(e))}finally{B(false)}
 }
 return <section className="lv-draw-editor"><div className="lv-section-head"><div><h3>抽籤管理</h3><p>已報到 {ids.length} 位 · {published?'公開第 '+current+' 版':'尚未公開'}</p></div><a className="screen-launch" href={screenHref(event.id,'all','draw')} target="_blank" rel="noopener noreferrer">公開抽籤投影 ↗</a></div>
 {state.error&&<div role="alert" className="error">無法讀取抽籤資料：{state.error}</div>}{error&&<div role="alert" className="error">{error}</div>}{message&&<p role="status">{message}</p>}
 <p>種子按加入順序編號。隨機抽籤會將種子分散；之後可點兩個籤位交換。未滿完整淘汰籤表的空位全部安排在首輪，輪空者直接晉級，不需計分。</p>
 <div className="lv-seeds">{ids.map(id=><button type="button" key={id} className="secondary" disabled={busy} aria-pressed={seeds.includes(id)} onClick={()=>{T(s=>s.includes(id)?s.filter(x=>x!==id):[...s,id]);S([]);X(-1);Q('種子已調整，請重新抽籤')}}>{seeds.includes(id)?'種子 '+(seeds.indexOf(id)+1)+' · ':''}{name(id)}</button>)}</div>
 <div className="lv-actions"><button disabled={busy||ids.length<2||!!state.error} onClick={shuffle}>{slots.length||published?'重新隨機抽籤':'隨機抽籤'}</button><button className="secondary" disabled={busy||!published} onClick={load}>載入已公開籤表</button></div>
 {valid&&<><div className="lv-slot-grid" key={motion}>{slots.map((id,i)=><button key={i} disabled={busy} type="button" className="secondary" aria-pressed={selected===i} style={{animationDelay:Math.min(i*45,1100)+'ms'}} onClick={()=>{if(selected===-1)X(i);else{S(s=>swapSlots(s,selected,i));X(-1);Q('籤位已調整，請重新公開')}}}><small>籤位 {i+1} · 第 {firstKnockoutPairs(slots).findIndex(m=>m.a===id||m.b===id)+1} 場{firstKnockoutPairs(slots).some(m=>m.a===id&&!m.b)?' · 輪空':''}</small><strong>{name(id)}</strong>{seeds.includes(id)&&<small>種子 {seeds.indexOf(id)+1}</small>}</button>)}</div><div className="lv-actions"><button disabled={busy||same||base!==current||!!state.error} onClick={()=>action(false)}>公開目前籤表</button><button disabled={busy||!same||!!state.error} onClick={()=>action(true)}>確認開賽・鎖定籤表</button></div></>}
 </section>
}
export function Podium({event,matches,name}){const results=podium(event,matches);if(!results.length)return null;return <section className="lv-podium" aria-label="頒獎台">{results.map(r=><article key={r.id} className={'lv-place place-'+r.place}><span>{r.place===1?'冠軍':r.place===2?'亞軍':r.place===4?'殿軍':(event.prize_awarded_at||event.event_points_v2)?'季軍':'並列季軍'}</span><strong>{r.place===1?'🏆 ':r.place===2?'🥈 ':r.place===3?'🥉 ':''}{name(r.id)}</strong>{r.points!=null&&<small>+{r.points} 競技積分</small>}</article>)}</section>}
export function BotDraw({t,name,busy,publish}){
 const ids=eligible(t.entries),key=ids.join(',');const [slots,S]=useState([]),[seeds,T]=useState([]),[pick,P]=useState(-1),[version,V]=useState(0);
 useEffect(()=>{S([]);T([]);P(-1)},[key]);
 return <section className="lv-draw-editor"><div className="lv-section-head"><h3>BOT 抽籤模擬</h3><span>測試專用，不公開至正式網站</span></div><p>選擇種子，抽籤後點擊兩個籤位交換，再公開測試籤表。</p><div className="lv-seeds">{ids.map(id=><button key={id} className="secondary" disabled={busy} aria-pressed={seeds.includes(id)} onClick={()=>{T(x=>x.includes(id)?x.filter(y=>y!==id):[...x,id]);S([]);P(-1)}}>{seeds.includes(id)?'種子 '+(seeds.indexOf(id)+1)+' · ':''}{name(id)}</button>)}</div><button disabled={busy||ids.length<2} onClick={()=>{S(shuffleDraw(ids,seeds));P(-1);V(v=>v+1)}}>隨機抽籤／重抽</button>{validDraw(slots,ids)&&<><div className="lv-slot-grid" key={version}>{slots.map((id,i)=><button key={i} className="secondary" aria-pressed={i===pick} disabled={busy} onClick={()=>{if(pick===-1)P(i);else{S(s=>swapSlots(s,pick,i));P(-1)}}}><small>籤位 {i+1}</small>{name(id)}</button>)}</div><button disabled={busy} onClick={()=>publish(slots,seeds,t.draw?.revision||0)}>公開測試籤表</button></>}{t.draw&&<DrawReveal draw={t.draw} entries={t.entries} name={name}/>}</section>
}
