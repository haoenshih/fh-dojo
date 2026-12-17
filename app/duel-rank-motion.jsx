'use client';
import {useEffect,useRef,useState} from 'react';
import {tierInfo,signedDelta} from '../lib/duel-ratings.mjs';
import {RANK_MOTION_PREF,rankSnapshot,acknowledgeRank,motionLabel} from '../lib/duel-rank-motion.mjs';
function storage(){try{return window.localStorage}catch{return null}}
const GLYPHS={bronze:'I',silver:'II',gold:'III',platinum:'IV',diamond:'V',master:'VI',grandmaster:'VII',legend:'VIII'};
export function RankBadge({tier,large=false,animated=false}){
 const t=tierInfo(tier);
 return <span className={'rank-badge rank-v217 rank-'+t.id+(large?' large':'')+(animated?' rank-animated':'')} style={{'--rank-color':t.color}}>
  <span className="rank-emblem" aria-hidden="true"><span className="rank-halo"/><span className="rank-wings"/><span className="rank-metal"><span className="rank-facet"/><span className="rank-core"><span className="rank-glyph">{GLYPHS[t.id]}</span></span><span className="rank-sheen"/></span><span className="rank-crown"/>{['diamond','master','grandmaster','legend'].includes(t.id)&&<span className="rank-stars">{[0,1,2,3,4,5].map(i=><span key={i} style={{'--n':i}}/>)}</span>}{t.id==='legend'&&<span className="rank-orbit"><span/><span/><span/></span>}</span><b>{t.label}</b>
 </span>
}
export function useRankMotion(uid,mine,startsAt){
 const [enabled,setEnabled]=useState(true),[ready,setReady]=useState(false),[cue,setCue]=useState(null);
 useEffect(()=>{try{setEnabled(storage()?.getItem(RANK_MOTION_PREF)!=='off')}catch{}setReady(true)},[]);
 const snapshot=rankSnapshot(mine,startsAt),stamp=snapshot?JSON.stringify(snapshot):'';
 useEffect(()=>{if(!ready||!uid||!stamp)return;const next=acknowledgeRank(storage(),uid,JSON.parse(stamp));if(next)setCue(next)},[ready,uid,stamp]);
 function toggle(){setEnabled(v=>{try{storage()?.setItem(RANK_MOTION_PREF,v?'off':'on')}catch{}return !v})}
 return {enabled:ready&&enabled,toggle,cue,clear:()=>setCue(null)};
}
export function AnimatedPoints({points,cue,enabled}){
 const [value,setValue]=useState(points);
 useEffect(()=>{if(!enabled||!cue||cue.points!==points||!cue.delta||window.matchMedia('(prefers-reduced-motion: reduce)').matches){setValue(points);return}let id,start;function frame(t){if(start===undefined)start=t;const p=Math.min(1,(t-start)/850);setValue(Math.round(cue.previous+(points-cue.previous)*(1-Math.pow(1-p,3))));if(p<1)id=requestAnimationFrame(frame)}setValue(cue.previous);id=requestAnimationFrame(frame);return()=>cancelAnimationFrame(id)},[points,cue,enabled]);
 return <strong aria-label={String(points)+' 積分'}>{value}</strong>
}
export function RankMotionDialog({cue,onClose,enabled}){
 const dialog=useRef(null);
 useEffect(()=>{const el=dialog.current;if(!el)return;try{if(!el.open)el.showModal()}catch{el.setAttribute('open','')}return()=>{if(el.open)el.close()}},[]);
 const tier=tierInfo(cue.to),before=tierInfo(cue.from),promotion=cue.kind==='promotion'||cue.demo,change=cue.from!==cue.to;
 return <dialog ref={dialog} className={'rank-motion-dialog '+(enabled?'':'rank-motion-off')+' '+(promotion?'celebrating':'')} onCancel={e=>{e.preventDefault();onClose()}} aria-labelledby="rank-motion-title" style={{'--rank-color':tier.color}}>
 <div className="rank-modal-bg" aria-hidden="true"><div className="rank-rays"/><div className="rank-wave"/>{[0,1,2,3,4,5,6,7,8,9,10,11].map(i=><span key={i} style={{'--n':i}}/>)}</div>
 <div className="rank-modal-content"><button className="secondary rank-modal-close" onClick={onClose} aria-label="關閉動畫">✕</button><p className="rank-modal-kicker">{cue.demo?'效果預覽 · 不會變更實際積分':'決鬥段位 · 已同步最新戰績'}</p><h2 id="rank-motion-title">{motionLabel[cue.kind]}</h2>
 <div className="rank-modal-emblem"><RankBadge tier={cue.to} large animated={enabled}/></div>{change&&<p className="rank-modal-transition">{before.label} → {tier.label}</p>}
 <div className="rank-modal-points"><span className={cue.delta>0?'rating-plus':cue.delta<0?'rating-minus':''}>{signedDelta(cue.delta)} RP</span><AnimatedPoints points={cue.points} cue={cue} enabled={enabled}/></div>
 {cue.streak>=3&&<span className="rank-streak">連勝 {cue.streak} 場</span>}{cue.kind==='adjustment'&&<p>戰績重新結算，顯示與上次查看時的積分差額。</p>}<button autoFocus onClick={onClose}>{cue.demo?'返回段位':'確認'}</button></div></dialog>
}
