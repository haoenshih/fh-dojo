'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ELEMENT_COLORS} from '../lib/duel-mastery.mjs';
import {battleMotion,motionFrame,MOTION_KEY} from '../lib/duel-motion.mjs';

export function useBattleMotion(room,userId){
 const previous=useRef(null),timer=useRef(null),[cue,setCue]=useState(null),[motion,setMotion]=useState(true),[systemReduced,setSystemReduced]=useState(false),[ready,setReady]=useState(false);
 useEffect(()=>{
  try{setMotion(localStorage.getItem(MOTION_KEY)!=='off')}catch{}
  const media=window.matchMedia('(prefers-reduced-motion: reduce)');
  const update=()=>setSystemReduced(media.matches);update();setReady(true);
  media.addEventListener?.('change',update);return()=>media.removeEventListener?.('change',update);
 },[]);
 useLayoutEffect(()=>{
  const next=motionFrame(room),prev=previous.current;
  if(!next){previous.current=null;clearTimeout(timer.current);setCue(null);return}
  if(!prev||prev.id!==next.id){previous.current=next;clearTimeout(timer.current);setCue(null);return}
  if(next.revision<=prev.revision)return;
  previous.current=next;
  const freshCue=battleMotion(prev,room,userId);
  clearTimeout(timer.current);setCue(freshCue);
  if(freshCue)timer.current=setTimeout(()=>setCue(current=>current?.revision===freshCue.revision?null:current),freshCue.result?3200:2400);
 },[room,userId]);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 function toggle(){const next=!motion;setMotion(next);try{localStorage.setItem(MOTION_KEY,next?'on':'off')}catch{}}
 return {cue,motion,systemReduced,toggle,animated:ready&&motion&&!systemReduced};
}
export function MotionBar({cue,motion,systemReduced,toggle,compact=false}){
 return <div className="duel-motion-bar"><div className="duel-motion-feed" aria-live="polite" aria-atomic="true">
 {cue?<div key={cue.revision} className={'duel-motion-caption motion-'+cue.kind}>
 <div className="duel-motion-title"><strong>{cue.title}</strong>{cue.turn&&<span>{cue.turn}</span>}</div>
 {cue.description&&<small>{cue.description}</small>}
 {typeof cue.dice==='boolean'&&<span className={'duel-dice '+(cue.dice?'dice-success':'dice-fail')}><i aria-hidden="true">⚄</i>{cue.dice?'追加效果判定成功':'追加效果判定失敗'}</span>}
 </div>:<small className="duel-motion-idle">等待下一次實體判定</small>}</div>
 {!compact&&<button type="button" className="secondary duel-motion-toggle" aria-pressed={motion} onClick={toggle} title={systemReduced?'系統已啟用減少動態效果':'切換戰鬥動畫'}>{!motion?'動畫：關':systemReduced?'動畫：減量':'動畫：開'}</button>}</div>
}
export function PortraitFx({cue,slot,revision}){
 if(!cue)return null;
 const change=cue.changes.find(x=>x.slot===slot);
 const style=change?.ko?'ko':cue.swap?'swap':cue.shieldBreak?'shield-break':change?.delta<0?'damage':change?.delta>0?'heal':cue.baseImmune?'guard':cue.impact?'impact':cue.attack|| (cue.shieldGain?'shield':'');
 if(!style)return null;
 return <div key={revision+'-'+style} className={'duel-portrait-fx portrait-'+style} style={{'--impact-color':ELEMENT_COLORS[cue.impactElement]||'#ffe598'}} aria-hidden="true"><i/><i/><i/><i/><b/>{['damage','impact','ko','shield-break','guard'].includes(style)&&<span className="fh2425-impact-pixels">{Array.from({length:8},(_,i)=><em key={i} style={{'--pixel':i}}/>)}</span>}{cue.baseImmune&&<span className="fh2425-guard-label">免疫基礎傷害</span>}{change?.ko&&<strong>KO</strong>}{style==='miss'&&<strong className="fh-miss-label">MISS</strong>}{cue.shieldBreak&&<span className="duel-shield-break-label">護盾破碎</span>}</div>
}
export function HPDelta({change,revision}){
 if(!change)return null;
 return <span key={revision+'-'+change.slot} className={'duel-hp-delta '+(change.delta>0?'gain':'loss')} aria-label={'血量變化 '+(change.delta>0?'+':'')+change.delta}>{change.delta>0?'+':''}{change.delta}</span>
}
export function ResultFx({cue}){
 if(!cue?.result)return null;
 const victory=cue.result==='victory',draw=cue.result==='draw';
 return <div key={cue.revision} className={'duel-result-fx '+cue.result} aria-hidden="true"><div className="duel-result-rays"/><div className="duel-result-copy"><small>{draw?'DRAW':victory?'VICTORY':'DEFEAT'}</small><strong>{draw?'平局':victory?'勝利':'敗北'}</strong></div>{victory&&Array.from({length:12},(_,i)=><i key={i} style={{'--i':i}}/>)}</div>
}
