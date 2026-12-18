'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {MEDIA_KEY,DEFAULT_MEDIA,mediaPrefs,mediaCue,SOUND_NOTES,MUSIC_STEP,musicNotes,frequency,openingKey,shouldOpen,resultCue} from '../lib/duel-media.mjs';
import {RewardArt} from './glory.jsx';
import {LimitedFx,MasteryMark} from './duel-mastery.jsx';
import {RankBadge,AnimatedPoints} from './duel-rank-motion.jsx';
import {tierInfo,signedDelta} from '../lib/duel-ratings.mjs';

// Single browser audio context, created/resumed only from a direct button click.
export function useDuelMedia({room,uid,cue,visible,active,opening}){
 const [prefs,setPrefs]=useState(DEFAULT_MEDIA),[ready,setReady]=useState(false),[available,setAvailable]=useState(true),[vibrateOK,setVibrateOK]=useState(false),[audioState,setAudioState]=useState('idle'),[pageVisible,setPageVisible]=useState(true);
 const ctx=useRef(null),master=useRef(null),musicBus=useRef(null),sfxBus=useRef(null),nodes=useRef(new Set()),seen=useRef(''),opened=useRef(false),mounted=useRef(false);
 const stopNodes=useCallback((kind)=>{for(const n of [...nodes.current])if(!kind||n.kind===kind){try{n.osc.stop()}catch{} nodes.current.delete(n)}},[]);
 useEffect(()=>{mounted.current=true;try{setPrefs(mediaPrefs(JSON.parse(localStorage.getItem(MEDIA_KEY))))}catch{}setReady(true);setAvailable(!!(window.AudioContext||window.webkitAudioContext));setVibrateOK(typeof navigator.vibrate==='function');
 const vis=()=>{setPageVisible(!document.hidden);if(document.hidden){stopNodes();try{navigator.vibrate?.(0)}catch{}}};vis();document.addEventListener('visibilitychange',vis);return()=>{mounted.current=false;document.removeEventListener('visibilitychange',vis);stopNodes();try{navigator.vibrate?.(0)}catch{}const c=ctx.current;ctx.current=null;if(c)c.close().catch(()=>{})}},[stopNodes]);
 function update(key,value){setPrefs(prev=>{const next=mediaPrefs({...prev,[key]:value});try{localStorage.setItem(MEDIA_KEY,JSON.stringify(next))}catch{}return next});if(key==='sound'&&!value)stopNodes('sfx');if(key==='music'&&!value)stopNodes('music');if(key==='vibration'&&!value){try{navigator.vibrate?.(0)}catch{}}}
 async function enable(){
  if(!available)return;try{let c=ctx.current;if(!c){const Audio=window.AudioContext||window.webkitAudioContext;c=new Audio();ctx.current=c;master.current=c.createGain();master.current.gain.value=.45;master.current.connect(c.destination);musicBus.current=c.createGain();musicBus.current.connect(master.current);sfxBus.current=c.createGain();sfxBus.current.connect(master.current);c.onstatechange=()=>{if(mounted.current&&ctx.current===c)setAudioState(c.state==='running'?'running':'idle')};}
  await c.resume();if(mounted.current&&ctx.current===c){setAudioState(c.state==='running'?'running':'idle');if(c.state==='running'&&prefs.sound)play('test',0)}}
  catch{if(mounted.current)setAudioState('failed')}
 }
 function tone(note,when,bus,kind,level=.32){
  const c=ctx.current;if(!c||c.state!=='running'||!bus)return;const [midi,duration,offset,wave]=note,at=Math.max(c.currentTime+.005,when+offset);let osc,gain;
  try{osc=c.createOscillator();gain=c.createGain();osc.type=wave;osc.frequency.value=frequency(midi);gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,level),at+.012);gain.gain.exponentialRampToValueAtTime(.0001,at+duration);osc.connect(gain);gain.connect(bus);const item={osc,kind};nodes.current.add(item);osc.onended=()=>{nodes.current.delete(item);try{osc.disconnect();gain.disconnect()}catch{}};osc.start(at);osc.stop(at+duration+.025)}catch{try{osc?.disconnect();gain?.disconnect()}catch{}}
 }
 function play(name,delay=0){const c=ctx.current;if(!c||c.state!=='running')return;const now=c.currentTime+delay+.015;for(const n of SOUND_NOTES[name]||[])tone(n,now,sfxBus.current,'sfx',.28)}
 useEffect(()=>{const c=ctx.current;if(!c)return;for(const [bus,val] of [[sfxBus.current,prefs.volume],[musicBus.current,prefs.musicVolume]])bus?.gain.setTargetAtTime(val/100,c.currentTime,.03)},[prefs.volume,prefs.musicVolume,audioState]);
 useEffect(()=>{if(!ready||audioState!=='running'||!prefs.music||!visible||!pageVisible||!active){stopNodes('music');return}const c=ctx.current;if(!c)return;let step=0,next=c.currentTime+.035;const tick=()=>{if(c.state!=='running')return;if(next<c.currentTime-.1)next=c.currentTime+.02;while(next<c.currentTime+.32){for(const n of musicNotes(step++))tone(n,next,musicBus.current,'music',n[4]);next+=MUSIC_STEP}};tick();const id=setInterval(tick,90);return()=>{clearInterval(id);stopNodes('music')}},[ready,audioState,prefs.music,visible,pageVisible,active,room.id,stopNodes]);
 useEffect(()=>{if(!cue)return;const key=room.id+':'+cue.revision;if(seen.current===key)return;seen.current=key;stopNodes('sfx');if(!ready||!visible||!pageVisible)return;const fx=mediaCue(cue);if(prefs.sound&&audioState==='running')for(const s of fx.sounds)play(s.name,s.at);if(prefs.vibration&&vibrateOK&&fx.vibration.length)try{navigator.vibrate(fx.vibration)}catch{}},[cue,room.id,ready,visible,pageVisible,prefs.sound,prefs.vibration,vibrateOK,audioState,stopNodes]);
 useEffect(()=>{if(opening&&!opened.current){opened.current=true;if(ready&&visible&&pageVisible&&prefs.sound&&audioState==='running')play('intro')}},[opening,ready,visible,pageVisible,prefs.sound,audioState]);
 useEffect(()=>{if(!visible||!pageVisible){stopNodes();try{navigator.vibrate?.(0)}catch{}}},[visible,pageVisible,stopNodes]);
 return {prefs,update,enable,audioState,available,vibrateOK};
}
export function MediaControls({media,motion}){
 const {prefs,update,enable,audioState,available,vibrateOK}=media;
 return <section className="panel fh-media-controls"><h3>對戰體驗設定</h3><div className="fh-media-grid"><label><input type="checkbox" checked={motion.motion} onChange={motion.toggle}/> 對戰動畫{motion.systemReduced?'（系統減少動態）':''}</label><label><input type="checkbox" checked={prefs.sound} onChange={e=>update('sound',e.target.checked)}/> 招式音效</label><label><input type="checkbox" checked={prefs.music} onChange={e=>update('music',e.target.checked)}/> 背景音樂</label><label><input type="checkbox" checked={prefs.vibration} disabled={!vibrateOK} onChange={e=>update('vibration',e.target.checked)}/> 震動回饋{!vibrateOK?'（裝置未支援）':''}</label><label>音效音量 {prefs.volume}%<input type="range" min="0" max="100" value={prefs.volume} onChange={e=>update('volume',+e.target.value)}/></label><label>音樂音量 {prefs.musicVolume}%<input type="range" min="0" max="100" value={prefs.musicVolume} onChange={e=>update('musicVolume',+e.target.value)}/></label></div><button disabled={!available} onClick={enable}>{audioState==='running'?'試聽音效':'啟用聲音'}</button><small role="status">{!available?'此瀏覽器未支援 Web Audio。':audioState==='running'?'聲音已啟用。':audioState==='failed'?'聲音未能啟用，請再點一次。':'手機需先點擊啟用聲音。'} 設定保存在此裝置。</small></section>
}
export function useOpening(room,uid,visible,animated){
 const [intro,setIntro]=useState(false),seen=useRef('');const rev=room?.battle?.revision;
 useEffect(()=>{if(!visible||!animated||rev!==1||seen.current===room.id)return;let storage;try{storage=sessionStorage}catch{}if(!shouldOpen(room,uid,storage))return;seen.current=room.id;try{storage?.setItem(openingKey(room.id,uid),'seen')}catch{}if(animated)setIntro(true)},[room.id,rev,uid,visible,animated]);
 useEffect(()=>{if(!intro)return;const t=setTimeout(()=>setIntro(false),2300);return()=>clearTimeout(t)},[intro]);
 useEffect(()=>{if(rev!==1||!visible||!animated)setIntro(false)},[rev,visible,animated]);return {intro,dismiss:()=>setIntro(false)};
}
export function Opening({db,room,own,opp,ownName,oppName,art,dismiss}){
 const [ids,I]=useState({});useEffect(()=>{let live=true;if(room)db.rpc('fh_duel_vs_identity',{p_room:room}).then(r=>{if(live&&!r.error)I(r.data||{})});return()=>{live=false}},[db,room]);
 const identity=(roster,name)=>{const x=ids[roster.player_id];return <div className="fh-vs-identity"><span className="fh242-vs-avatar">{x?.equipment?.avatar?<RewardArt db={db} reward={x.equipment.avatar}/>:x?.avatar?<img src={x.avatar} alt="" referrerPolicy="no-referrer"/>:<b>FH</b>}<LimitedFx db={db} reward={x?.equipment?.frame}/></span><strong>{name} {x?.equipment?.badge&&<RewardArt db={db} reward={x.equipment.badge} small/>}</strong>{x?.equipment?.title&&<span className="fh242-vs-title">{x.equipment.title.name}</span>}{x&&<small>{tierInfo(x.tier).label} · {x.points} RP</small>}</div>};
 return <div className="fh-opening" role="region" aria-label="對戰開場"><div className="fh-opening-team team-left">{identity(own,ownName)}<div>{own.roster.map((c,i)=><div key={i}>{art(c)}<small>{c.name}</small><MasteryMark character={c}/></div>)}</div></div><b className="fh-opening-vs">VS</b><div className="fh-opening-team team-right">{identity(opp,oppName)}<div>{opp.roster.map((c,i)=><div key={i}>{art(c)}<small>{c.name}</small><MasteryMark character={c}/></div>)}</div></div><button onClick={dismiss}>略過開場</button></div>
}
export function Settlement({db,room,enabled,uid}){
 const b=room.battle,[state,setState]=useState(null);
 useEffect(()=>{let live=true;if(!b||!['finished','draw'].includes(b.phase)||b.referee_paused)return;const revision=b.revision;setState(null);
 const load=async()=>{try{const r=await db.rpc('fh_duel_settlement',{p_room:room.id,p_revision:revision});if(r.error)throw r.error;if(live)setState(prev=>prev?.revision===revision&&!prev.error&&JSON.stringify(prev.data)===JSON.stringify(r.data)?prev:{revision,data:r.data})}catch{if(live)setState({revision,error:true})}};load();const t=setInterval(load,8000);return()=>{live=false;clearInterval(t)}},[db,room.id,b?.revision,b?.phase,b?.referee_paused,uid]);
 const c=useMemo(()=>resultCue(state?.data),[state?.data]);
 if(b?.referee_paused)return <p>裁判複核中，暫停顯示積分結算。</p>;
 if(state?.revision!==b?.revision)return <p>正在同步積分結算…</p>;
 if(state.error)return <p>積分結算暫時無法取得，請確認 V2.21 SQL 已執行。</p>;
 if(!state.data)return <p>等待伺服器確認結算。</p>;
 if(!state.data.rated)return <p>本場未列入段位積分。</p>;
 if(!c)return <p>積分結算資料無法讀取。</p>;
 return <div className="fh-settle" key={room.id+':'+b.revision+':'+c.points}><RankBadge tier={c.to} animated={enabled}/><div><strong>{c.kind==='promotion'?'段位晉升':c.kind==='demotion'?'段位下降':'本場積分結算'}</strong><p>{c.from!==c.to?tierInfo(c.from).label+' → '+tierInfo(c.to).label:tierInfo(c.to).label} · {signedDelta(c.delta)} RP</p><p>{c.previous} → <AnimatedPoints points={c.points} cue={c} enabled={enabled}/> RP</p><small>本場於積分帳本中的結算值</small></div></div>
}
