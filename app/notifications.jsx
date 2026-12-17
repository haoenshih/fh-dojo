'use client';
import {useState,useEffect,useCallback,useRef} from 'react';
import {createLoadCoordinator,readRpc,startRefreshLoop} from '../lib/workspace-load.mjs';
import {PAGE_SIZE,SCOPE_LABELS,noticeLabel,noticeTime,badgeCount,noticeEventHref} from '../lib/notifications.mjs';
import './notifications.css';
const blank={unread:0,rows:[],total:0};
export function useInbox(db,userId,active){
 const [snapshot,setSnapshot]=useState({}),[offset,setOffset]=useState(0),[unread,setUnread]=useState(false),[busy,setBusy]=useState(false);
 const ref=useRef(null);if(!ref.current)ref.current=createLoadCoordinator();
 const scope=[userId,active,offset,unread].join(':');
 const refresh=useCallback(()=>{
  if(!db||!userId)return Promise.resolve();
  return ref.current.run(scope,async({signal,isCurrent})=>{
   try{const {data,error}=await readRpc(db,'fh_inbox',{p_offset:active?offset:0,p_unread:active&&unread,p_limit:active?PAGE_SIZE:1},signal);
    if(isCurrent())setSnapshot({userId,data:data||blank,error:error?.message||''});return !error;
   }catch(e){if(isCurrent())setSnapshot({userId,data:blank,error:e.message});return false}
  });
 },[db,userId,active,offset,unread,scope]);
 useEffect(()=>{setOffset(0);setUnread(false)},[userId]);
 useEffect(()=>{
  if(!db||!userId)return;
  const loop=startRefreshLoop(refresh,{interval:60000});
  const channel=db.channel('fh-inbox-'+userId+'-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'*',schema:'public',table:'fh_notifications',filter:'player_id=eq.'+userId},()=>loop.request()).subscribe();
  return()=>{loop.stop();ref.current.cancel();db.removeChannel(channel)};
 },[db,userId,refresh]);
 useEffect(()=>{
  if(!db||!userId)return;
  let cancelled=false;const controller=new AbortController();const sync=async()=>{if(cancelled)return false;let ok=false;try{const r=await readRpc(db,'fh_sync_my_notices',{},controller.signal);ok=!r.error}catch{}if(!cancelled)await refresh();return ok};
  if(!active){if(typeof document==='undefined'||!document.hidden)sync();return()=>{cancelled=true;controller.abort()}}
  const loop=startRefreshLoop(sync,{interval:60000});return()=>{cancelled=true;loop.stop();controller.abort()};
 },[db,userId,active,refresh]);
 const mark=async(n=null)=>{
  if(!db||!userId||busy)return;setBusy(true);
  try{const {error}=await db.rpc('fh_notice_read',{p_source:n?.source||null,p_id:n?.id||null,p_all:!n});if(error)throw error;await refresh()}
  catch(e){setSnapshot(s=>({...s,userId,error:e.message}))}finally{setBusy(false)}
 };
 const data=snapshot.userId===userId?snapshot.data||blank:blank;
 return {...data,error:snapshot.userId===userId?snapshot.error:'',loading:snapshot.userId!==userId,busy,offset,unreadOnly:unread,filter:v=>{setOffset(0);setUnread(v)},page:setOffset,refresh,mark};
}
export function InboxButton({inbox,open}){return <button className="secondary fh-inbox-button" onClick={open} aria-label={'通知中心，未讀 '+inbox.unread+' 則'}>通知 {inbox.unread>0&&<b>{badgeCount(inbox.unread)}</b>}</button>}
export function NoticeRows({rows,onRead,busy=false,links=true}){return <div className="fh-notice-rows">{rows.map(n=><article key={n.source+':'+n.id} className={'fh-notice-row '+(!n.read_at?'unread':'')} data-kind={n.kind}><div className="fh-notice-top"><span className="fh-notice-tag">{noticeLabel(n)}</span><time>{noticeTime(n.created_at)}</time>{!n.read_at&&<span className="fh-notice-dot" aria-label="未讀"/>}</div><h3>{n.title}</h3><p>{n.body}</p><div className="actions">{n.event_id&&links&&<a className="secondary button" href={noticeEventHref(n.event_id)}>查看賽事 →</a>}{!n.read_at&&onRead&&<button className="secondary" disabled={busy} onClick={()=>onRead(n)}>標為已讀</button>}</div></article>)}</div>}
function Pager({offset,total,page,busy}){return <div className="fh-notice-pager"><button className="secondary" disabled={busy||!offset} onClick={()=>page(Math.max(0,offset-PAGE_SIZE))}>上一頁</button><span>{total?Math.floor(offset/PAGE_SIZE)+1:0} / {Math.ceil(total/PAGE_SIZE)}</span><button className="secondary" disabled={busy||offset+PAGE_SIZE>=total} onClick={()=>page(offset+PAGE_SIZE)}>下一頁</button></div>}
export function Inbox({db,user,login,inbox:i}){
 if(!db||!user)return <section className="panel"><h2>通知中心</h2><p>登入後即可接收你的賽事通知及公告。</p><button onClick={login}>Google 登入</button></section>;
 return <section className="panel fh-notices"><div className="fh-notice-head"><div><h2>通知中心</h2><p>報名、叫號、賽果及榮耀消息集中在這裡。</p></div><strong>{i.unread} 則未讀</strong></div><div className="actions"><button className={!i.unreadOnly?'active':'secondary'} onClick={()=>i.filter(false)}>全部</button><button className={i.unreadOnly?'active':'secondary'} onClick={()=>i.filter(true)}>未讀</button><button className="secondary" onClick={i.refresh}>重新整理</button><button className="secondary" disabled={!i.unread||i.busy} onClick={()=>i.mark()}>全部標為已讀</button></div>{i.error&&<p role="alert">{i.error}</p>}{i.loading?<p>讀取通知中…</p>:i.rows.length?<NoticeRows rows={i.rows} onRead={i.mark} busy={i.busy}/>:<div className="empty">目前沒有{i.unreadOnly?'未讀':''}通知。</div>}<Pager offset={i.offset} total={i.total} page={i.page} busy={i.busy}/></section>
}
export function AnnouncementAdmin({db,owner=false,store,stores=[],events=[]}){
 const available=owner?stores.filter(s=>s.active!==false):store?[store]:[];
 const [scope,setScope]=useState(owner?'all':'dojo'),[sid,setSid]=useState(store?.id||''),[eid,setEid]=useState(''),[title,setTitle]=useState(''),[body,setBody]=useState(''),[offset,setOffset]=useState(0),[list,setList]=useState({rows:[],total:0}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const targetStore=available.find(s=>s.id===sid)||available[0];const candidates=events.filter(e=>e.store_id===targetStore?.id);const event=candidates.find(e=>e.id===eid);
 const refresh=useCallback(async()=>{if(!db)return;const r=await db.rpc('fh_announcement_list',{p_store:owner?null:store?.id,p_offset:offset});if(r.error)setError(r.error.message);else setList(r.data)},[db,owner,store?.id,offset]);
 useEffect(()=>{refresh()},[refresh]);
 const run=async(fn,success)=>{setBusy(true);setError('');setMessage('');try{const r=await fn();if(r.error)throw r.error;setMessage(success);await refresh();return true}catch(e){setError(e.message);return false}finally{setBusy(false)}};
 const publish=async(e)=>{e.preventDefault();if(!confirm('確定發布給 '+SCOPE_LABELS[scope]+'？'))return;if(await run(()=>db.rpc('fh_announcement_publish',{p_scope:scope,p_store:scope==='all'?null:targetStore?.id,p_event:scope==='event'?event?.id:null,p_title:title,p_body:body}),'公告已發布')){setTitle('');setBody('');setOffset(0)}};
 return <section className="panel fh-notices"><div className="fh-notice-head"><div><h2>{owner?'平台公告':'道館公告與提醒'}</h2><p>發布給指定對象；公告撤回後不再顯示給玩家。</p></div></div><form className="fh-notice-form" onSubmit={publish}><label>發布對象<select value={scope} onChange={e=>setScope(e.target.value)}>{Object.entries(SCOPE_LABELS).filter(([k])=>owner||k!=='all').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>{scope!=='all'&&<label>道館<select value={targetStore?.id||''} onChange={e=>{setSid(e.target.value);setEid('')}}>{available.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}{scope==='event'&&<label>賽事<select required value={event?.id||''} onChange={e=>setEid(e.target.value)}><option value="">選擇賽事</option>{candidates.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}<label>標題<input required maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label><label>公告內容<textarea required rows={4} maxLength={2000} value={body} onChange={e=>setBody(e.target.value)}/></label><div className="actions"><button disabled={busy||!db||(scope!=='all'&&!targetStore)||(scope==='event'&&!event)}>發布公告</button>{scope==='event'&&event?.status==='open'&&<button type="button" className="secondary" disabled={busy} onClick={()=>confirm('發送開賽提醒給已報名玩家？每人每場僅一次。')&&run(()=>db.rpc('fh_event_reminder',{p_event:event.id}),'已發送開賽提醒')}>發送開賽提醒</button>}</div></form>{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}<h2>公告歷史</h2><button className="secondary" onClick={refresh}>重新整理</button>{list.rows.map(a=><article key={a.id} className="fh-notice-row"><div className="fh-notice-top"><span className="fh-notice-tag">{SCOPE_LABELS[a.scope]} {a.store_name||''} {a.event_name||''}</span><time>{noticeTime(a.created_at)}</time></div><h3>{a.title}</h3><p>{a.body}</p>{a.withdrawn_at?<span>已撤回 · {noticeTime(a.withdrawn_at)}</span>:<button className="secondary" disabled={busy} onClick={()=>confirm('撤回此公告？')&&run(()=>db.rpc('fh_announcement_withdraw',{p_id:a.id}),'公告已撤回')}>撤回公告</button>}</article>)}{!list.rows.length&&<p>尚無公告。</p>}<Pager offset={offset} total={list.total} page={setOffset} busy={busy}/></section>
}
