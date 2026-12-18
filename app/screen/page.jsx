'use client';
import {BroadcastStage} from '../broadcast.jsx';
import {makeTimedFetch,startRefreshLoop} from '../../lib/workspace-load.mjs';
import {useState,useEffect,useRef} from 'react';
import {createClient} from '@supabase/supabase-js';
import {sportOf,modeOf,MODES,ruleLabel} from '../../lib/competition.mjs';
import {FORMATS,STATES} from '../../lib/tournament.mjs';
import {SCREEN_VIEWS,parseScreenParams,screenHref,screenModel,screenName,screenCompetitors,screenFreshness,scoreUnit} from '../../lib/projection.mjs';
import HeatTree from '../heat-tree.jsx';
import MatchTree from '../match-tree.jsx';
import {CallSound} from '../venue.jsx';
import {stationState,bibLabel} from '../../lib/venue.mjs';
import {DrawReveal,Podium} from '../draw-center.jsx';
import {validDraw,eligible} from '../../lib/draw.mjs';
import {loadScreenDirectory,loadScreenEvent} from '../../lib/projection-data.mjs';
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
// No session storage, no Google sign-in, and no write operations on public screens.
const db=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:makeTimedFetch(undefined,12000,3)}}):null;
const demoEvent={id:'e1',name:'示範・冬季道館挑戰賽',store_id:'demo-store',sport:'戰鬥陀螺',stations:4,status:'running',participant_mode:'individual',format:'single',score_rule:'points',target_score:4};
const demoMulti={...demoEvent,id:'e2',name:'示範・多人同場晉級賽',participant_mode:'multi',format:'heats',stations:2,heat_size:4,heat_advancers:2};
const demoDirectory={events:[demoEvent,demoMulti],stores:[{id:'demo-store',name:'FH 示範道館'}]};
const demoData={event:demoEvent,store:demoDirectory.stores[0],entries:Array.from({length:8},(_,i)=>({player_id:'p'+i,checked_in:true})),profiles:['疾風','旋刃','烈焰','銀狼','光翼','疾雷','影爪','星辰'].map((display_name,i)=>({id:'p'+i,display_name})),matches:[{id:'m1',station:1,round:1,position:1,group_name:'淘汰賽',a:'p0',b:'p1',score_a:4,score_b:2,status:'done',winner:'p0',finished_at:'2027-01-01T10:00:00Z'},{id:'m2',station:2,round:1,position:2,group_name:'淘汰賽',a:'p2',b:'p3',score_a:2,score_b:1,status:'pending'},{id:'m3',station:3,round:1,position:3,group_name:'淘汰賽',a:'p4',b:'p5',score_a:0,score_b:0,status:'pending'},{id:'m4',station:4,round:1,position:4,group_name:'淘汰賽',a:'p6',b:'p7',score_a:3,score_b:2,status:'pending'}],heats:[],heat_entries:[],event_teams:[]};
const demoMultiData={...demoData,event:demoMulti,matches:[],heats:[
 {id:'h1',round:1,position:1,station:1,advance_count:2,status:'done'},
 {id:'h2',round:1,position:2,station:2,advance_count:2,status:'done'},
 {id:'h3',round:2,position:1,station:1,advance_count:1,status:'pending'}
],heat_entries:[
 ...[0,1,2,3].map((p,i)=>({heat_id:'h1',player_id:'p'+p,score:40-i*5,place:i+1})),
 ...[4,5,6,7].map((p,i)=>({heat_id:'h2',player_id:'p'+p,score:42-i*7,place:i+1})),
 ...[0,4,1,5].map((p,i)=>({heat_id:'h3',player_id:'p'+p,score:[12,16,9,null][i],place:null}))
]};
const displayTime=t=>t?new Date(t).toLocaleTimeString('zh-TW',{timeZone:'Asia/Taipei',hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
const eventTime=t=>t?new Date(t).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const compactName=(data,row)=>screenCompetitors(data,row).map(r=>{const n=data.entries?.find(e=>e.player_id===r.id)?.bib_no;return (n?bibLabel(n)+' ':'')+r.name}).join('／');
function Empty({children}){return <div className="screen-empty">{children}</div>}
function ScoreRows({data,row,multi,compact=false}){
 const people=screenCompetitors(data,row);
 return <div className={'screen-score-rows '+(multi?'multi ':'duel ')+(compact?'compact ':'' )+(people.length>8?'many':'')}>{people.map(p=><div key={p.id} className={'screen-player '+(p.winner?'screen-winner':'')}><span className="screen-player-name">{p.place!=null&&row.status==='done'&&<span className="screen-place">#{p.place} </span>}{data.entries?.find(e=>e.player_id===p.id)?.bib_no&&<small>{bibLabel(data.entries.find(e=>e.player_id===p.id).bib_no)} </small>}{p.name}{p.winner&&<small>{multi?'晉級':'勝出'}</small>}</span><strong>{p.score??'—'}</strong></div>)}</div>
}
function StationCard({data,station,multi,dense=false,onSelect}){
 const row=station.current||station.last;const v=stationState(station,data.calls||[]);
 return <article className={'screen-station '+(!station.current?'idle ':'')+(dense?'dense':'')}>
 <div className="screen-station-head"><div><span className="station-label">{station.station} 號台</span><span className={'venue-call-status '+v.state}>{v.label}</span></div>{onSelect&&<button className="screen-icon-button" aria-label={'放大 '+station.station+' 號台'} onClick={onSelect}>⤢</button>}</div>
 {row?<><div className="screen-match-meta"><span>第 {row.round} 輪 · {multi?'第 '+row.position+' 組':row.group_name||'第 '+row.position+' 場'}</span><span>{multi?'前 '+row.advance_count+' 名晉級':scoreUnit(data.event)}</span></div>
 <ScoreRows data={data} row={row} multi={multi}/>
 {station.current&&station.next?<div className="screen-next"><span>下一場</span><strong>{compactName(data,station.next)}</strong></div>:<div className="screen-next"><span>{station.current?'後續場次':data.event.status==='finished'?'賽事結束':'等待下一場安排'}</span>{station.current&&<strong>{Math.max(0,station.waiting-1)} 場</strong>}</div>}</>:<Empty>等待賽務安排場次</Empty>}
 </article>
}
export default function ScreenPage(){
 const [params,setParams]=useState({event:'',station:'all',view:'stations'}),[ready,setReady]=useState(false),[snap,setSnap]=useState({key:'',value:null,last:0,error:''}),[connected,setConnected]=useState(false),[now,setNow]=useState(0),[search,setSearch]=useState(''),[store,setStore]=useState('all'),[hidden,setHidden]=useState(false),[full,setFull]=useState(false),[auto,setAuto]=useState(false),[notice,setNotice]=useState(''),[share,setShare]=useState('');const reloadRef=useRef(null);
 useEffect(()=>{const read=()=>setParams(parseScreenParams(window.location.search));read();setReady(true);const timer=setInterval(()=>setNow(Date.now()),1000);setNow(Date.now());const onFull=()=>setFull(!!document.fullscreenElement);document.addEventListener('fullscreenchange',onFull);window.addEventListener('popstate',read);return()=>{clearInterval(timer);document.removeEventListener('fullscreenchange',onFull);window.removeEventListener('popstate',read)}},[]);
 function navigate(p,replace=false){const next={...params,...p};setParams(next);window.history[replace?'replaceState':'pushState'](window.history.state,'',screenHref(next.event,next.station,next.view));setShare('');setNotice('')}
 useEffect(()=>{
  if(!ready)return;
  const eventId=params.event;
  if(db&&eventId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)){setConnected(false);setSnap({key:eventId,value:{event:null},last:Date.now(),error:''});return}
  let stopped=false,running=false,channel,loop,heatIds=new Set();
  setConnected(false);setSnap({key:eventId,value:null,last:0,error:''});
  async function refresh(){
   if(stopped||running)return false;running=true;
   try{
    const value=db?(eventId?await loadScreenEvent(db,eventId):await loadScreenDirectory(db)):(eventId?(eventId===demoEvent.id?demoData:eventId===demoMulti.id?demoMultiData:{event:null}):demoDirectory);
    if(!stopped){heatIds=new Set((value.heats||[]).map(h=>h.id));setSnap({key:eventId,value,last:Date.now(),error:''});}return true;
   }catch(e){if(!stopped)setSnap(old=>({key:eventId,value:old.key===eventId?old.value:null,last:old.key===eventId?old.last:0,error:e.message||'讀取失敗'}));return false}
   finally{running=false}
  }
  function schedule(){loop?.request()}
  reloadRef.current=()=>loop?.retry();loop=startRefreshLoop(refresh,{interval:()=>eventId?8000:30000,maxDelay:60000,debounce:250});
  if(db){
   
   channel=db.channel('fh-public-screen-'+(eventId||'directory')+'-'+Math.random().toString(36).slice(2));
   if(eventId){
    for(const table of ['matches','entries','heats','event_teams','fh_event_draws','fh_station_calls','fh_broadcast'])channel.on('postgres_changes',{event:'*',schema:'public',table,filter:'event_id=eq.'+eventId},schedule);
    channel.on('postgres_changes',{event:'*',schema:'public',table:'events',filter:'id=eq.'+eventId},schedule);
    channel.on('postgres_changes',{event:'*',schema:'public',table:'heat_entries'},payload=>{if(heatIds.has(payload.new?.heat_id)||heatIds.has(payload.old?.heat_id))schedule()});
   }else channel.on('postgres_changes',{event:'*',schema:'public',table:'events'},schedule);
   channel.subscribe(status=>{if(!stopped){setConnected(status==='SUBSCRIBED');if(status==='SUBSCRIBED')schedule()}});
  }
  return()=>{stopped=true;reloadRef.current=null;loop?.stop();if(channel)db.removeChannel(channel)}
 },[ready,params.event]);
 const validSnap=snap.key===params.event?snap:{value:null,last:0,error:''},data=validSnap.value,model=params.event&&data?.event?screenModel(data):null;
 const actualStation=model&&Number(params.station)>model.stations.length?'all':params.station;
 const stations=model?(actualStation==='all'?model.stations:model.stations.filter(s=>String(s.station)===actualStation)):[];
 useEffect(()=>{if(!auto||!model||params.view!=='stations')return;const timer=setInterval(()=>{const n=(Number(actualStation)||0)%model.stations.length+1;const next={...params,station:String(n)};setParams(next);window.history.replaceState(window.history.state,'',screenHref(next.event,next.station,next.view))},12000);return()=>clearInterval(timer)},[auto,model?.event.id,model?.stations.length,params.event,params.view,actualStation]);
 const fresh=!db&&data?'fresh':screenFreshness(validSnap.last,now||Date.now(),validSnap.error),connection=!db?'示範模式':fresh==='error'?'更新失敗':fresh==='stale'?'資料可能過期':fresh==='loading'?'連線中':connected?'即時連線':'定時同步';
 async function toggleFullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else setNotice('此瀏覽器不支援網頁全螢幕，請使用瀏覽器全螢幕功能。')}catch{setNotice('無法切換全螢幕，請使用 F11 或瀏覽器選單。')}}
 async function copyLink(){const link=new URL(screenHref(params.event,actualStation,params.view),window.location.origin).href;try{await navigator.clipboard.writeText(link);setNotice('已複製公開投影網址')}catch{setShare(link);setNotice('請手動複製下方網址')}}
 function changeStation(station){setAuto(false);navigate({station,view:'stations'})}
 function showView(view){setAuto(false);navigate({view,station:view==='stations'?actualStation:'all'})}
 const directory=(!params.event&&data?.events?data.events:[]).filter(e=>(store==='all'||e.store_id===store)&&(!search.trim()||e.name.toLowerCase().includes(search.trim().toLowerCase())||sportOf(e).includes(search.trim()))).slice().sort((a,b)=>({running:0,open:1,finished:2}[a.status]??3)-({running:0,open:1,finished:2}[b.status]??3)||String(a.starts_at||'').localeCompare(String(b.starts_at||'')));
 return <div className={'screen-app '+(hidden?'screen-controls-hidden':'')}>
 <div className="screen-top"><a className="screen-logo" href="/">FH <span>道館賽</span></a><div className="screen-heading"><span className="screen-kicker">{model?(data.store?.name||'道館')+' · '+sportOf(data.event):'FH DOJO LEAGUE'}</span><h1>{model?.event.name||'公開賽況投影'}</h1></div><div className="screen-connection"><span className={'screen-link-state '+fresh}>{connection}</span><span>更新 {displayTime(validSnap.last)}</span><strong>{displayTime(now)}</strong></div></div>
 {model&&params.view!=='broadcast'&&<div hidden={hidden} className="venue-sound-control"><CallSound calls={data.calls||[]} stations={model.stations}/></div>}
 {!hidden?<div className="screen-toolbar"><div className="screen-controls">{params.event&&<button className="secondary" onClick={()=>{setAuto(false);navigate({event:'',station:'all',view:'stations'})}}>← 選擇賽事</button>}{model&&<><div className="screen-view-tabs">{Object.entries(SCREEN_VIEWS).map(([v,label])=><button key={v} className={params.view===v?'selected':'secondary'} aria-pressed={params.view===v} onClick={()=>showView(v)}>{v==='bracket'?(model.multi?'晉級樹狀圖':'對戰路線圖'):label}</button>)}</div>{params.view==='stations'&&<><select aria-label="投影場地" value={actualStation} onChange={e=>changeStation(e.target.value)}><option value="all">全部場地</option>{model.stations.map(s=><option key={s.station} value={s.station}>{s.station} 號台</option>)}</select><button className="secondary" aria-pressed={auto} onClick={()=>{if(!auto&&actualStation==='all')navigate({station:'1'},true);setAuto(v=>!v)}}>{auto?'停止輪播':'場地輪播'}</button></>}</>}</div><div className="screen-controls"><button className="secondary" onClick={()=>reloadRef.current?.()}>重新整理</button><button className="secondary" onClick={copyLink}>複製投影連結</button><button onClick={toggleFullscreen}>{full?'退出全螢幕':'全螢幕'}</button><button className="secondary" onClick={()=>setHidden(true)}>隱藏控制列</button></div></div>:<button className="screen-show-controls secondary" onClick={()=>setHidden(false)}>顯示控制列</button>}
 {notice&&<div className="screen-notice" role="status">{notice}<button className="secondary" onClick={()=>{setNotice('');setShare('')}}>關閉</button></div>}{share&&<input className="screen-share" aria-label="投影連結" readOnly value={share} onFocus={e=>e.target.select()}/>}
 {!db&&<div className="screen-notice">未設定資料庫，以下為唯讀示範畫面。</div>}{validSnap.error&&<div className="screen-warning" role="alert">未能更新：{validSnap.error}。{data?'保留最後成功取得的畫面。':''}</div>}{fresh==='stale'&&<div className="screen-warning" role="alert">距離最後成功更新已超過 18 秒，請確認連線。</div>}
 {!ready||!data?<Empty>{validSnap.error?'無法讀取資料，請重新整理或回到賽事列表。':'正在讀取公開賽況…'}</Empty>:!params.event?<section className="screen-directory"><div className="screen-section-title"><h2>選擇要投影的賽事</h2><span>{directory.length} 場</span></div><div className="screen-controls"><select aria-label="篩選道館" value={store} onChange={e=>setStore(e.target.value)}><option value="all">全部道館</option>{(data.stores||[]).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><input aria-label="搜尋賽事" placeholder="搜尋賽事或競技項目" value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="screen-event-grid">{directory.map(e=><button className="screen-event-card" key={e.id} onClick={()=>{setAuto(false);navigate({event:e.id,station:'all',view:'broadcast'})}}><span className={'screen-state '+(e.status==='running'?'active':'')}>{STATES[e.status]||e.status}</span><h3>{e.name}</h3><p>{data.stores.find(s=>s.id===e.store_id)?.name||'道館'} · {sportOf(e)} · {e.stations||1} 號台</p><p>{eventTime(e.starts_at)}</p></button>)}</div>{!directory.length&&<Empty>目前沒有符合條件的賽事。</Empty>}</section>:!model?<Empty>找不到指定的公開賽事。請選擇其他賽事。</Empty>:<>
 {params.view==='broadcast'?<BroadcastStage db={db} data={data} model={model} now={now} stale={fresh!=='fresh'}/>:<>
 <div className="screen-summary"><div><span>賽事狀態</span><strong className={data.event.status==='running'?'lime':''}>{STATES[data.event.status]||data.event.status}</strong></div><div><span>賽制／計分</span><strong>{FORMATS[data.event.format]} · {ruleLabel(data.event)}</strong></div><div><span>已排定場次進度</span><strong>{model.done}／{model.total}</strong><div className="screen-progress"><i style={{width:model.progress+'%'}}/></div></div><div><span>有待完成場次的場地</span><strong>{model.active}／{model.stations.length}</strong></div><div><span>最新排定輪次</span><strong>{model.round||'—'}</strong></div></div>
 {data.event.status==='finished'&&<Podium event={data.event} matches={data.matches} name={id=>screenName(data,id)}/>}{data.event.custom_rule&&<div className="screen-rule">{data.event.custom_rule}</div>}
 {params.view==='stations'&&<><div className="screen-section-title"><h2>{actualStation==='all'?'全部場地':actualStation+' 號台'} <span>{MODES[modeOf(data.event)]}</span></h2>{auto&&<span>12 秒輪播中</span>}</div><div className={'screen-stations '+(stations.length===1?'single ':'')+(stations.length>8?'dense-grid':'')}>{stations.map(s=><StationCard key={s.station} data={data} station={s} multi={model.multi} dense={stations.length>8} onSelect={actualStation==='all'?()=>changeStation(String(s.station)):null}/>)}</div></>}
 {params.view==='bracket'&&<><div className="screen-section-title"><h2>{model.multi?'分組晉級樹狀圖':'對戰路線圖'}</h2><span>已排定 {model.total} 場</span></div>{model.multi?<HeatTree key={data.event.id} event={data.event} heats={data.heats} entries={data.heat_entries} name={id=>screenName(data,id)} projection/>:<MatchTree key={data.event.id} event={data.event} matches={model.rows} name={id=>screenName(data,id)} registered={data.entries?.length} draw={data.event.status==='open'&&validDraw(data.draw?.slots,eligible(data.entries))?data.draw:null} projection/>}</>}
 {params.view==='draw'&&<>{data.event.status==='open'?<DrawReveal draw={data.draw} entries={data.entries} name={id=>screenName(data,id)} projection/>:<div className="lv-empty">賽事已開賽或結束，請切換至對戰輪次查看正式籤表。</div>}</>}
 {params.view==='results'&&<><div className="screen-section-title"><h2>完賽結果</h2><span>{model.done} 場已完成</span></div><div className="screen-results">{model.recent.map(row=><article className="screen-mini" key={row.id}><div className="screen-match-meta"><span>{row.station} 號台 · 第 {row.round} 輪</span><span>{row.finished_at?eventTime(row.finished_at):'已完成'}</span></div><ScoreRows data={data} row={row} multi={model.multi} compact/></article>)}</div>{!model.recent.length&&<Empty>尚無完賽結果。</Empty>}</>}
 </>}
 </>}
 <footer className="screen-footer"><span>FH DOJO LEAGUE · 公開觀眾畫面（唯讀）</span><span>資料來源：{db?'Supabase 即時事件＋定時同步／斷線退避':'示範資料'}</span><a href="/">返回主站</a></footer></div>
}
