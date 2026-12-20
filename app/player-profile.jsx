'use client';
import FinishStats from './finish-stats.jsx';
import Showcase,{useShowcase} from './showcase.jsx';
import {startRefreshLoop} from '../lib/workspace-load.mjs';
import {BACKGROUNDS} from '../lib/fh-v260.mjs';
import {MasteryCollection} from './duel-mastery.jsx';
import {DojoAffiliation} from './dojo-glory.jsx';
import {useState,useEffect} from 'react';
import {Collection,RewardArt,useEquipment,SeasonBoard} from './glory.jsx';
import {RankBadge,useRankMotion,AnimatedPoints,RankMotionDialog} from './duel-rank-motion.jsx';
import {HeadToHead,useCurrentCompetition} from './competition-v226.jsx';
import {ProfileSports,UnlockDialog,HallOfFame,styleClass} from './profile-glory.jsx';
import {signedDelta} from '../lib/duel-ratings.mjs';
import DuelStats from './duel-stats.jsx';
import DuelRatings from './duel-ratings.jsx';
import DuelCatalog from './duel-catalog.jsx';
import {Lineups} from './duel-lineups.jsx';
const labels={win:'勝利',loss:'敗北',draw:'平局'};
export default function PlayerProfile({db,user,login,target,profile,back,saveName,addFriend,friendStatus,busy,myEvents,formalData}){
 const self=!!user&&target===user.id;const current=useCurrentCompetition(db,user,target);
 const equipment=useEquipment(db,user,target,self);const eq=equipment.value;const showcase=useShowcase(db,target,user);const bg=showcase.data?.background;const preset=bg&&bg!=='equipment'&&Object.hasOwn(BACKGROUNDS,bg)?'/fh-pixel/'+bg+'.png':null;
 const [sportsData,SD]=useState(null),[sportsError,SE]=useState('');
 useEffect(()=>{SD(null);SE('');if(!db||!user||!target)return;let live=true;async function load(){const r=await db.rpc('fh_profile_sports',{p_player:target});if(live){if(r.error){SE(r.error.message);return false}else{SD(r.data);SE('')}}return !r.error}const loop=startRefreshLoop(load,{interval:30000});return()=>{live=false;loop.stop()}},[db,user?.id,target]);
 const [view,setView]=useState('overview'),[offset,setOffset]=useState(0),[reply,setReply]=useState(null),[err,setErr]=useState(''),[loading,setLoading]=useState(true),[edit,setEdit]=useState(false),[name,setName]=useState('');
 useEffect(()=>{setView('overview');setOffset(0);setEdit(false)},[target]);
 useEffect(()=>{if(!db||!user||!target){setLoading(false);return}let live=true;setLoading(true);setErr('');async function load(){try{const r=await db.rpc('fh_player_card',{p_player:target,p_offset:offset});if(r.error)throw r.error;if(live){setReply({target,offset,data:r.data});setErr('')}}catch(e){if(live)setErr(e.message||String(e));return false}finally{if(live)setLoading(false)}}const loop=startRefreshLoop(load,{interval:30000});return()=>{live=false;loop.stop()}},[db,user?.id,target,offset,profile?.display_name]);
 const d=reply?.target===target&&reply.offset===offset?reply.data:null,r=d?.rating;
 const motion=useRankMotion(self?target:null,self?r:null,d?.starts_at);
 if(!user)return <section className="panel"><h2>個人中心</h2><p>登入查看自己的頭像、段位、編隊與歷史。</p><button onClick={login}>Google 登入</button></section>;
 const display=d?.name||profile?.display_name||'玩家';
 const formal=(formalData?.matches||[]).filter(m=>!m.event_bot_match&&m.status==='done'&&m.b&&!formalData.profiles.some(p=>p.event_bot_event_id&&[m.a,m.b].includes(p.id))&&[m.a,m.b].includes(m.winner)&&[m.a,m.b].includes(target)&&formalData.events.some(e=>e.id===m.event_id&&e.participant_mode==='individual')).sort((a,b)=>String(b.finished_at).localeCompare(String(a.finished_at)));
 const group=view==='collection'?'collection':['seasons','hall'].includes(view)?'seasons':['catalog','lineups'].includes(view)?'prep':['stats','ratings','history'].includes(view)?'records':'overview';
 const tabs=self?[['overview','主頁'],['prep','備戰'],['records','戰績'],['seasons','賽季'],['collection','成就收藏']]:[['overview','主頁'],['records','歷史紀錄']];
 function go(id){const next=id==='prep'?'lineups':id==='records'?'history':id;if(view==='lineups'&&next!==view&&!confirm('離開編隊？未儲存的內容不會保留。'))return;setView(next);setOffset(0)}
 return <div className="fh-profile">
 {back&&<button className="secondary" onClick={back}>← 返回好友</button>}
 <section className={"panel fh-profile-header fh-profile-v225"+styleClass(eq.background)}>{(preset||eq.background?.image_path)&&<img className="fh-profile-bg" alt="" src={preset||db.storage.from('fh-reward-art').getPublicUrl(eq.background.image_path).data.publicUrl}/>}<div className="fh-profile-foreground"><div className="fh-profile-row"><div className={'fh-avatar '+(eq.frame?'fh-equipped-frame rarity-'+eq.frame.rarity+styleClass(eq.frame)+(eq.frame.animation&&eq.frame.effect!=='none'?' reward-motion':''):'')}>{eq.frame&&<RewardArt db={db} reward={eq.frame}/>} {eq.avatar?<RewardArt db={db} reward={eq.avatar}/>:d?.avatar?<img src={d.avatar} alt="玩家頭像" referrerPolicy="no-referrer"/>:display.slice(0,2)}</div><div className="fh-profile-identity"><h2>{display} {eq.badge&&<RewardArt db={db} reward={eq.badge} small/>}</h2>{eq.title&&<p className={"fh-equipped-title"+styleClass(eq.title)}>{eq.title.name}</p>}</div>{self?<button className="secondary fh-edit-nickname" onClick={()=>{setName(display);setEdit(!edit)}}>編輯暱稱</button>:<button disabled={busy||!!friendStatus} onClick={addFriend}>{friendStatus==='accepted'?'已是好友':friendStatus?'已發送邀請':'加入好友'}</button>}</div>
 {edit&&self&&<form className="form-row" onSubmit={async e=>{e.preventDefault();if(name.trim()){if(await saveName(name.trim()))setEdit(false)}}}><input aria-label="暱稱" value={name} maxLength={40} required onChange={e=>setName(e.target.value)}/><button disabled={busy}>儲存</button></form>}
 {eq.featured?.length>0&&<div className="fh-featured"><strong>精選成就</strong>{eq.featured.map(r=><span key={r.id}><RewardArt db={db} reward={r}/><small>{r.name}</small></span>)}</div>}<DojoAffiliation db={db} target={target}/><ProfileSports stats={sportsData} error={sportsError} current={{...current,db}}/></div></section>
 <div className="workspace-subnav">{tabs.map(([id,label])=><button key={id} className={group===id?'':'secondary'} onClick={()=>go(id)}>{label}</button>)}</div>
 {self&&['prep','records'].includes(group)&&<div className="workspace-subnav">{(group==='prep'?[['lineups','我的編隊'],['catalog','角色圖鑑']]:[['history','歷史紀錄'],['stats','數據中心'],['ratings','決鬥段位']]).map(([id,label])=><button key={id} className={view===id?'':'secondary'} onClick={()=>go(id)}>{label}</button>)}</div>}
 {err&&<div className="error">{err}。請確認 V2.19 SQL 已執行。</div>}
 {loading&&!d&&<p>讀取玩家資料中…</p>}
 {self&&view==='collection'&&<Collection db={db} user={user} onChange={equipment.load}/>}
 {self&&group==='seasons'&&<><div className="workspace-subnav"><button className={view==='seasons'?'':'secondary'} onClick={()=>setView('seasons')}>賽季排行榜</button><button className={view==='hall'?'':'secondary'} onClick={()=>setView('hall')}>歷史名人堂</button></div>{view==='seasons'?<SeasonBoard db={db} user={user}/>:<HallOfFame db={db}/>}</>}
 {self&&view==='catalog'&&<DuelCatalog db={db} user={user} owner={false}/>}
 {self&&view==='lineups'&&<Lineups db={db} user={user} login={login}/>}
 {self&&view==='stats'&&<DuelStats db={db} user={user} login={login}/>}
 {self&&view==='ratings'&&<DuelRatings db={db} user={user} login={login}/>}
 {/* Keep distinct sibling keys: async profile refreshes must never reuse another panel's Fiber. */}
 {view==='overview'&&<Showcase key={'showcase:'+target} db={db} target={target} self={self} config={showcase.data} error={showcase.error} reload={showcase.reload} limited={eq.character_fx}/>}
 {view==='overview'&&<MasteryCollection key={'mastery:'+target} db={db} target={target} self={self} limited={eq.character_fx}/>}
 {!self&&['overview','history'].includes(view)&&<HeadToHead db={db} user={user} target={target}/>}
 {['overview','history'].includes(view)&&<section className="panel"><div className="section-title"><h3>{view==='overview'?'近期對戰':'歷史紀錄'}</h3>{view==='overview'&&<button className="secondary" onClick={()=>setView('history')}>全部紀錄 →</button>}</div>{!d?.history?.length?<p>尚無完賽紀錄。</p>:<div className="rating-history">{d.history.slice(0,view==='overview'?5:30).map((h,i)=><div key={i}><div><strong>{h.opponent} · {labels[h.result]}</strong><small>PLAKORO {h.mode} · {new Date(h.date).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</small></div><span className={h.delta>0?'rating-plus':h.delta<0?'rating-minus':''}>{h.rated?signedDelta(h.delta)+' RP':'不計分'}</span></div>)}</div>}{view==='history'&&<div className="actions"><button className="secondary" disabled={offset===0||loading} onClick={()=>setOffset(v=>Math.max(0,v-30))}>上一頁</button><button className="secondary" disabled={loading||((d?.history?.length||0)<30&&formal.length<=offset+30)||offset>=9990} onClick={()=>setOffset(v=>v+30)}>下一頁</button></div>}</section>}
 {view==='history'&&<FinishStats key={'finish:'+target} db={db} target={target}/>}
 {['overview','history'].includes(view)&&<section className="panel"><h3>正式賽事對戰紀錄</h3>{!formal.length?<p>尚無正式個人對戰紀錄。</p>:<div className="rating-history">{formal.slice(view==='overview'?0:offset,view==='overview'?5:offset+30).map(m=><div key={m.id}><div><strong>{formalData.events.find(e=>e.id===m.event_id)?.name||'賽事'} · {m.winner===target?'勝利':'敗北'}</strong><small>{formalData.events.find(e=>e.id===m.event_id)?.sport} · {formalData.profiles.find(p=>p.id===(m.a===target?m.b:m.a))?.display_name||'選手'} · {m.a===target?m.score_a:m.score_b}:{m.a===target?m.score_b:m.score_a}</small></div><span>{m.finished_at?new Date(m.finished_at).toLocaleDateString('zh-TW'):''}</span></div>)}</div>}</section>}
 {self&&view==='overview'&&myEvents?.length>0&&<section className="panel"><h3>我的正式賽事</h3>{myEvents}</section>}
 {self&&equipment.unlocks.length>0&&<UnlockDialog db={db} unlocks={equipment.unlocks} onAck={equipment.ack}/>}
 {self&&!equipment.unlocks.length&&motion.cue&&['promotion','demotion'].includes(motion.cue.kind)&&<RankMotionDialog cue={motion.cue} enabled={motion.enabled} onClose={motion.clear}/>}
 </div>
}
