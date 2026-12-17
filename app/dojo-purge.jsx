'use client';
import {useEffect,useRef,useState} from 'react';
import DojoRemove from './dojo-remove.jsx';
import {archivedDojoOptions,dojoSuffix,canPurgeDojo} from '../lib/dojo-purge.mjs';
import {readRpc,errorMessage} from '../lib/workspace-load.mjs';
import './dojo-purge.css';
const labels={events:'賽事',entries:'報名紀錄',matches:'對戰比分',heats:'多人場次',official_rooms:'正式決鬥房間',memberships:'道館成員歷史',requests:'加入申請',staff:'道館權限',announcements:'公告',dojo_cups:'相關聯合淘汰賽（整棵籤表）',dojo_battles:'道館對抗賽（雙方紀錄）',dojo_activities:'道館活動',review_rooms:'保留的獨立決鬥（解除裁判關聯）'};
export default function ArchivedDojoManager({db,stores,busy,restore,onPurged}){
 const list=archivedDojoOptions(stores);
 const [picked,P]=useState(''),[result,R]=useState(null),[message,M]=useState('');
 const store=list.find(s=>s.id===picked);
 return <section className="panel fh-archived-dojos"><div className="section-title"><h2>歷史道館管理</h2><span>{list.length} 間已移除</span></div>
 <p>玩家的一般道館選單已隱藏歷史道館。此處可恢復道館，或永久清除其相關紀錄。</p>
 {message&&<p role="status" className="notice">{message}</p>}
 {!list.length?<p className="empty">目前沒有已移除道館。</p>:<div className="fh-archive-list">{list.map(s=><button type="button" className="secondary" aria-expanded={picked===s.id} key={s.id} onClick={()=>{P(picked===s.id?'':s.id);M('');R(null)}}><span><strong>{s.name}</strong><small>{s.region} · ID {dojoSuffix(s.id)}</small></span><span>{picked===s.id?'收合 −':'管理 ＋'}</span></button>)}</div>}
 {store&&<PurgePanel key={store.id} db={db} store={store} blocked={busy} restore={restore} onDone={async data=>{R(data);M('已永久清除「'+store.name+'」，共 '+data.events+' 場賽事、'+data.matches+' 場對戰；稽核編號 '+data.audit_id+'。');P('');await onPurged()}}/>}
 {result&&<small>不會清除其他道館及玩家帳號。</small>}</section>
}
function PurgePanel({db,store,blocked,restore,onDone}){
 const [preview,Q]=useState(null),[name,N]=useState(''),[suffix,S]=useState(''),[reason,V]=useState(''),[ack,A]=useState(false),[loading,L]=useState(false),[pending,B]=useState(false),[error,E]=useState(''),[seq,F]=useState(0);
 const lock=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{if(!db)return;const c=new AbortController();Q(null);L(true);E('');A(false);
 readRpc(db,'fh_dojo_purge_preview',{p_store:store.id},c.signal).then(r=>{if(c.signal.aborted)return;if(r.error)throw r.error;Q(r.data)}).catch(e=>{if(!c.signal.aborted)E(errorMessage(e))}).finally(()=>{if(!c.signal.aborted)L(false)});
 return()=>c.abort()},[db,store.id,seq]);
 const valid=canPurgeDojo(store,preview,name,suffix,reason,ack);
 async function submit(e){e.preventDefault();if(blocked||pending||lock.current||!valid)return;
 lock.current=true;B(true);E('');
 try{const r=await readRpc(db,'fh_purge_dojo',{p_store:store.id,p_confirm:name,p_suffix:suffix,p_reason:reason.trim()},undefined,90000);if(r.error)throw r.error;if(!r.data?.audit_id)throw Error('未取得清除結果');await onDone(r.data)}
 catch(e){if(mounted.current){E(errorMessage(e)+'。如果連線中斷，請重新整理確認清除結果。');Q(null);A(false)}}
 finally{lock.current=false;if(mounted.current)B(false)}
 }
 return <div className="fh-archive-detail"><h3>{store.name} · {store.region} · {dojoSuffix(store.id)}</h3>
 <DojoRemove store={store} busy={blocked||pending} onChange={restore}/>
 <section className="fh-event-delete"><h3>永久清除（無法復原）</h3><p>清除該館賽事、比分、成員與管理資料；有效排行榜可能重新計算。其他道館、玩家帳號、獨立決鬥及已結算賽季仍受保護。請先備份資料庫。</p>
 <button type="button" className="secondary" disabled={loading||pending||blocked} onClick={()=>F(x=>x+1)}>{loading?'正在讀取…':'重新檢查清除範圍'}</button>
 {error&&<p role="alert" className="error">{error}</p>}{preview&&<><div className="fh-delete-count">{Object.entries(labels).map(([k,label])=><span key={k}>{label}：{preview[k]??0}</span>)}</div>
 {preview.blocked?<p className="error" role="alert">{preview.blocked}。仍可保持隱藏。</p>:<form onSubmit={submit}><label className="field"><span>完整道館名稱</span><input value={name} onChange={e=>N(e.target.value)} placeholder={store.name} disabled={pending} required/></label><label className="field"><span>道館識別碼末 8 碼（{dojoSuffix(store.id)}）</span><input value={suffix} onChange={e=>S(e.target.value)} disabled={pending} required autoComplete="off"/></label><label className="field"><span>永久清除原因</span><input maxLength={500} required value={reason} onChange={e=>V(e.target.value)} disabled={pending}/></label><label className="fh-purge-ack"><input type="checkbox" checked={ack} onChange={e=>A(e.target.checked)} disabled={pending}/>我確認已備份，理解清除資料無法復原</label><button className="fh-delete-trigger" disabled={!valid||blocked||pending}>{pending?'正在永久清除…':'永久清除這間道館'}</button></form>}</>}</section></div>
}
