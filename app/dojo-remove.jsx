'use client';
import {useState} from 'react';
import './event-delete.css';
export default function DojoRemove({store,busy,onChange}){
 const [open,setOpen]=useState(false),[name,setName]=useState(''),[reason,setReason]=useState('');
 const removed=store.active===false,action=removed?'恢復道館':'移除道館';
 return <section className="fh-event-delete">{!open?<button type="button" className={removed?'secondary':'fh-delete-trigger'} disabled={busy} onClick={()=>setOpen(true)}>{action}</button>:<form onSubmit={async e=>{e.preventDefault();if(busy||name!==store.name||!reason.trim())return;const ok=await onChange(store.id,removed,name,reason.trim());if(ok){setOpen(false);setName('');setReason('')}}}>
 <h3>{action}「{store.name}」</h3><p>{removed?'恢復後可重新建立賽事及指派裁判。':'移除後不再出現在可營運道館清單，不可開賽；保留歷史賽果、玩家與積分。請先移除未開始賽事，完成進行中的賽事及裁判決鬥。'}</p>
 <label className="field"><span>輸入完整道館名稱確認</span><input value={name} onChange={e=>setName(e.target.value)} placeholder={store.name} required disabled={busy}/></label><label className="field"><span>原因</span><input value={reason} onChange={e=>setReason(e.target.value)} required maxLength={500} disabled={busy}/></label>
 <div className="fh-delete-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setOpen(false);setName('');setReason('')}}>取消</button><button className={removed?'':'fh-delete-trigger'} disabled={busy||name!==store.name||!reason.trim()}>{action}</button></div></form>}</section>
}
