'use client';
import {useState,useEffect} from 'react';
import {createLoadCoordinator,readRpc,startRefreshLoop} from '../lib/workspace-load.mjs';
import {useCurrentCompetition} from './competition-v226.jsx';
import {ProfileSports,DisplayTitle} from './profile-glory.jsx';
import {RankBadge} from './duel-rank-motion.jsx';
import {RewardArt} from './glory.jsx';
import {usePointSettings,pointTier} from './point-settings.jsx';
import {OfficialAssignments} from './event-duels.jsx';
import {sportRankingMovement,HOME_SPORTS,sportDisplay} from '../lib/player-v219.mjs';
export function useDuelBoard(db,limit=10,identity='guest'){
 const [rows,setRows]=useState([]),[error,setError]=useState('');
 useEffect(()=>{if(!db)return;const c=createLoadCoordinator();const load=()=>c.run(String(limit),async({signal,isCurrent})=>{try{const r=await readRpc(db,'fh_duel_rank_movement',{p_limit:limit},signal);if(r.error)throw r.error;if(isCurrent()){setRows(r.data||[]);setError('')}}catch(e){if(isCurrent())setError(e.message||String(e));return false}});const loop=startRefreshLoop(load,{interval:30000});return()=>{loop.stop();c.cancel()}},[db,limit,identity]);return {rows,error};
}
function Move({n}){return n===null||n===undefined?<small className="fh-newrank">新上榜</small>:n===0?<small className="muted">—</small>:<small className={n>0?'rating-plus':'rating-minus'} aria-label={n>0?'上升 '+n+' 名':'下降 '+Math.abs(n)+' 名'}>{n>0?'▲':'▼'}{Math.abs(n)}</small>}
export function NewRankRows({rows,error,db,openProfile,duel=false}){
 const ids=[...new Set(rows.map(r=>r.id).filter(Boolean))].slice(0,100).sort().join(','),[reply,R]=useState(null),settings=usePointSettings(db);
 useEffect(()=>{if(!db||!ids)return;let live=true;const c=new AbortController();const loop=startRefreshLoop(async()=>{try{const r=await readRpc(db,'fh_rank_appearance',{p_players:ids.split(',')},c.signal);if(r.error)throw r.error;if(live)R({ids,data:r.data});return true}catch{return false}},{interval:60000});return()=>{live=false;c.abort();loop.stop()}},[db,ids]);
 const appearance=reply?.ids===ids?reply.data:{};
 return error?<p className="error">{error}</p>:rows.length?<div className="fh-rankrows fh-rank-v2692">{rows.map((r,i)=>{const a=appearance?.[r.id]||{},eq=a.equipment||{},tier=duel?r.tier||pointTier(r.points,settings.duel_tiers):pointTier(r.points,settings.tiers);return <div className="fh-rankrow" key={r.id||i}><span className={i===0?'gold':''}>{r.rank}</span><div className="fh-rank-identity"><span className="fh-rank-avatar">{eq.avatar?<RewardArt db={db} reward={eq.avatar} small/>:a.avatar?<img src={a.avatar} alt="" onError={e=>{e.currentTarget.hidden=true}}/>:null}<span className="fh-rank-initial">{(r.name||'FH').slice(0,1)}</span>{eq.frame&&<span className="fh-rank-frame"><RewardArt db={db} reward={eq.frame} small/></span>}</span><div><strong>{openProfile&&r.id?<button type="button" className="fh-rank-profile" onClick={()=>openProfile(r.id)}>{r.name} ↗</button>:r.name}</strong><RankBadge tier={tier}/><DisplayTitle reward={r.title||eq.title}/><Move n={r.movement}/></div></div><b>{r.points}</b></div>})}</div>:<div className="empty">尚無有效戰績。</div>}
export default function PlayerHome({db,user,data,store,select,openRank,openProfile}){
 const current=useCurrentCompetition(db,user,user?.id);
 const [stats,S]=useState(null),[statsError,E]=useState('');
 useEffect(()=>{S(null);E('');if(!db||!user?.id)return;const c=createLoadCoordinator();const load=()=>c.run(user.id,async({signal,isCurrent})=>{try{const r=await readRpc(db,'fh_profile_sports',{p_player:user.id},signal);if(r.error)throw r.error;if(isCurrent()){S(r.data);E('')}}catch(e){if(isCurrent()){E(e.message||String(e));S(null)}return false}});const loop=startRefreshLoop(load,{interval:60000});return()=>{loop.stop();c.cancel()}},[db,user?.id]);
 const board=sport=>sportRankingMovement(data,store,sport).slice(0,5).map(r=>({...r,name:data.profiles.find(p=>p.id===r.id)?.display_name||'玩家'}));
 return <><OfficialAssignments db={db} user={user}/><div className="fh-home-categories">{HOME_SPORTS.map((s,i)=><button key={s} className={'fh-game-card game-'+i} onClick={()=>select(s)}><small>{i?'PLAKORO':'BEYBLADE X'}</small><strong>{i?'寶可骰':'戰鬥陀螺'}</strong><span>查看賽事 →</span><span className={'fh-game-logo logo-'+i} aria-hidden="true"><span className="fh-emblem"><i/><i/><i/></span><b>{i?'DICE':'SPIN'}</b><small>FH ARENA</small></span></button>)}</div><div className="section-title"><h2>即時排行榜</h2><small className="muted">正式賽事積分 · 最近有效對戰變動</small></div><div className="fh-home-ranks"><section className="panel"><h3>BEYBLADE X 戰鬥陀螺</h3><NewRankRows db={db} rows={board(HOME_SPORTS[0])} openProfile={openProfile}/><button className="secondary" onClick={()=>openRank(HOME_SPORTS[0])}>完整排行榜</button></section><section className="panel"><h3>PLAKORO 寶可骰</h3><NewRankRows db={db} rows={board(HOME_SPORTS[1])} openProfile={openProfile}/><button className="secondary" onClick={()=>openRank(HOME_SPORTS[1])}>完整排行榜</button></section></div>{user&&<section className="panel"><h2>我的競技戰績</h2><ProfileSports stats={stats} error={statsError} current={{...current,db}}/></section>}</>
}
