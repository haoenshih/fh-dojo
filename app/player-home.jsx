'use client';
import {useState,useEffect} from 'react';
import {useCurrentCompetition} from './competition-v226.jsx';
import {ProfileSports,usePublicTitles,DisplayTitle} from './profile-glory.jsx';
import {OfficialAssignments} from './event-duels.jsx';
import {bladeRankingMovement,HOME_SPORTS,sportDisplay} from '../lib/player-v219.mjs';
export function useDuelBoard(db,limit=10){
 const [rows,setRows]=useState([]),[error,setError]=useState('');
 useEffect(()=>{if(!db)return;let alive=true;async function load(){try{const r=await db.rpc('fh_duel_rank_movement',{p_limit:limit});if(r.error)throw r.error;if(alive){setRows(r.data||[]);setError('')}}catch(e){if(alive)setError(e.message||String(e))}}load();const t=setInterval(load,12000);return()=>{alive=false;clearInterval(t)}},[db,limit]);return {rows,error};
}
function Move({n}){return n===null||n===undefined?<small className="fh-newrank">新上榜</small>:n===0?<small className="muted">—</small>:<small className={n>0?'rating-plus':'rating-minus'} aria-label={n>0?'上升 '+n+' 名':'下降 '+Math.abs(n)+' 名'}>{n>0?'▲':'▼'}{Math.abs(n)}</small>}
export function NewRankRows({rows,error,db}){const titles=usePublicTitles(db,rows.map(r=>r.id));return error?<p className="error">{error}</p>:rows.length?<div className="fh-rankrows">{rows.map((r,i)=><div className="fh-rankrow" key={r.id||i}><span className={i===0?'gold':''}>{r.rank}</span><strong>{r.name} <Move n={r.movement}/><DisplayTitle reward={r.title||titles[r.id]}/></strong><b>{r.points}</b></div>)}</div>:<div className="empty">尚無有效戰績。</div>}
export default function PlayerHome({db,user,data,store,select,openRank}){
 const {rows,error}=useDuelBoard(db,5);const current=useCurrentCompetition(db,user,user?.id);
 const [stats,S]=useState(null),[statsError,E]=useState('');
 useEffect(()=>{S(null);E('');if(!db||!user?.id)return;let live=true;async function load(){const r=await db.rpc('fh_profile_sports',{p_player:user.id});if(live){if(r.error){E(r.error.message);S(null)}else{S(r.data);E('')}}}load();const t=setInterval(load,15000);return()=>{live=false;clearInterval(t)}},[db,user?.id]);
 const blade=bladeRankingMovement(data,store).slice(0,5).map(r=>({...r,name:data.profiles.find(p=>p.id===r.id)?.display_name||'玩家'}));
 return <><OfficialAssignments db={db} user={user}/><div className="fh-home-categories">{HOME_SPORTS.map((s,i)=><button key={s} className={'fh-game-card game-'+i} onClick={()=>select(s)}><small>{i?'PLAKORO':'BEYBLADE X'}</small><strong>{i?'寶可骰':'戰鬥陀螺'}</strong><span>查看賽事 →</span><span className={'fh-game-logo logo-'+i} aria-hidden="true"><span className="fh-emblem"><i/><i/><i/></span><b>{i?'DICE':'SPIN'}</b><small>FH ARENA</small></span></button>)}</div><div className="section-title"><h2>即時排行榜</h2><small className="muted">最近有效對戰變動</small></div><div className="fh-home-ranks"><section className="panel"><h3>BEYBLADE X 戰鬥陀螺</h3><NewRankRows db={db} rows={blade}/><button className="secondary" onClick={()=>openRank(HOME_SPORTS[0])}>完整排行榜</button></section><section className="panel"><h3>PLAKORO 寶可骰</h3><NewRankRows rows={rows} error={error}/><button className="secondary" onClick={()=>openRank(HOME_SPORTS[1])}>完整排行榜</button></section></div>{user&&<section className="panel"><h2>我的競技戰績</h2><ProfileSports stats={stats} error={statsError} current={{...current,db}}/></section>}</>
}
