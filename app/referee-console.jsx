'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {readRpc,startRefreshLoop,errorMessage} from '../lib/workspace-load.mjs';
import {scoreLimit} from '../lib/competition.mjs';
import {INCIDENT_CATEGORIES,validScore,matchResultValid,heatResultValid,draftConflict,rowId,isHeld} from '../lib/referee-console.mjs';
const ts=v=>v?new Date(v).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false}):'—';
const rowTitle=r=>'第 '+r.round+' 輪 · '+r.station+' 號台';
const rq=(db,n,p)=>readRpc(db,n,p).then(r=>{if(r.error)throw r.error;return r.data});
function useRefereeSnapshot(db,eventId){
 const [state,S]=useState({event:null,data:null,error:'',at:0}),[online,O]=useState(true),[rt,RT]=useState('連線中'),[clock,C]=useState(0);
 const loadRef=useRef(null),runningRef=useRef(null);
 const load=useCallback(()=>loadRef.current?.()||Promise.resolve(false),[]);
 useEffect(()=>{const check=()=>O(navigator.onLine!==false);check();window.addEventListener('online',check);window.addEventListener('offline',check);const t=setInterval(()=>C(Date.now()),1000);C(Date.now());return()=>{clearInterval(t);window.removeEventListener('online',check);window.removeEventListener('offline',check)}},[]);
 useEffect(()=>{if(!db||!eventId)return;let live=true;let active=null;const ctrl=new AbortController();S({event:eventId,data:null,error:'',at:0});RT('連線中');
  const fetchNow=()=>{if(active)return active;active=(async()=>{try{const r=await readRpc(db,'fh_referee_snapshot',{p_event:eventId},ctrl.signal);if(r.error)throw r.error;if(!r.data||!Array.isArray(r.data.matches))throw Error('裁判資料格式錯誤');if(live)S({event:eventId,data:r.data,error:'',at:Date.now()});return true}catch(e){if(live)S(old=>({...old,event:eventId,error:errorMessage(e)}));return false}finally{active=null}})();return active};
  loadRef.current=async()=>{if(active)await active;return live?fetchNow():false};const loop=startRefreshLoop(fetchNow,{interval:7000,maxDelay:60000,debounce:350});runningRef.current=loop;
  const channel=db.channel('fh-referee-'+eventId+'-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'*',schema:'public',table:'matches',filter:'event_id=eq.'+eventId},()=>loop.request()).on('postgres_changes',{event:'*',schema:'public',table:'heats',filter:'event_id=eq.'+eventId},()=>loop.request()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'events',filter:'id=eq.'+eventId},()=>loop.request()).subscribe(s=>{if(live)RT(s==='SUBSCRIBED'?'即時連線':s==='CHANNEL_ERROR'||s==='TIMED_OUT'||s==='CLOSED'?'輪詢備援':'連線中')});
  return()=>{live=false;ctrl.abort();loop.stop();db.removeChannel(channel);loadRef.current=null;runningRef.current=null};
 },[db,eventId]);
 const data=state.event===eventId?state.data:null,error=state.event===eventId?state.error:'',at=state.event===eventId?state.at:0,fresh=!!data&&online&&!error&&Math.max(clock,Date.now())-at<23000;
 return {data,error,at,online,rt,fresh,load};
}
function ReportForm({kind,row,disabled,incident,submit}){
 const [kindValue,K]=useState('score'),[reason,R]=useState(''),[show,S]=useState(false);
 if(incident)return <p className="fh-incident-marker">{incident.held?'⚠ 異常暫停中':'⚠ 待處理異常'} · {INCIDENT_CATEGORIES[incident.category]}</p>;
 return <div className="fh-report"><button type="button" className="secondary fh-compact" onClick={()=>S(v=>!v)}>{show?'收合':'回報異常'}</button>{show&&<div className="fh-report-fields"><label>類別<select value={kindValue} onChange={e=>K(e.target.value)}>{Object.entries(INCIDENT_CATEGORIES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>原因<textarea maxLength={500} rows={2} value={reason} onChange={e=>R(e.target.value)} placeholder="記錄實際情形，不填私人聯絡資訊"/></label><button disabled={disabled||!reason.trim()} onClick={async()=>{if(!confirm(row.status==='done'?'已結算賽果只建立異常紀錄，不會變更積分。確定？':'確認送出異常？一般待賽場次將暫停計分。'))return;if(await submit('fh_referee_report',{p_kind:kind,p_row:row.id,p_category:kindValue,p_reason:reason.trim()})){R('');S(false)}}}>送出異常</button></div>}</div>
}
function MatchScore({row,event,names,disabled,held,apply}){
 const base=()=>({revision:row.referee_revision,values:[String(row.score_a),String(row.score_b)],dirty:false});
 const [draft,D]=useState(base);
 const conflict=draftConflict(draft,row),values=draft.dirty?draft.values:[String(row.score_a),String(row.score_b)],limit=scoreLimit(event);
 const update=(i,v)=>D(old=>({revision:old.dirty?old.revision:row.referee_revision,values:values.map((x,j)=>i===j?v:x),dirty:true}));
 const change=(i,delta)=>update(i,String(Math.max(0,Math.min(limit,(Number(values[i])||0)+delta))));
 const valid=values.every(v=>validScore(v,limit)),final=valid&&matchResultValid(event,...values),blocked=disabled||held||conflict;
 async function send(action){if(action==='final'&&!confirm('確定結算 '+names[0]+' '+values[0]+'：'+values[1]+' '+names[1]+'？'))return;
  if(await apply('match',row,draft.dirty?draft.revision:row.referee_revision,action,{a:Number(values[0]),b:Number(values[1])}))D(base());
 }
 return <><div className="fh-quick-meta"><span>伺服器比分 {row.score_a}：{row.score_b}</span><span>V{row.referee_revision} {draft.dirty?'· 未送出':''}</span></div><div className="fh-quick-versus">{names.map((name,i)=><div className={'fh-quick-side side-'+i} key={i}><strong>{name}</strong><input type="number" inputMode="numeric" min={0} max={limit} value={values[i]} aria-label={name+' 比分'} disabled={blocked} onChange={e=>update(i,e.target.value)}/><div className="fh-point-buttons">{[-1,1,...(event.score_rule==='points'?[2,3]:[])].map(n=><button type="button" key={n} className={n<0?'secondary':''} disabled={blocked} onClick={()=>change(i,n)}>{n>0?'+':''}{n}</button>)}</div></div>)}</div>
 {conflict&&<p className="error">另一台裝置已更新比分；本機草稿未送出。請先採用最新比分。</p>}
 <div className="fh-quick-actions"><button type="button" className="secondary" disabled={disabled||!draft.dirty} onClick={()=>D(base())}>採用最新比分</button><button type="button" className="secondary" disabled={blocked||!valid||!draft.dirty} onClick={()=>send('live')}>更新現場比分</button><button type="button" disabled={blocked||!final} onClick={()=>send('final')}>確認賽果</button></div>
 {!final&&valid&&<small>尚未符合此賽制的勝分規則，不能結算。</small>}
 </>;
}
function HeatScore({row,entries,name,disabled,held,apply}){
 const initial=()=>({revision:row.referee_revision,values:Object.fromEntries(entries.map(x=>[x.player_id,x.score==null?'':String(x.score)])),dirty:false});
 const [draft,D]=useState(initial);
 const values=draft.dirty?draft.values:initial().values,conflict=draftConflict(draft,row),blocked=disabled||held||conflict;
 const results=entries.map(x=>({player_id:x.player_id,score:values[x.player_id]??''})),valid=results.length>0&&results.every(x=>validScore(x.score)),final=valid&&heatResultValid(results);
 async function send(action){if(action==='final'&&!confirm('確認本組所有成績及晉級名單？'))return;if(await apply('heat',row,draft.dirty?draft.revision:row.referee_revision,action,results.map(x=>({...x,score:Number(x.score)}))))D(initial())}
 return <><div className="fh-quick-meta"><span>前 {row.advance_count} 名晉級</span><span>V{row.referee_revision} {draft.dirty?'· 未送出':''}</span></div>{entries.map(x=><label className="fh-quick-heat" key={x.player_id}><span>{name(x.player_id)}<small>已同步：{x.score??'—'}</small></span><input aria-label={name(x.player_id)+' 成績'} type="number" inputMode="numeric" min={0} max={1000000000} value={values[x.player_id]??''} disabled={blocked} onChange={e=>D({revision:draft.dirty?draft.revision:row.referee_revision,values:{...values,[x.player_id]:e.target.value},dirty:true})}/></label>)}
 {conflict&&<p className="error">其他裁判更新了成績，請先採用最新比分。</p>}{valid&&!final&&<p className="notice">同分須依原賽規加賽或裁定，不能直接結算。</p>}
 <div className="fh-quick-actions"><button className="secondary" disabled={disabled||!draft.dirty} onClick={()=>D(initial())}>採用最新比分</button><button className="secondary" disabled={blocked||!valid||!draft.dirty} onClick={()=>send('live')}>即時更新</button><button disabled={blocked||!final} onClick={()=>send('final')}>確認本組結果</button></div></>;
}
function Forfeit({row,name,disabled,apply}){
 const [open,O]=useState(false),[player,P]=useState(''),[reason,R]=useState('');
 return <div className="fh-report"><button className="secondary fh-compact" disabled={disabled} onClick={()=>O(v=>!v)}>{open?'取消棄權':'棄權處理'}</button>{open&&<div className="fh-report-fields"><select aria-label="棄權選手" value={player} onChange={e=>P(e.target.value)}><option value="">選擇棄權選手</option><option value={row.a}>{name(row.a)}</option><option value={row.b}>{name(row.b)}</option></select><textarea placeholder="棄權原因" maxLength={500} value={reason} onChange={e=>R(e.target.value)}/><button disabled={disabled||!player||!reason.trim()} onClick={async()=>{if(confirm('確定以棄權結算？')&&await apply('match',row,row.referee_revision,'forfeit',{player,reason:reason.trim()}))O(false)}}>確認棄權</button></div>}</div>
}
export default function RefereeConsole({db,event,station='all',name,manage=false,refresh,renderSpecial,inspection=false}){
 const snapshot=useRefereeSnapshot(db,event?.id),[mode,M]=useState(inspection?'incidents':'score'),[busy,B]=useState(false),[error,E]=useState(''),[msg,S]=useState(''),lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const d=snapshot.data,incidents=d?.incidents||[],open=incidents.filter(x=>!x.closed_at),allRows=[...(d?.matches||[]).map(x=>({...x,kind:'match'})),...(d?.heats||[]).map(x=>({...x,kind:'heat'}))],visible=allRows.filter(r=>(station==='all'||String(station)===String(r.station))&&(mode==='history'?r.status==='done':r.status==='pending'));
 const disabled=busy||!snapshot.fresh;
 async function submit(n,p){
  if(lock.current||!snapshot.fresh)return false;lock.current=true;B(true);E('');S('');
  try{await rq(db,n,p);if(alive.current)S('操作已由資料庫確認');return true}catch(e){if(alive.current)E(errorMessage(e)+'；請核對最新狀態，不會自動重送。');return false}
  finally{await snapshot.load();if(alive.current){lock.current=false;B(false);refresh?.()}}
 }
 const apply=(kind,row,revision,action,payload)=>submit('fh_referee_apply',{p_kind:kind,p_row:row.id,p_revision:revision,p_action:action,p_payload:payload,p_request:crypto.randomUUID()});
 const special=event.score_confirmation||(event.sport==='PLAKORO寶可骰'&&event.participant_mode==='individual'&&event.score_rule==='bo1'&&event.target_score===1);
 const titleFor=i=>{const r=allRows.find(x=>x.id===rowId(i));return r?rowTitle(r)+(r.kind==='match'?' · '+name(r.a)+' VS '+name(r.b):' · 多人組'):'場次 '+String(rowId(i)).slice(0,8)};
 return <section className="fh-ref-console"><div className="fh-quick-status"><div><strong className={snapshot.fresh?'fh-online':'fh-offline'}>{snapshot.fresh?'● 已同步':snapshot.online?'● 尚未同步／資料過期':'● 離線，禁止提交'}</strong><small>{snapshot.rt} · {ts(snapshot.at)}</small></div><button className="secondary" onClick={snapshot.load}>重新同步</button></div>
 {snapshot.error&&<p className="error" role="alert">{snapshot.error}</p>}{error&&<p className="error" role="alert">{error}</p>}{msg&&<p role="status" className="notice">{msg}</p>}
 <nav className="actions">{(inspection?[['incidents','異常紀錄'],['history','最近賽果']]:[['score','場地快速計分'],['incidents','異常待處理 '+open.length],['history','最近賽果']]).map(([k,n])=><button className={mode===k?'':'secondary'} key={k} onClick={()=>M(k)}>{n}</button>)}</nav>
 {mode==='score'&&open.length>0&&<p className="notice">{open.length} 筆異常尚未結案；暫停場次無法提交比分。</p>}
 {mode==='incidents'?<><p>一般待賽場次回報後暫停計分；正式寶可骰請從決鬥裁判暫停。已結算賽果只留紀錄，須走原審查流程。</p>{!incidents.length&&<p>{d?'尚無異常紀錄。':'讀取中…'}</p>}{incidents.map(i=><article className={'fh-incident '+(!i.closed_at?'open':'')} key={i.id}><header><strong>{INCIDENT_CATEGORIES[i.category]}</strong><b>{i.closed_at?'已結案':i.held?'暫停計分':'待處理'}</b></header><p>{titleFor(i)}</p><p>{i.reason}</p><small>{i.opened_name||'裁判'} · {ts(i.opened_at)}</small>{i.closed_at?<p>結案：{i.resolution} · {i.closed_name||'管理員'} · {ts(i.closed_at)}</p>:manage?<button disabled={disabled} onClick={()=>{const why=prompt('請輸入處理結果（不修改已結算比分）');if(why?.trim()&&confirm('確認結案？如場次暫停，將允許繼續計分。'))submit('fh_referee_resolve',{p_id:i.id,p_resolution:why.trim()})}}>處理並結案</button>:<small>由本館管理員處理</small>}</article>)}</>:<>
 <div className="fh-quick-grid">{visible.map(r=>{const incident=open.find(i=>rowId(i)===r.id),held=isHeld(open,r.id),entries=(d?.heat_entries||[]).filter(x=>x.heat_id===r.id);return <article className={'fh-quick-card '+(held?'held':'')} key={r.kind+':'+r.id}><header><b>{rowTitle(r)}</b><span>{held?'暫停':r.status==='done'?'已結算':'待計分'}</span></header>{r.status==='done'?r.kind==='match'?<div className="fh-quick-history"><span>{name(r.a)}</span><b>{r.score_a} : {r.score_b}</b><span>{name(r.b)}</span>{r.forfeit_by&&<small>{name(r.forfeit_by)} 棄權</small>}</div>:entries.map(x=><div className="fh-quick-meta" key={x.player_id}><span>{name(x.player_id)} · #{x.place}</span><b>{x.score}</b></div>):r.kind==='heat'?<HeatScore row={r} entries={entries} name={name} disabled={disabled} held={held} apply={apply}/>:special?<div className={held||disabled?'fh-special-locked':''}>{held||disabled?<p>等待同步或解除暫停，才可操作原賽果流程。</p>:renderSpecial?.(r)}</div>:<MatchScore row={r} event={event} names={[name(r.a),name(r.b)]} disabled={disabled} held={held} apply={apply}/>}
 {r.kind==='match'&&r.status==='pending'&&r.b&&<Forfeit row={r} name={name} disabled={disabled||held} apply={apply}/>}
 <ReportForm kind={r.kind} row={r} disabled={disabled} incident={incident} submit={submit}/></article>})}</div>
 {!visible.length&&<p>{!d?'正在讀取裁判場次…':mode==='history'?'尚無近期完賽。':'目前無待計分場次，請等候賽務管理員安排下一輪。'}</p>}
 {mode==='history'&&<details className="fh-quick-audit"><summary>最近 30 筆新控制台操作紀錄（不含舊版操作）</summary>{(d?.actions||[]).map(a=><div className="fh-quick-meta" key={a.request_id}><span>{a.actor_name||'裁判'} · {a.action==='live'?'即時更新':a.action==='final'?'確認賽果':'棄權'} · V{a.expected} → V{a.revision}</span><small>{ts(a.created_at)}</small></div>)}</details>}</>}
 </section>;
}
