'use client';
import {useState,useRef,useEffect,useCallback} from 'react';
import {PUSH_KINDS,pushHref,keyBytes} from '../lib/push.mjs';
import {readRpc,startRefreshLoop} from '../lib/workspace-load.mjs';
import {noticeTime} from '../lib/notifications.mjs';
const vapid=process.env.NEXT_PUBLIC_FH_VAPID_PUBLIC_KEY;
const prefsKey='fh-notification-preferences';
function prefs(){try{return {sound:false,vibrate:false,...JSON.parse(localStorage.getItem(prefsKey)||'{}')}}catch{return {sound:false,vibrate:false}}}
let audio=null;
function unlockAudio(){try{audio||=new (window.AudioContext||window.webkitAudioContext)();return audio.resume()}catch{return Promise.reject(Error('此裝置不支援音效'))}}
async function chime(){if(!audio||audio.state!=='running')return;try{[660,880,990].forEach((f,i)=>{const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime+i*.13;o.type='square';o.frequency.value=f;g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.001,t+.11);o.connect(g);g.connect(audio.destination);o.start(t);o.stop(t+.12)})}catch{}}
function supported(){return typeof window!=='undefined'&&window.isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window}
async function activeSubscription(){if(typeof navigator==='undefined'||!('serviceWorker'in navigator))return null;const r=await navigator.serviceWorker.getRegistration('/');return r?await r.pushManager.getSubscription():null}
async function rpc(db,name,args={}){const r=await readRpc(db,name,args,undefined);if(r.error)throw r.error;return r.data}
const localIdKey=id=>'fh-push-device:'+id;
function getLocal(id){try{return localStorage.getItem(localIdKey(id))}catch{return null}}
function setLocal(id,value){try{value?localStorage.setItem(localIdKey(id),value):localStorage.removeItem(localIdKey(id))}catch{}}
export async function detachPush(db,id){
 try{const s=await activeSubscription();if(s){try{await readRpc(db,'fh_push_unsubscribe',{p_endpoint:s.endpoint},undefined,4000)}catch{}await s.unsubscribe()}else if(id&&getLocal(id)){try{await readRpc(db,'fh_push_remove_device',{p_id:getLocal(id)},undefined,4000)}catch{}}}
 catch{}finally{if(id)setLocal(id,null)}
}
export function LiveCallAlerts({db,userId,onRead}){
 const [rows,setRows]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[hidden,setHidden]=useState([]);
 const seen=useRef(new Set()),loopRef=useRef(null),dialog=useRef(null);
 useEffect(()=>{function unlock(){if(prefs().sound&&(!audio||audio.state!=='running'))unlockAudio().catch(()=>{})}window.addEventListener('pointerdown',unlock);return()=>window.removeEventListener('pointerdown',unlock)},[]);
 useEffect(()=>{let stopped=false;const abort=new AbortController();
  async function load(){try{const r=await readRpc(db,'fh_my_live_alerts',{},abort.signal);if(r.error)throw r.error;if(!stopped){const items=Array.isArray(r.data)?r.data:[];setRows(items);const fresh=items.some(x=>!seen.current.has(x.id));items.forEach(x=>seen.current.add(x.id));if(fresh){const p=prefs();if(p.sound)chime();if(p.vibrate)try{navigator.vibrate?.([220,100,220])}catch{}}}return true}catch{return false}}
  const loop=startRefreshLoop(load,{interval:20000,maxDelay:120000});loopRef.current=loop;
  const channel=db.channel('fh-live-calls-'+userId+'-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'INSERT',schema:'public',table:'fh_notifications',filter:'player_id=eq.'+userId},e=>{if(['call','next_call'].includes(e.new?.kind))loop.request()}).subscribe();
  return()=>{stopped=true;abort.abort();loop.stop();db.removeChannel(channel);loopRef.current=null}
 },[db,userId]);
 const n=rows.find(x=>!hidden.includes(x.id));
 useEffect(()=>{if(n)dialog.current?.showModal?.();else dialog.current?.close?.();setError('')},[n?.id]);
 async function ack(){if(!n||busy)return;setBusy(true);setError('');try{await rpc(db,'fh_ack_live_alert',{p_notice:n.id});setHidden(h=>[...h,n.id]);onRead?.();loopRef.current?.request()}catch(e){setError(e.message||'確認失敗，請重試')}finally{setBusy(false)}}
 function later(){if(n)setHidden(h=>[...h,n.id])}
 return <dialog className="fh-call-dialog" ref={dialog} onCancel={e=>{e.preventDefault();later()}}>{n&&<div className="fh-call-content" data-kind={n.kind}><div className="fh-call-kicker">{n.kind==='call'?'● 現場叫號':'◷ 下一場準備'}</div><h2>{n.station?('第 '+n.station+' 號台'):n.title}</h2><p>{n.body}</p>{rows.filter(x=>!hidden.includes(x.id)).length>1&&<small>另有待確認通知</small>}<div className="actions"><button autoFocus disabled={busy} onClick={ack}>{busy?'確認中…':'我已收到'}</button><button disabled={busy} className="secondary" onClick={later}>稍後</button><a className="button secondary" href={pushHref(n.event_id)}>查看賽況</a></div>{error&&<p className="error" role="alert">{error}</p>}<small>收到不代表報到或開始比賽，請依裁判指示。</small></div>}</dialog>
}
export function PushSettings({db,user,login}){
 const [devices,setDevices]=useState([]),[preference,setPreference]=useState({sound:false,vibrate:false}),[cap,setCap]=useState(false),[permission,setPermission]=useState('default'),[local,setCurrent]=useState(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[err,setErr]=useState('');
 const refresh=useCallback(async()=>{if(!db||!user)return;try{setDevices(await rpc(db,'fh_push_my_devices'));const s=await activeSubscription();setCurrent(s?getLocal(user.id):null)}catch(e){setErr(e.message)}},[db,user?.id]);
 useEffect(()=>{setCap(supported());setPermission(typeof Notification!=='undefined'?Notification.permission:'unsupported');setPreference(prefs());refresh()},[refresh]);
 async function action(fn){setBusy(true);setErr('');setMsg('');try{await fn();await refresh()}catch(e){setErr(e.message||String(e))}finally{setBusy(false)}}
 function changePreference(k,v){const next={...preference,[k]:v};setPreference(next);try{localStorage.setItem(prefsKey,JSON.stringify(next))}catch{}}
 async function enable(){
  if(!vapid||!cap){setErr('手機推播尚未設定或裝置不支援。');return}
  let perm;try{perm=await Notification.requestPermission()}catch(e){setErr(e.message);return}
  setPermission(perm);if(perm!=='granted'){setErr('未取得通知權限，請到瀏覽器或系統設定允許通知。');return}
  await action(async()=>{await navigator.serviceWorker.register('/fh-sw.js',{scope:'/'});const ready=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('推播服務啟動逾時，請重新整理後再試')),15000))]);
   const bytes=keyBytes(vapid);let s=await ready.pushManager.getSubscription();
   if(s){const old=s.options?.applicationServerKey;if(old&&String(new Uint8Array(old))!==String(bytes)){await rpc(db,'fh_push_unsubscribe',{p_endpoint:s.endpoint});await s.unsubscribe();s=null}}
   let created=false;if(!s){s=await ready.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});created=true}
   try{const j=s.toJSON();const id=await rpc(db,'fh_push_subscribe',{p_endpoint:j.endpoint,p_p256dh:j.keys?.p256dh,p_auth:j.keys?.auth});setLocal(user.id,id);setMsg('此裝置已登記。請發送測試通知確認實際推播。')}
   catch(e){if(created)await s.unsubscribe();throw e}
  })
 }
 function remove(id){return action(async()=>{if(id===local){const s=await activeSubscription();if(s)await s.unsubscribe();setLocal(user.id,null)}await rpc(db,'fh_push_remove_device',{p_id:id});setMsg('裝置已移除')})}
 if(!db||!user)return <section className="panel"><h2>通知設定</h2><p>請先登入。</p><button onClick={login}>Google 登入</button></section>;
 return <section className="panel fh-push-panel"><h2>即時提醒</h2><p>開啟網站時，叫號和下一場準備會顯示彈窗，不需要開啟手機推播。</p><div className="actions"><button className={preference.sound?'':'secondary'} onClick={async()=>{if(preference.sound){changePreference('sound',false);return}try{await unlockAudio();changePreference('sound',true);chime()}catch(e){setErr(e.message)}}}>提示音：{preference.sound?'開啟':'關閉'}</button><button className={preference.vibrate?'':'secondary'} onClick={()=>{changePreference('vibrate',!preference.vibrate);if(!preference.vibrate)navigator.vibrate?.(180)}}>震動：{preference.vibrate?'開啟':'關閉'}</button></div><small>音效和震動由瀏覽器與裝置控制；音效可能需每次開啟網站後再次點擊。</small><h2>手機推播</h2><p>允許通知後，即使切換至其他應用程式，也有機會收到叫號訊息。</p><div className="fh-push-state">{local&&devices.some(x=>x.id===local)?'● 此裝置已登記':!vapid?'尚未設定推播服務':!cap?'此瀏覽器目前不支援推播':'此裝置尚未啟用'} · 權限：{permission==='granted'?'已允許':permission==='denied'?'已拒絕':'尚未允許'}</div><p>iPhone／iPad：Safari 分享 → 加入主畫面 → 從主畫面開啟 FH，再點擊啟用推播（iOS / iPadOS 16.4 以上）。</p><div className="actions"><button disabled={busy||!cap||!vapid} onClick={enable}>啟用／重新登記此裝置</button><button className="secondary" disabled={busy||!devices.length||!vapid} onClick={()=>action(async()=>{await rpc(db,'fh_push_test');setMsg('測試通知已排入發送；請查看手機通知，並等待約數秒。')})}>發送測試通知</button></div><h3>已登記裝置（{devices.length}/5）</h3>{devices.map((d,i)=><div className="fh-push-device" key={d.id}><div><b>{d.id===local?'此裝置':'裝置 '+(i+1)}</b><small>上次登記：{noticeTime(d.updated_at)}</small></div><button className="secondary" disabled={busy} onClick={()=>remove(d.id)}>移除</button></div>)}{!devices.length&&<p>尚無登記裝置。</p>}{msg&&<p role="status">{msg}</p>}{err&&<p role="alert" className="error">{err}</p>}</section>
}
export function PushAdmin({db}){
 const [data,setData]=useState(null),[err,setErr]=useState(''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 const refresh=useCallback(async()=>{try{setData(await rpc(db,'fh_push_admin'));setErr('')}catch(e){setErr(e.message)}},[db]);
 useEffect(()=>{refresh()},[refresh]);
 async function save(){setBusy(true);setErr('');setMsg('');try{await rpc(db,'fh_push_admin_save',{p_enabled:data.enabled,p_precall:data.precall,p_kinds:data.kinds});await refresh();setMsg('設定已儲存')}catch(e){setErr(e.message)}finally{setBusy(false)}}
 return <section className="panel fh-push-panel"><h2>通知與推播設定</h2><p>手機推播僅發送給已主動登記的玩家。停用推播不影響站內叫號。</p>{data&&<><label className="fh-push-check"><input type="checkbox" checked={data.enabled} onChange={e=>setData({...data,enabled:e.target.checked})}/>啟用手機 Web Push</label><label className="fh-push-check"><input type="checkbox" checked={data.precall} onChange={e=>setData({...data,precall:e.target.checked})}/>發出下一場準備通知（同場地有已排定對戰時）</label><h3>手機推播類型</h3><div className="fh-push-types">{Object.entries(PUSH_KINDS).map(([k,v])=><label key={k} className="fh-push-check"><input type="checkbox" checked={data.kinds.includes(k)} onChange={e=>setData({...data,kinds:e.target.checked?[...data.kinds,k]:data.kinds.filter(x=>x!==k)})}/>{v}</label>)}</div><div className="actions"><button disabled={busy} onClick={save}>儲存設定</button><button className="secondary" onClick={refresh}>重新整理</button></div><h3>過去 24 小時發送狀態</h3><div className="fh-push-types">{[['devices','已登記裝置',data.devices],...Object.entries({queued:'待送',sending:'發送中',sent:'已送達推播服務',partial:'部分成功',failed:'失敗',skipped:'略過'}).map(([k,v])=>[k,v,data.recent?.[k]||0])].map(([k,v,n])=><div className="fh-push-stat" key={k}><small>{v}</small><b>{n}</b></div>)}</div><p>已送達推播服務不等於玩家已收到或已閱讀。若長時間停留待送／發送中，請檢查 Vercel 與 Supabase Webhook 設定。</p></>}{!data&&!err&&<p>正在讀取設定…</p>}{err&&<p role="alert" className="error">{err}</p>}{msg&&<p role="status">{msg}</p>}</section>
}
export function CallAckDesk({db,event,calls}){
 const [rows,setRows]=useState([]),[err,setErr]=useState(''),loopRef=useRef(null);
 useEffect(()=>{let alive=true;const abort=new AbortController();setRows([]);setErr('');
  const loop=startRefreshLoop(async()=>{try{const r=await readRpc(db,'fh_call_ack_status',{p_event:event.id},abort.signal);if(r.error)throw r.error;if(alive){setRows(r.data||[]);setErr('')}return true}catch(e){if(alive)setErr(e.message);return false}},{interval:12000});loopRef.current=loop;return()=>{alive=false;abort.abort();loop.stop()}
 },[db,event.id]);
 const ids=(calls||[]).filter(c=>c.event_id===event.id).map(c=>c.call_id).join(',');
 useEffect(()=>{loopRef.current?.request()},[ids]);
 return <section className="fh-call-ack"><div className="section-title"><h3>叫號收到確認</h3><button className="secondary" onClick={()=>loopRef.current?.request()}>重新整理</button></div>{err?<p role="alert">{err}</p>:rows.length?<div className="fh-push-types">{rows.filter(r=>!ids||ids.includes(r.call_id)).map(r=><div key={r.call_id+r.player_id} className="fh-push-stat"><small>{r.station} 號台</small><b>{r.name}</b><span className={r.acknowledged_at?'fh-ack-yes':'fh-ack-no'}>{r.acknowledged_at?'✓ 已收到':'尚未確認'}</span></div>)}</div>:<p>目前沒有有效叫號。</p>}<small>「已收到」不等同現場報到；裁判仍需確認選手到場。</small></section>
}
