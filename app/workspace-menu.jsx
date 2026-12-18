'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {PORTALS,portalAllowed} from '../lib/portals.mjs';
const playerItems=[['notifications','通知中心'],['pushSettings','通知設定'],['resultReview','賽果確認'],['playerCard','選手證']];
export default function WorkspaceMenu({portal,access,user,login,logout,inbox,changeTab}){
 const [open,O]=useState(false),root=useRef(null),trigger=useRef(null),id=useId();
 useEffect(()=>{if(!open)return;const outside=e=>{if(!root.current?.contains(e.target))O(false)};const escape=e=>{if(e.key==='Escape'){O(false);trigger.current?.focus()}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)}},[open]);
 useEffect(()=>O(false),[portal,user?.id]);
 const act=fn=>{O(false);fn?.()};
 const unread=Number(inbox?.unread)||0;
 return <div className="fh-workspace-menu" ref={root}>
  <button type="button" className="secondary fh-workspace-menu-trigger" ref={trigger} aria-expanded={open} aria-controls={id} aria-label={'主選單'+(unread?'，未讀通知 '+unread:'')} onClick={()=>O(v=>!v)}><span aria-hidden="true" className="fh-workspace-menu-bars"><i/><i/><i/></span>{unread>0&&<b className="fh-menu-badge">{unread>99?'99+':unread}</b>}</button>
  {open&&<div className="fh-workspace-menu-sheet" id={id} role="group" aria-label="主選單">
   <button type="button" className="fh-menu-auth" onClick={()=>act(user?logout:login)}>{user?'登出':'Google 登入'}</button>
   {portal==='player'&&playerItems.map(([id,label])=><button className="secondary" type="button" key={id} onClick={()=>act(()=>changeTab(id))}>{label}{id==='notifications'&&unread>0&&<b>{unread>99?'99+':unread}</b>}</button>)}
   {Object.entries(PORTALS).filter(([p])=>p!==portal&&portalAllowed(p,access)).map(([p,v])=><a key={p} onClick={()=>O(false)} href={v.path}>{v.label} <span aria-hidden="true">↗</span></a>)}
  </div>}
 </div>
}
