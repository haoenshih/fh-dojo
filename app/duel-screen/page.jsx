'use client';
import {startRefreshLoop,makeTimedFetch} from '../../lib/workspace-load.mjs';
import {useEffect,useRef,useState} from 'react';
import {createClient} from '@supabase/supabase-js';
import {BUCKET} from '../../lib/duel-catalog.mjs';
import {readSpectatorToken,healthPercent,spectatorHeadline,spectatorAction} from '../../lib/duel-spectator.mjs';
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const db=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:makeTimedFetch(undefined,8000,2)}}):null;
function Fighter({player,side,current}){
 const active=player.roster.find(c=>c.active),alive=player.roster.filter(c=>c.hp>0).length,art=active?.image_path&&db.storage.from(BUCKET).getPublicUrl(active.image_path).data.publicUrl;
 const previous=useRef(null),[hit,H]=useState(0);useEffect(()=>{const last=previous.current;if(last&&active&&last.name===active.name&&active.hp<last.hp)H(v=>v+1);previous.current=active?{name:active.name,hp:active.hp}:null},[active?.name,active?.hp]);
 return <article className={'watch-fighter '+side+(current?' current':'')}><header><div><small>{side==='a'?'藍方':'紅方'}</small><h2>{player.name}</h2></div><strong>{alive} / 3</strong></header>
 <div key={hit+':'+active?.name} className={"watch-art"+(hit?" fh-watch-hit":"")}>{art?<img src={art} alt={active.name}/>:<span>FH</span>}{active?.hp===0&&<div className="watch-ko">K.O.</div>}</div>
 <div className="watch-active"><h3>{active?.name}</h3><strong>{active?.hp} <small>/ {active?.max_hp} HP</small></strong></div><div className="watch-hp"><i style={{width:healthPercent(active)+'%'}}/></div>
 <div className="watch-roster">{player.roster.map((c,i)=><div key={i} className={(c.active?'active ':'')+(c.hp===0?'ko':'')}><b>{c.name}</b><small>{c.hp===0?'淘汰':c.active?'上場':'備戰'} · {c.hp}/{c.max_hp}</small><div className="watch-hp"><i style={{width:healthPercent(c)+'%'}}/></div></div>)}</div></article>
}
export default function DuelScreen(){
 const [token,setToken]=useState(''),[ready,setReady]=useState(false),[snap,setSnap]=useState(null),[status,setStatus]=useState('loading'),[full,setFull]=useState(false),[hidden,setHidden]=useState(false),[notice,setNotice]=useState(''),[now,setNow]=useState(0),[last,setLast]=useState(0);const reload=useRef(null);
 useEffect(()=>{const read=()=>{setSnap(null);setLast(0);setStatus('loading');setToken(readSpectatorToken(window.location.hash));setReady(true)};read();const t=setInterval(()=>setNow(Date.now()),1000);setNow(Date.now());const fs=()=>setFull(!!document.fullscreenElement);window.addEventListener('hashchange',read);document.addEventListener('fullscreenchange',fs);return()=>{clearInterval(t);window.removeEventListener('hashchange',read);document.removeEventListener('fullscreenchange',fs)}},[]);
 useEffect(()=>{if(!ready||!db||!token)return;let stopped=false,running=false;
 async function refresh(){if(stopped||running)return;running=true;try{const r=await db.rpc('duel_spectator_view',{p_token:token}).abortSignal(AbortSignal.timeout(7000));if(r.error)throw r.error;if(!stopped){setSnap(r.data?{token,data:r.data}:null);setStatus(r.data?'live':'unavailable');setLast(Date.now())}return true}catch{if(!stopped){setSnap(null);setStatus('error')}return false}finally{running=false}}
 const loop=startRefreshLoop(refresh,{interval:2500,maxDelay:20000,debounce:200});reload.current=()=>loop.retry();return()=>{stopped=true;loop.stop();reload.current=null}},[ready,token]);
 const stale=last&&now-last>9000,d=snap?.token===token&&!stale?snap.data:null;
 async function fullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{setNotice('無法切換全螢幕，電腦可使用 F11。')}}
 return <main className="watch-screen"><header className="watch-top"><a href="/">FH <span>道館賽</span></a><div><h1>實體決鬥 · 觀戰投影</h1><small>唯讀畫面 · 每 2.5 秒同步</small></div><span className={'watch-status '+(d?'ok':'')}>{d?'同步中':stale?'連線逾時':'未連線'}</span></header>
 {!hidden?<nav className="watch-toolbar"><button className="secondary" onClick={()=>reload.current?.()}>重新整理</button><button onClick={fullscreen}>{full?'退出全螢幕':'全螢幕'}</button><button className="secondary" onClick={()=>setHidden(true)}>隱藏控制列</button></nav>:<button className="secondary watch-reveal" onClick={()=>setHidden(false)}>顯示控制列</button>}{notice&&<p role="status">{notice}</p>}
 {!d?<section className="watch-empty"><h2>{!ready?'讀取中':!db?'尚未設定 Supabase':!token?'請開啟玩家分享的觀戰連結':status==='unavailable'?'觀戰尚未開放、連結已撤銷或失效':status==='error'||stale?'暫時無法連線，等待重新同步':'正在讀取決鬥'}</h2><p>只有雙方同意的觀戰連結才可使用。</p></section>:<>
 <div className={'watch-round '+(d.paused?'paused':'')}><span>回合 {d.turn}</span><strong key={d.revision}>{spectatorHeadline(d)}</strong><span>版本 {d.revision}</span></div>
 <div className="watch-arena"><Fighter player={d.a} side="a" current={!d.paused&&d.current==='a'}/><div className="watch-vs">VS</div><Fighter player={d.b} side="b" current={!d.paused&&d.current==='b'}/></div>
 <section className="watch-log"><h2>最近決鬥紀錄</h2>{d.actions.length?d.actions.map(a=><div key={a.revision}><small>回合 {a.turn}</small><span>{spectatorAction(a,d)}</span></div>):<p>尚無招式紀錄</p>}</section><footer>最後同步：{new Date(last).toLocaleTimeString('zh-TW',{hour12:false})}</footer></>}
 </main>
}
