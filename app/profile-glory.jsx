'use client';
import {startRefreshLoop} from '../lib/workspace-load.mjs';
import {useEffect,useState} from 'react';
import {SeasonTier} from './competition-v226.jsx';
import {RewardArt} from './glory.jsx';
import {usePointSettings,pointTier} from './point-settings.jsx';
import {RankBadge} from './duel-rank-motion.jsx';
import {tierInfo,winRate} from '../lib/duel-ratings.mjs';
const names={'戰鬥陀螺':'BEYBLADE X 戰鬥陀螺','PLAKORO寶可骰':'PLAKORO 寶可骰'};
export const styleClass=r=>r?' palette-'+(r.palette||'auto')+' effect-'+(r.effect||'auto')+(r.animation&&r.effect!=='none'?' fx-on':''):'';
export function ProfileSports({stats,error,current={}}){const settings=usePointSettings(current.db);
 return <div className="fh-sports-block">{error&&<p className="error">{error}。請確認已執行 V2.25 SQL。</p>}{!stats&&!error&&<p>讀取獨立戰績中…</p>}<div className="fh-sports-grid">{Object.entries(names).map(([sport,label],i)=>{const x=stats?.[sport],r=x?.event_rating||(!i?x?.rating:null),rp=i?x?.rating:null;return <article className={'fh-sport-record sport-'+i} key={sport}><header><span>{i?'⚄':'✳'}</span><h3><small>{i?'PLAKORO':'BEYBLADE X'}</small>{i?'寶可骰':'戰鬥陀螺'}</h3></header>{x?<><div className="fh-sport-rank">{r&&<RankBadge tier={pointTier(r.points,settings.tiers)}/>}<div><strong>{r?.points??0} 積分</strong><small>{r?.rank?'競技排名 第 '+r.rank+' 名':'尚未排名'}</small></div></div>{i===1&&<div className="fh26-current"><small>決鬥 RP（獨立）</small><strong>{rp?.points??1000} RP</strong>{rp?.tier&&<RankBadge tier={rp.tier}/>}<small>{rp?.rank?'排名 第 '+rp.rank+' 名':'尚未排名'}</small></div>}{current[sport]&&<div className="fh26-current"><small>本季 · {current[sport].name}</small><SeasonTier db={current.db} points={current[sport].points} previous={current[sport].previous_points} tiers={current[sport].tiers} compact/><small>{current[sport].points} RP</small></div>}<div className="fh-stat-grid">{[['勝場',x.wins],['敗場',x.losses],['勝率',winRate(x)],['有效場次',x.games]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div><details className="fh-sport-details"><summary>完整戰績</summary><div className="fh-stat-grid">{[['平局',x.draws],['最高連勝',x.best_streak],['目前連勝',x.current_streak],['正式冠軍',x.champions]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div><p className="fh-sport-best">歷季最佳名次：{x.best_season_rank?'第 '+x.best_season_rank+' 名':'尚未結算'}{i===1&&rp?.peak_tier?' · 終身最高段位 '+tierInfo(rp.peak_tier).label:''}</p><small>{i?'戰績含正式個人有效對戰與符合防刷分規則的實體決鬥；決鬥 RP 獨立計算。':'正式個人有效對戰；交流房不列入競技積分。'} 勝率不含平局。</small></details></>:<p>尚未取得資料</p>}</article>})}</div></div>
}
export function UnlockDialog({db,unlocks,onAck}){
 const [busy,B]=useState(false),[error,E]=useState(''),[play,P]=useState(0);
 const a=unlocks?.[0],r=a?.rewards?.[0];
 useEffect(()=>{E('');P(0)},[a?.id]);
 if(!a)return null;
 async function ack(){B(true);E('');try{const res=await db.rpc('fh_ack_unlock',{p_achievement:a.id});if(res.error)throw res.error;onAck(a.id)}catch(e){E(e.message)}finally{B(false)}}
 return <div className="fh-unlock-overlay"><section className={'fh-unlock-card rarity-'+(r?.rarity||'common')+styleClass(r)} role="dialog" aria-modal="true" aria-labelledby="unlock-title"><div key={a.id+'-'+play} className="fh-unlock-scene"><span className="fh-unlock-rays" aria-hidden="true"/><span className="fh-unlock-spark" aria-hidden="true">✦</span><div className="fh-unlock-prize"><RewardArt db={db} reward={r}/></div><h2 id="unlock-title">成就解鎖！</h2><h3>{a.name}</h3><p>{a.description}</p><div className="fh-unlock-loot">{a.rewards.map(x=><span key={x.id}><RewardArt db={db} reward={x} small/>{x.name}</span>)}</div></div>{error&&<p className="error">{error}</p>}<div className="actions"><button className="secondary" onClick={()=>P(n=>n+1)}>重播</button><button disabled={busy} onClick={ack}>{unlocks.length>1?'確認 · 下一項':'領取確認'}</button></div></section></div>
}
export function HallOfFame({db}){
 const [seasons,S]=useState([]),[selected,X]=useState(''),[rows,R]=useState(null),[error,E]=useState(''),[play,P]=useState(0);
 useEffect(()=>{if(!db)return;let live=true;db.rpc('fh_season_list').then(r=>{if(!live)return;if(r.error)E(r.error.message);else{const list=(r.data||[]).filter(s=>s.status==='ended'&&s.show_hall!==false);S(list);X(list[0]?.id||'')}});return()=>{live=false}},[db]);
 useEffect(()=>{R(null);if(!db||!selected)return;let live=true;db.rpc('fh_hall',{p_season:selected}).then(r=>{if(!live)return;if(r.error)E(r.error.message);else{E('');R(r.data||[])}});return()=>{live=false}},[db,selected]);
 const s=seasons.find(x=>x.id===selected);
 return <section className="panel fh-hall"><div className="section-title"><h2>歷史賽季名人堂</h2>{rows?.length>0&&<button className="secondary" onClick={()=>P(n=>n+1)}>重播頒獎</button>}</div>{error&&<p className="error">{error}</p>}{!s?<p>尚無公開結算賽季。</p>:<><label className="field"><span>歷史賽季</span><select value={selected} onChange={e=>X(e.target.value)}>{seasons.map(x=><option key={x.id} value={x.id}>{names[x.sport]} · {x.name}</option>)}</select></label><h3>{s.name}</h3><div className="fh-podium" key={selected+'-'+play}>{[2,1,3].map(n=><div className={'fh-podium-place place-'+n} key={n}><div className="fh-podium-winners">{(rows||[]).filter(r=>Number(r.rank)===n).map(r=><div key={r.player_id}><strong>{r.name}</strong><small>{r.points} RP</small></div>)}{!(rows||[]).some(r=>Number(r.rank)===n)&&<small>—</small>}</div><div className="fh-podium-base"><span>{n===1?'♛':'★'}</span><strong>{n}</strong></div></div>)}</div>{rows===null?<p>讀取結算結果中…</p>:rows.length===0?<p>本季沒有有效戰績。</p>:<p>名次以結算快照為準，同名次並列；不重新計算歷史戰績。</p>}</>}</section>
}

export function usePublicTitles(db,ids){
 const key=[...new Set(ids.filter(Boolean))].sort().join(',');
 const [reply,R]=useState(null);
 useEffect(()=>{if(!db||!key)return;let live=true;const list=key.split(',');async function load(){try{const items={};for(let i=0;i<list.length;i+=100){if(!live)return false;const r=await db.rpc('fh_public_titles',{p_players:list.slice(i,i+100)});if(r.error)throw r.error;Object.assign(items,r.data)}if(live)R({key,items});return true}catch{return false}}const loop=startRefreshLoop(load,{interval:60000});return()=>{live=false;loop.stop()}},[db,key]);return reply?.key===key?reply.items:{};
}
export function DisplayTitle({reward}){return reward?<span className={'fh-equipped-title fh-title-small'+styleClass(reward)}>{reward.name}</span>:null}

export function PublicPlayerTitle({db,id}){const titles=usePublicTitles(db,[id]);return <DisplayTitle reward={titles[id]}/>}
