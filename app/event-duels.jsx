'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {createLoadCoordinator,readRpc,startRefreshLoop} from '../lib/workspace-load.mjs';
export const supportsOfficialDuel=e=>e?.sport==='PLAKORO寶可骰'&&e.participant_mode==='individual'&&e.score_rule==='bo1'&&e.target_score===1;
function usePolling(db,name,args,enabled,interval=5000,identity=''){
 const key=JSON.stringify(args),scope=name+':'+identity+':'+key,ref=useRef(null);if(!ref.current)ref.current=createLoadCoordinator();
 const [snapshot,S]=useState({scope:null,data:null,error:'',loading:true});
 const load=useCallback(()=>{if(!db||!enabled)return Promise.resolve();return ref.current.run(scope,async({signal,isCurrent})=>{try{const r=await readRpc(db,name,JSON.parse(key),signal);if(r.error)throw r.error;if(isCurrent())S({scope,data:r.data,error:'',loading:false})}catch(e){if(isCurrent())S(prev=>({scope,data:prev.scope===scope?prev.data:null,error:e.message||String(e),loading:false}));return false}})},[db,name,key,scope,enabled]);
 useEffect(()=>{if(!enabled)return;const loop=startRefreshLoop(load,{interval});return()=>{loop.stop();ref.current.cancel()}},[load,enabled,interval]);
 return {...(snapshot.scope===scope?snapshot:{data:null,error:'',loading:true}),load};
}
const retryable=r=>r&&(r.status==='closed'||r.expired||(r.phase==='draw'&&!r.paused));
function stateText(r){return !r?'尚未建立':r.match_status==='done'?'正式賽果已確認':r.paused?'裁判暫停':r.expired?'房間逾期':r.status==='closed'?'已關閉':r.phase==='draw'?'平局，待重賽':r.phase==='finished'?'完賽，待裁判確認':r.status==='started'?'實體對戰中':r.status==='ready'?'等待實體猜拳':'備戰中'}
export function OfficialBatch({db,event,refresh}){
 const [ban,B]=useState(false),[busy,Q]=useState(false),[msg,M]=useState(''),[err,E]=useState('');
 async function launch(){if(busy)return;Q(true);M('');E('');try{const r=await db.rpc('fh_event_duel_open_stations',{p_event:event.id,p_ban:ban});if(r.error)throw r.error;M(r.data?'已開放 '+r.data+' 個場地房間。':'目前沒有新的可開放場次。');await refresh?.()}catch(e){E(e.message||String(e))}finally{Q(false)}}
 return <div className="fh-official-match"><strong>開放各場地首場實體決鬥</strong><div className="actions"><label className="field"><span>新房間模式</span><select value={ban?'ban':'normal'} onChange={e=>B(e.target.value==='ban')}><option value="normal">一般賽</option><option value="ban">BAN 選賽</option></select></label><button disabled={busy} onClick={launch}>一鍵開放待賽房間</button></div><p>只開放每個場地的第一個待賽場次，已建立房間不重複處理。選手本人可從玩家首頁進入。</p>{msg&&<p role="status">{msg}</p>}{err&&<p className="error">{err}</p>}</div>
}
export function OfficialMatch({db,event,match,refresh}){
 const {data:r,error,loading,load}=usePolling(db,'fh_event_duel_status',{p_match:match.id},true);
 const [ban,B]=useState(false),[busy,Q]=useState(false),[err,E]=useState('');
 async function act(name,args){if(busy)return;Q(true);E('');try{const res=await db.rpc(name,args);if(res.error)throw res.error;await load();await refresh?.()}catch(e){E(e.message||String(e))}finally{Q(false)}}
 const canLaunch=!r||retryable(r),canConfirm=r?.phase==='finished'&&!r.paused&&r.match_status==='pending';
 return <div className="fh-official-match">
 <div className="fh-official-state"><strong>實體決鬥</strong><span>{loading?'讀取中…':stateText(r)}</span></div>
 {(error||err)&&<p className="error" role="alert">{err||error}</p>}
 {!loading&&!error&&canLaunch&&<><label className="field"><span>決鬥模式</span><select value={ban?'ban':'normal'} onChange={e=>B(e.target.value==='ban')}><option value="normal">一般賽</option><option value="ban">BAN 選賽</option></select></label><button disabled={busy} onClick={()=>{if(!r||confirm('確認保留原紀錄並建立重賽房間？'))act('fh_event_duel_launch',{p_match:match.id,p_ban:ban})}}>{r?'建立重賽房間':'開放本場決鬥'}</button></>}
 {r&&!canLaunch&&<p>兩位選手可從玩家首頁或決鬥頁面直接進入本場。{r.ban?'BAN 選賽':'一般賽'}</p>}
 {canConfirm&&<><p>決鬥結果：{r.winner===match.a?'選手 A 獲勝（1 : 0）':'選手 B 獲勝（0 : 1）'}</p><button disabled={busy} onClick={()=>{if(confirm('確認正式賽果？確認後本房間不可撤銷，避免已晉級賽程錯亂。'))act('fh_event_duel_confirm',{p_match:match.id,p_revision:r.revision})}}>確認賽果並同步賽程</button></>}
 {r?.paused&&<p>請在裁判決鬥工作台完成查核，再恢復或確認。</p>}
 <button className="secondary" disabled={busy} onClick={load}>重新整理</button>
 </div>
}
export function OfficialAssignments({db,user,onOpen}){
 const {data,error,loading,load}=usePolling(db,'fh_my_event_duels',{},!!user?.id,5000,user?.id);
 if(!user||!db)return null;
 if(!loading&&!error&&!data?.length)return null;
 return <section className="panel fh-official-assignments"><div className="section-title"><h2>我的正式賽程</h2><button className="secondary" onClick={load}>重新整理</button></div>{loading&&<p>正在讀取本人的場次…</p>}{error&&<p className="error">讀取正式賽程失敗：{error}</p>}
 {(data||[]).map(r=><article key={r.room_id} className="fh-official-card"><div><small>{r.event_name} · 第 {r.round} 輪</small><h3>VS {r.opponent}</h3><p>{r.station} 號場地 · {r.ban_enabled?'BAN 選':'一般賽'} · {stateText(r)}</p></div>{onOpen?<button disabled={retryable(r)} onClick={()=>onOpen(r.room_id)}>進入對戰</button>:retryable(r)?<span>等待裁判安排</span>:<a className="fh-official-launch" href={'/player?view=duel&official='+encodeURIComponent(r.room_id)}>進入對戰</a>}</article>)}
 </section>
}
