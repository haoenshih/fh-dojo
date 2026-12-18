'use client';
import {useEffect,useId,useRef,useState} from 'react';

export default function BattleMenu({fullscreen,openDrawer,media,motion,onExit}){
 const [open,setOpen]=useState(false),root=useRef(null),trigger=useRef(null),id=useId();
 useEffect(()=>{
  if(!open)return;
  const outside=e=>{if(!root.current?.contains(e.target))setOpen(false)};
  const key=e=>{if(e.key==='Escape'){e.preventDefault();setOpen(false);trigger.current?.focus()}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key)};
 },[open]);
 const act=fn=>{setOpen(false);fn?.()};
 return <div className="fh2424-menu" ref={root}>
   <button ref={trigger} type="button" className="fh2424-menu-trigger" aria-label="對戰選單" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(v=>!v)}>
    <span className="fh2424-menu-glyph" aria-hidden="true"><i/><i/><i/></span>
   </button>
   {open&&<div id={id} className="fh2424-menu-popover" role="group" aria-label="對戰功能">
    <button type="button" onClick={()=>act(fullscreen)}>全螢幕</button>
    <button type="button" onClick={()=>act(openDrawer)}>紀錄與設定</button>
    {media.available&&media.audioState!=='running'&&<button type="button" onClick={()=>act(media.enable)}>啟用聲音</button>}
    <button type="button" aria-pressed={motion.motion} onClick={()=>act(motion.toggle)}>{!motion.motion?'動畫：關':motion.systemReduced?'動畫：減量':'動畫：開'}</button>
    <button type="button" className="fh2424-menu-exit" onClick={()=>act(onExit)}>離開畫面</button>
   </div>}
 </div>
}
