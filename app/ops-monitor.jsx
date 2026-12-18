'use client';
import {useEffect,useState,useRef} from 'react';
import {opsMonitor,monitorSummary,MONITOR_LABELS} from '../lib/ops-monitor.mjs';
import {readRpc,startRefreshLoop,errorMessage} from '../lib/workspace-load.mjs';
const ts=v=>v?new Date(v).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'—';
const port={player:'玩家大廳',dojo:'道館工作台',admin:'平台管理'};
const label=k=>MONITOR_LABELS[k]||k;
const latency=n=>n==null?'—':n+' ms';
// Report bounded anonymous-in-content statistics only when signed in; never retry scores.
export function useOpsReporter(db,user,portal){
 useEffect(()=>{opsMonitor.clear();if(!db||!user?.id)return;let alive=true;const controller=new AbortController();
  const offline=()=>opsMonitor.record({area:'network',kind:'offline',ms:0});window.addEventListener('offline',offline);
  const loop=startRefreshLoop(async()=>{const b=opsMonitor.batch();if(!b.samples.length)return true;
   try{const r=await readRpc(db,'fh_ops_report',{p_portal:portal,p_samples:b.samples},controller.signal);if(r.error)throw r.error;if(alive&&r.data===true)opsMonitor.acknowledge(b.ids);return true}catch{return false}
  },{interval:65000,maxDelay:180000});
  return()=>{alive=false;controller.abort();loop.stop();window.removeEventListener('offline',offline);opsMonitor.clear()};
 },[db,user?.id,portal]);
}
export default function OpsMonitor({db}){
 const [rows,R]=useState(()=>opsMonitor.snapshot()),[report,D]=useState(null),[probe,P]=useState(null),[error,E]=useState(''),[probeErr,PE]=useState(''),[busy,B]=useState(false),[online,O]=useState(true),[auto,A]=useState(true),[tab,T]=useState('cloud'),[filter,F]=useState('all');
 const ref=useRef(null),seq=useRef(0),probing=useRef(false);
 useEffect(()=>opsMonitor.subscribe(()=>R(opsMonitor.snapshot())),[]);
 useEffect(()=>{const change=()=>O(navigator.onLine!==false);change();window.addEventListener('online',change);window.addEventListener('offline',change);return()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change)}},[]);
 useEffect(()=>{if(!db)return;const controller=new AbortController();let live=true;const load=async()=>{try{const r=await readRpc(db,'fh_ops_dashboard',{},controller.signal);if(r.error)throw r.error;if(live){D(r.data);E('')}return true}catch(e){if(live)E(errorMessage(e));return false}};
  const loop=auto?startRefreshLoop(load,{interval:60000,maxDelay:180000}):null;if(!auto)load();ref.current=loop?()=>loop.retry():load;return()=>{live=false;controller.abort();loop?.stop();ref.current=null};
 },[db,auto]);
 useEffect(()=>()=>{seq.current++;probing.current=false},[]);
 async function diagnose(){
  if(probing.current||!db||!online)return;probing.current=true;B(true);PE('');const n=++seq.current,s=performance.now();
  try{const r=await readRpc(db,'fh_ops_probe',{});if(r.error)throw r.error;if(n===seq.current)P({...r.data,roundtrip_ms:Math.round(performance.now()-s)})}
  catch(e){if(n===seq.current){PE(errorMessage(e));P(null)}}finally{if(n===seq.current){B(false);probing.current=false}}
 }
 const sum=monitorSummary(rows),totals=report?.totals||{},recent=(report?.recent||[]).flatMap((r,i)=>r.samples.map((s,j)=>({...s,key:i+':'+j,bucket:r.bucket,portal:r.portal}))).filter(x=>filter==='all'||x.kind===filter);
 return <section className="panel fh-monitor"><div className="section-title"><h2>營運監控中心</h2><button className="secondary" onClick={()=>ref.current?.()}>更新紀錄</button></div>
 <div className="fh-monitor-status"><b className={online?'fh-online':'fh-offline'}>{online?'● 裝置已連網':'● 裝置離線'}</b><span>雲端資料：{error?'讀取失敗':report?'已連線':'讀取中'}</span><label><input type="checkbox" checked={auto} onChange={e=>A(e.target.checked)}/> 每分鐘更新</label></div>
 <div className="fh-monitor-grid"><article><small>本頁連線紀錄（最近 120 筆）</small><strong>{sum.count}</strong><span>失敗 {sum.failures} · 慢查詢 {sum.slow}</span></article><article><small>本頁 P95（含網路／排隊）</small><strong>{latency(sum.p95)}</strong><span>中位數 {latency(sum.median)}</span></article><article><small>近 24 小時回報批次</small><strong>{report?.reports_24h??'—'}</strong><span>逾時 {totals.timeout||0} · 伺服器錯誤 {totals.server||0}</span></article><article><small>最近主動診斷</small><strong>{latency(probe?.roundtrip_ms)}</strong><span>DB 程序 {latency(probe?.db_ms)}</span></article></div>
 <div className="fh-monitor-probe"><div><h3>連線診斷</h3><p>測試目前登入與資料庫的實際輕量查詢；不讀取個資、不修改賽果。</p>{probe&&<p>成功 · {ts(probe.time)} · 進行中賽事 {probe.running_sample>=101?'100+':probe.running_sample}</p>}{probeErr&&<p className="error" role="alert">{probeErr}</p>}</div><button onClick={diagnose} disabled={busy||!online}>{busy?'診斷中…':'執行診斷'}</button></div>
 {error&&<p className="error" role="alert">{error}；顯示最後成功讀取的資料。</p>}
 <nav className="actions"><button className={tab==='cloud'?'':'secondary'} onClick={()=>T('cloud')}>雲端異常紀錄</button><button className={tab==='local'?'':'secondary'} onClick={()=>T('local')}>本頁請求明細</button></nav>
 {tab==='cloud'?<><div className="fh-monitor-actions"><span>近 7 天 · 最近 80 批（資料回報不等同完整服務日誌）</span><select aria-label="異常篩選" value={filter} onChange={e=>F(e.target.value)}><option value="all">全部異常</option>{['slow','timeout','offline','client','server','network'].map(k=><option value={k} key={k}>{label(k)}</option>)}</select></div>{!recent.length?<p>{report?'目前沒有符合條件的回報。':'尚未讀取紀錄。'}</p>:<div className="tablewrap"><table><thead><tr><th>時間</th><th>頁面</th><th>類型</th><th>次數</th><th>最長耗時</th></tr></thead><tbody>{recent.map(x=><tr key={x.key}><td>{ts(x.bucket)}</td><td>{port[x.portal]}</td><td>{label(x.area)} · {label(x.kind)}</td><td>{x.count}</td><td>{latency(x.max_ms)}</td></tr>)}</tbody></table></div>}</>:<><p>僅本分頁記憶體中的 HTTP 呼叫及連線逾時事件；登出或關閉頁面後清除。</p><div className="tablewrap"><table><thead><tr><th>時間</th><th>類型</th><th>結果</th><th>耗時</th></tr></thead><tbody>{rows.slice().reverse().map(x=><tr key={x.id}><td>{ts(x.at)}</td><td>{label(x.area)}</td><td>{label(x.kind)} {x.status||''}</td><td>{latency(x.ms)}</td></tr>)}</tbody></table></div></>}
 <small>慢請求定義為 2.5 秒以上。登入瀏覽器在可連線時每分鐘最多回報一批異常；不保存 URL、查詢內容、權杖或錯誤原文。離線關頁、未登入、服務故障期間未成功回報的資料不會出現在雲端。顯示最近 7 天，回報時清理逾期資料並限制 4,000 批；不代表 Vercel 或 Supabase 官方監控。</small>
 </section>
}
