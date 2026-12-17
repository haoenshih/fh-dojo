'use client';
import {useState,useEffect} from 'react';
import './event-delete.css';
export default function EventDelete({event,entries,matches,heats,busy,onDelete}){
 const [open,setOpen]=useState(false),[name,setName]=useState(''),[reason,setReason]=useState('');
 useEffect(()=>{setOpen(false);setName('');setReason('')},[event.id]);
 return <section className="fh-event-delete">
 {!open?<button type="button" className="fh-delete-trigger" disabled={busy} onClick={()=>setOpen(true)}>移除賽事</button>:<form onSubmit={async e=>{e.preventDefault();if(busy||name!==event.name||!reason.trim())return;const ok=await onDelete(event.id,name,reason.trim());if(ok){setOpen(false);setName('');setReason('')}}}>
 <h3>永久移除「{event.name}」</h3><p>將移除參賽名單、抽籤、比分、對戰表、復活券、賽果及關聯正式決鬥房間。無法還原。</p>
 <div className="fh-delete-count"><span>報名 {entries} 筆</span><span>對戰 {matches} 場</span><span>多人場次 {heats} 場</span></div>
 <p>未凍結的排名將依剩餘資料重算；已結算賽季的相關賽事會被阻擋。已發放的成就及收藏不會自動撤銷。</p>
 <label className="field"><span>輸入完整賽事名稱確認</span><input aria-label="確認賽事名稱" value={name} onChange={e=>setName(e.target.value)} placeholder={event.name} required disabled={busy}/></label>
 <label className="field"><span>刪除原因</span><input value={reason} onChange={e=>setReason(e.target.value)} placeholder="例如：測試賽事建立錯誤" maxLength={500} required disabled={busy}/></label>
 <div className="fh-delete-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setOpen(false);setName('');setReason('')}}>取消</button><button className="fh-delete-trigger" disabled={busy||name!==event.name||!reason.trim()} type="submit">{busy?'處理中…':'永久刪除賽事與比分'}</button></div></form>}
 </section>
}
