'use client';
import {useEffect,useState} from 'react';
import {readRpc} from '../lib/workspace-load.mjs';
const size=n=>n>=1024**3?(n/1024**3).toFixed(2)+' GB':n>=1024**2?(n/1024**2).toFixed(2)+' MB':(n/1024).toFixed(1)+' KB';
export default function Operations({db}){
 const [d,D]=useState(null),[error,E]=useState(''),[busy,B]=useState(false),[all,A]=useState(false),[online,O]=useState(true);
 async function load(){B(true);E('');try{const r=await readRpc(db,'fh_operations_health',{});if(r.error)throw r.error;D(r.data)}catch(e){E(e.message)}finally{B(false)}}
 useEffect(()=>{load();const network=()=>O(navigator.onLine);network();window.addEventListener('online',network);window.addEventListener('offline',network);return()=>{window.removeEventListener('online',network);window.removeEventListener('offline',network)}},[db]);
 const tables=d?.tables||[],alerts=tables.filter(t=>!t.rls||t.anon_write),privateNames=['staff','friends','memberships','fh_showcase_prefs','fh_achievement_awards','fh_equipped_rewards','duel_room_rosters','duel_battle_actions'],privateGrant=tables.filter(t=>privateNames.includes(t.name)&&(t.anon_select||t.anon_write));
 return <section className="panel fh-operations"><div className="section-title"><h2>營運與資料庫健康中心</h2><button disabled={busy} onClick={load}>{busy?'檢查中…':'重新檢查'}</button></div>{error&&<p className="error" role="alert">{error}</p>}
 <div className="fh-ops-grid"><article><small>瀏覽器網路狀態</small><strong>{online?'已連網':'離線'}</strong><small>{online?'不代表資料庫一定可達':'恢復網路會重新同步'}</small></article><article><small>public 資料表總量（含索引）</small><strong>{d?size(Number(d.public_bytes)):'—'}</strong><small>Supabase Usage 才是方案實際用量</small></article><article><small>權限風險提示</small><strong>{d?alerts.length+privateGrant.filter(t=>!alerts.some(a=>a.name===t.name)).length:'—'}</strong><small>RLS／匿名 grants 初步檢查</small></article></div>
 {d&&<><small>最近檢查：{new Date(d.checked_at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</small>{alerts.length+privateGrant.length>0?<div className="notice">需人工確認：{[...new Set([...alerts,...privateGrant].map(t=>t.name))].join('、')}。授權存在不等於可繞過 RLS。</div>:<p>未發現上述檢查項目的風險。仍須持續驗證各角色的資料列權限。</p>}<div className="tablewrap"><table><thead><tr><th>資料表</th><th>容量</th><th>估計筆數</th><th>RLS</th><th>匿名 SELECT</th><th>匿名寫入</th></tr></thead><tbody>{tables.slice(0,all?tables.length:12).map(t=><tr key={t.name}><td>{t.name}</td><td>{size(Number(t.bytes))}</td><td>{t.estimated_rows}</td><td>{t.rls?'啟用':'需確認'}</td><td>{t.anon_select?'有':'無'}</td><td>{t.anon_write?'需確認':'無'}</td></tr>)}</tbody></table></div><button className="secondary" onClick={()=>A(!all)}>{all?'收合':'顯示所有資料表'}</button></>}
 <h3>備份與容量管理</h3><p>本版不自動清除資料、不在網站保存資料庫密碼。建議升級前完成 Supabase 備份／匯出並另存 Storage 圖片；安裝包附本機 public schema 備份工具，需另安裝 PostgreSQL 客戶端及設定連線。</p><p>總容量僅為 public schema 資料表及索引，不含 Auth、Storage 物件、流量、Realtime 配額或平台保留量。實際配額請以 Supabase Usage 與 Vercel Usage 為準。</p>
 </section>
}
