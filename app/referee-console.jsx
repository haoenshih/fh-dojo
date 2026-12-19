'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {readRpc,startRefreshLoop,errorMessage} from '../lib/workspace-load.mjs';
import {scoreLimit,ruleLabel} from '../lib/competition.mjs';
import {INCIDENT_CATEGORIES,validScore,matchResultValid,heatResultValid,draftConflict,rowId,isHeld,FINISH_TYPES,usesFinishScoring,arenaStation,pointAtTarget,arenaCanUndo,arenaPointLabel} from '../lib/referee-console.mjs';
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
  const channel=db.channel('fh-referee-'+eventId+'-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'*',schema:'public',table:'matches',filter:'event_id=eq.'+eventId},()=>loop.request()).on('postgres_changes',{event:'*',schema:'public',table:'heats',filter:'event_id=eq.'+eventId},()=>loop.request()).on('postgres_changes',{event:'UPDATE',schema:'public',table:'events',filter:'id=eq.'+eventId},()=>loop.request()).on('postgres_changes',{event:'*',schema:'public',table:'fh_station_calls',filter:'event_id=eq.'+eventId},()=>loop.request()).subscribe(s=>{if(live)RT(s==='SUBSCRIBED'?'即時連線':s==='CHANNEL_ERROR'||s==='TIMED_OUT'||s==='CLOSED'?'輪詢備援':'連線中')});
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

// Standalone single-station console. Score taps use server revision checks, not a local score guess.
export function ArenaScore({row,event,names,disabled,held,point,apply,logs,special,renderSpecial,propose}){
 const blade=usesFinishScoring(event),reached=pointAtTarget(event,row),blocked=disabled||held||!row.b,final=matchResultValid(event,row.score_a,row.score_b);
 const change=(kind,side=null)=>point(row,kind,side);
 return <div className="fh-arena-score">
  <div className="fh-arena-sides">{names.map((n,i)=>{
   const side=i?'b':'a',v=i?row.score_b:row.score_a;
   return <article key={side} className={'fh-arena-side side-'+side}>
    <h2 title={n}>{n}</h2><output aria-label={n+' 比分'} aria-live="polite" className={'fh-arena-number '+(reached&&Number(v)>=Number(event.target_score)?'reached':'')}>{v}</output>
    {!special&&<div className={'fh-arena-points '+(blade?'blade':'')}>
      {blade?FINISH_TYPES.map(f=><button key={f.id} type="button" disabled={blocked||reached||Number(v)+f.points>scoreLimit(event)} onClick={()=>change(f.id,side)} aria-label={n+' '+f.label+' 加'+f.points}><b>+{f.points}</b><small>{f.label.replace(' FINISH','')}</small></button>):<button type="button" className="fh-arena-add" disabled={blocked||reached||Number(v)>=scoreLimit(event)} onClick={()=>change('plus',side)}>+1</button>}
      <button type="button" className="fh-arena-minus" disabled={blocked||Number(v)<=0} onClick={()=>change('minus',side)} aria-label={n+' 扣1分'}>−1</button>
      {blade&&<button type="button" className="fh-arena-manual" disabled={blocked||reached} onClick={()=>change('plus',side)}>手動 +1</button>}
    </div>}
   </article>
  })}<span className="fh-arena-vs" aria-hidden="true">VS</span></div>
  {special?<div className="fh-arena-special">{blocked?<p>等待同步或解除暫停，才可處理原賽果流程。</p>:renderSpecial?.(row)}</div>:<div className="fh-arena-bottom">
   <button className="secondary" disabled={blocked||!arenaCanUndo(row,logs)} onClick={()=>change('undo')}>↶ 撤銷</button>
   <button className="secondary" disabled={blocked||(!row.score_a&&!row.score_b)} onClick={()=>{if(confirm('確認將本場比分歸零？既有記分紀錄保留供查核。'))change('reset')}}>重設比分</button>
   <button className="fh-arena-final" disabled={blocked||!final} onClick={()=>{if(confirm('確認賽果 '+names[0]+' '+row.score_a+'：'+row.score_b+' '+names[1]+'？'))(event.score_confirmation?propose(row):apply('match',row,row.referee_revision,'final',{a:row.score_a,b:row.score_b}))}}>{event.score_confirmation?'送出雙方確認':'確認賽果'}</button>
  </div>}
  {held?<p className="fh-arena-hint error">場次異常暫停中，請管理員處理。</p>:special?<p className="fh-arena-hint">本場採原正式決鬥／賽果確認流程。</p>:reached&&final?<p role="status" className="fh-arena-hint reached">已達勝分，請核對後確認賽果。</p>:null}
 </div>
}
function Assignments({data,event,manage,disabled,submit}){
 const assigned=data?.assignments||[],candidates=data?.candidates||[];
 return <section className="fh-arena-settings"><h3>裁判場地分配</h3><p>{assigned.length?'普通裁判僅能操作所分配的場地。':'尚未分配：本館授權裁判可操作所有場地。'} 管理員保留處理權限。</p>
 {Array.from({length:event.stations||1},(_,i)=>{const n=i+1,a=assigned.find(x=>Number(x.station)===n);return <label key={n} className="fh-arena-assignment"><b>{n} 號台</b>{manage?<select aria-label={n+' 號台裁判'} value={a?.referee_id||''} disabled={disabled} onChange={e=>{const v=e.target.value;if(confirm(v?'確認指派此裁判？':'確認取消場地分配？'))submit('fh_referee_assign',{p_event:event.id,p_station:n,p_referee:v||null,p_expected:a?.referee_id||null})}}><option value="">未分配</option>{a&&!candidates.some(c=>c.id===a.referee_id)&&<option value={a.referee_id}>{a.name}（權限已移除）</option>}{candidates.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>:<span>{a?.name||'未分配'}</span>}</label>})}
 {manage&&<label className="fh-arena-toggle"><input type="checkbox" checked={!!data?.auto_call} disabled={disabled} onChange={e=>{const enabled=e.target.checked;if(!enabled||confirm('啟用後，確認賽果時會通知同場地下一組選手。確定？'))submit('fh_referee_auto_call',{p_event:event.id,p_enabled:enabled})}}/>完賽後自動叫號下一場</label>}
 {!manage&&<p>自動叫號：{data?.auto_call?'已啟用':'未啟用'}</p>}
 <small>若沒有已排定的下一場，等待賽務管理員安排；不自行產生新輪次。</small></section>
}
function EventFinishStats({db,event,name}){
 const [result,S]=useState({data:null,error:'',busy:true});const [seq,Q]=useState(0);
 useEffect(()=>{const ctrl=new AbortController();S({data:null,error:'',busy:true});readRpc(db,'fh_referee_finish_stats',{p_event:event.id},ctrl.signal).then(r=>{if(!ctrl.signal.aborted)S({data:r.data,error:r.error?errorMessage(r.error):'',busy:false})}).catch(e=>{if(!ctrl.signal.aborted)S({data:null,error:errorMessage(e),busy:false})});return()=>ctrl.abort()},[db,event.id,seq]);
 return <section className="fh-arena-settings"><div className="section-title"><h3>競技得分分析</h3><button className="secondary" onClick={()=>Q(v=>v+1)}>重新讀取</button></div><small>僅統計已確認且記分紀錄完整的戰鬥陀螺 FINISH；人工未分類分數與歷史資料不推算。</small>{result.busy?<p>讀取中…</p>:result.error?<p className="error">{result.error}</p>:!result.data?.length?<p>尚無可分析的完賽紀錄。</p>:<div className="fh-finish-table"><table><thead><tr><th>選手／隊伍</th>{FINISH_TYPES.map(f=><th key={f.id}>{f.label.split(' ')[0]}</th>)}<th>合計</th></tr></thead><tbody>{result.data.map(r=><tr key={r.player_id}><td>{name(r.player_id)}</td>{FINISH_TYPES.map(f=><td key={f.id}>{r[f.id]}</td>)}<td>{r.total}</td></tr>)}</tbody></table></div>}</section>
}
export function RefereeArena({db,event,station,setStation,name,manage,refresh,renderSpecial,controls,calls=[],extras,returnHref='/dojo',projectionHref}){
 const snapshot=useRefereeSnapshot(db,event?.id),[busy,B]=useState(false),[error,E]=useState(''),[message,M]=useState(''),[menu,setMenu]=useState(false),[view,setView]=useState('controls'),lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const d=snapshot.data,allowed=d?.allowed_stations||[],all=[...(d?.matches||[]).map(x=>({...x,kind:'match'})),...(d?.heats||[]).map(x=>({...x,kind:'heat'}))],chosen=arenaStation(allowed,station,all);
 const row=d?.status==='running'?all.find(r=>r.status==='pending'&&Number(r.station)===chosen):null,incidents=d?.incidents||[],open=incidents.filter(i=>!i.closed_at),held=row?isHeld(open,row.id):false,incident=row&&open.find(i=>rowId(i)===row.id),logs=d?.point_logs||[];
 const special=!!(row&&(d?.review_pending||[]).includes(row.id))||(event?.sport==='PLAKORO寶可骰'&&event.participant_mode==='individual'&&event.score_rule==='bo1'&&event.target_score===1);
 const disabled=busy||!snapshot.fresh;
 const call=row&&calls.find(c=>Number(c.station)===chosen&&[c.match_id,c.heat_id].includes(row.id));
 useEffect(()=>{if(chosen!=null&&String(chosen)!==String(station))setStation(String(chosen))},[chosen,station,setStation]);
 async function submit(n,p){
  if(lock.current||!snapshot.fresh)return false;lock.current=true;B(true);E('');M('');
  try{await rq(db,n,p);if(alive.current)M('已同步');return true}catch(e){if(alive.current)E(errorMessage(e)+'；請重新核對比分。');return false}
  finally{await snapshot.load();if(alive.current){lock.current=false;B(false);refresh?.()}}
 }
 const apply=(kind,r,revision,action,payload)=>submit('fh_referee_apply',{p_kind:kind,p_row:r.id,p_revision:revision,p_action:action,p_payload:payload,p_request:crypto.randomUUID()});
 const point=(r,kind,side)=>submit('fh_referee_point',{p_match:r.id,p_revision:r.referee_revision,p_kind:kind,p_side:side,p_request:crypto.randomUUID()});
 const callAction=action=>row&&submit('fh_station_action',{p_event:event.id,p_station:chosen,p_row:row.id,p_action:action});
 const show=v=>{setView(v);setMenu(true)};
 const [lastRow,setLastRow]=useState(null),prior=useRef(null);
 useEffect(()=>{const was=prior.current;if(was?.id&&was.id!==row?.id&&all.some(r=>r.id===was.id&&r.status==='done'))setLastRow(was);prior.current=row?{id:row.id,station:chosen}:null},[row?.id,chosen,d]);
 const recent=all.filter(r=>r.status==='done'&&Number(r.station)===chosen).sort((a,b)=>b.round-a.round||b.position-a.position);
 const latest=recent.find(r=>r.id===lastRow?.id);
 return <main className="fh-arena-root">
  <header className="fh-arena-top"><div className="fh-arena-brand"><b>FH</b><strong>裁判台</strong></div><div className="fh-arena-context"><strong>{row?'第 '+row.round+' 輪 · 第 '+row.position+' 場':event?'等待場次':'選擇賽事'}</strong><small>{event?.name||'選擇工作道館'}</small></div><div className="fh-arena-top-actions"><button type="button" className="secondary fh-arena-menu" aria-label="裁判台選單" aria-expanded={menu} onClick={()=>{setView('controls');setMenu(v=>!v)}}>☰</button><a className="fh-arena-back" href={returnHref}>返回</a></div></header>
  <div className="fh-arena-meta"><div className="fh-arena-station">{chosen!=null&&<select aria-label="場地" disabled={busy} value={chosen} onChange={e=>{setLastRow(null);setStation(e.target.value)}}>{allowed.map(n=><option key={n} value={n}>{n} 號台</option>)}</select>}<b>{event?ruleLabel(event):''}</b></div><div className="fh-arena-sync" role="status"><span className={snapshot.fresh?'fh-online':'fh-offline'}>{busy?'● 同步中…':snapshot.fresh?'● 已同步':!snapshot.online?'● 離線':'● 等待同步'}</span>{d?.auto_call&&<small>自動叫號</small>}{message&&!busy&&<small>{message}</small>}</div></div>
  {(snapshot.error||error)&&<div className="error" role="alert">{error||snapshot.error}<button className="secondary" onClick={snapshot.load}>重試</button></div>}
  {event&&latest&&row&&Number(latest.station)===chosen&&<div className="fh-arena-next" role="status">上一場已結算 · 已載入本場{call?.state==='called'?' · 下一組已叫號':''}</div>}
  {!event?<div className="fh-arena-empty"><h2>沒有進行中的賽事</h2>{controls}<a href={returnHref}>返回道館工作台</a></div>:!d?<div className="fh-arena-empty">正在讀取裁判台…<button className="secondary" onClick={snapshot.load}>重新讀取</button>{controls}</div>:!allowed.length?<div className="fh-arena-empty"><h2>尚未分配場地</h2><p>請本館管理員為你指定場地，或選擇其他賽事。</p><button onClick={()=>show('controls')}>賽事選單</button></div>:row?<section className="fh-arena-main" key={row.id}>
   <div className="fh-arena-callbar"><span>{call?.state==='playing'?'比賽進行中':call?.state==='called'?'已叫號':'待叫號'}</span>{call?.state!=='playing'&&<button className="secondary" type="button" disabled={disabled||held} onClick={()=>callAction(call?.state==='called'?'playing':'call')}>{call?.state==='called'?'開始對戰':'叫號'}</button>}<button className="secondary" disabled={disabled} onClick={()=>show('actions')}>場次操作</button></div>
   {row.kind==='match'?<ArenaScore row={row} event={event} names={[name(row.a),name(row.b)]} disabled={disabled} held={held} point={point} apply={apply} logs={logs} special={special} renderSpecial={renderSpecial} propose={r=>submit('fh_referee_propose_current',{p_match:r.id,p_revision:r.referee_revision})}/>:<div className="fh-arena-heat"><HeatScore row={row} entries={(d.heat_entries||[]).filter(x=>x.heat_id===row.id)} name={name} disabled={disabled} held={held} apply={apply}/></div>}
  </section>:<div className="fh-arena-empty"><h2>{d.status==='finished'?'賽事已結束':'目前無待賽場次'}</h2><p>{d.status==='finished'?'可從選單查看完賽紀錄與競技得分。':'等待賽務管理員安排下一輪。新的場次排定後會自動載入。'}</p>{recent[0]?.kind==='match'&&<p>最近完成：{name(recent[0].a)} {recent[0].score_a} : {recent[0].score_b} {name(recent[0].b)}</p>}<button className="secondary" onClick={snapshot.load}>重新同步</button></div>}
  {menu&&<div className="fh-arena-overlay"><section className="fh-arena-drawer" role="dialog" aria-modal="true" aria-label="裁判台選單"><header><h2>裁判台選單</h2><button className="secondary" onClick={()=>setMenu(false)}>關閉</button></header><nav>{[['controls','賽事／設定'],['actions','場次操作'],['history','判決紀錄'],['stats','競技得分']].map(([k,n])=><button key={k} className={view===k?'':'secondary'} onClick={()=>setView(k)}>{n}</button>)}</nav>
  {view==='controls'?<><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>{controls}</fieldset>{event&&d&&<Assignments data={d} event={event} manage={manage} disabled={disabled||d.status!=='running'} submit={submit}/>}<div className="actions"><button className="secondary" onClick={snapshot.load} disabled={!event}>重新同步</button><button className="secondary" onClick={async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{E('此裝置不支援網頁全螢幕')}}}>全螢幕</button>{projectionHref&&chosen!=null&&<a className="screen-launch" href={projectionHref(chosen)} target="_blank" rel="noopener noreferrer">開啟場地投影 ↗</a>}<a className="screen-launch" href={returnHref}>道館工作台</a></div>{event&&extras}</>:view==='actions'?row?<div className="fh-arena-settings"><h3>{rowTitle(row)} · 第 {row.position} 場</h3><div className="actions"><button className="secondary" disabled={disabled||held} onClick={()=>callAction('call')}>重新叫號</button><button className="secondary" disabled={disabled||!call} onClick={()=>{if(confirm('取消本場叫號？'))callAction('reset')}}>取消叫號</button></div>{row.kind==='match'&&row.b&&<Forfeit row={row} name={name} disabled={disabled||held} apply={apply}/>} {row.kind==='match'&&row.b&&!special&&!event.score_confirmation&&<details><summary>手動輸入比分（更正）</summary><p>直接改分不會推算 FINISH，可能使本場不列入分類統計。</p><MatchScore row={row} event={event} names={[name(row.a),name(row.b)]} disabled={disabled} held={held} apply={apply}/></details>}<ReportForm kind={row.kind} row={row} disabled={disabled} incident={incident} submit={submit}/></div>:<p>目前無場次。</p>:view==='history'?<><div className="fh-arena-settings"><h3>本場逐分紀錄（最近 24 筆）</h3>{!row||!logs.some(l=>l.match_id===row.id)?<p>本場尚無逐分紀錄。</p>:logs.filter(l=>l.match_id===row.id).map(l=><div key={l.request_id} className="fh-quick-meta"><span>{l.side?name(l.side==='a'?row.a:row.b)+' · ':''}{arenaPointLabel(l.kind)}</span><b>{l.before_a}:{l.before_b} → {l.after_a}:{l.after_b}</b></div>)}</div>{recent[0]?.kind==='match'&&<details className="fh-arena-settings"><summary>上一場逐分紀錄（最近 24 筆）</summary>{logs.filter(l=>l.match_id===recent[0].id).length?logs.filter(l=>l.match_id===recent[0].id).map(l=><div key={l.request_id} className="fh-quick-meta"><span>{l.side?name(l.side==='a'?recent[0].a:recent[0].b)+' · ':''}{arenaPointLabel(l.kind)}</span><b>{l.before_a}:{l.before_b} → {l.after_a}:{l.after_b}</b></div>):<p>未使用新版逐分記錄。</p>}</details>}<div className="fh-arena-settings"><h3>異常紀錄</h3>{!incidents.length&&<p>尚無異常。</p>}{incidents.map(i=><article key={i.id} className="fh-incident"><b>{INCIDENT_CATEGORIES[i.category]} · {i.closed_at?'已結案':'待處理'}</b><p>{i.reason}</p><small>{i.opened_name} · {ts(i.opened_at)}</small>{i.closed_at?<p>{i.resolution}</p>:manage&&<button disabled={disabled} onClick={()=>{const why=prompt('請輸入處理結果');if(why?.trim()&&confirm('確認結案？'))submit('fh_referee_resolve',{p_id:i.id,p_resolution:why.trim()})}}>處理並結案</button>}</article>)}</div><div className="fh-arena-settings"><h3>最近完賽</h3>{recent.map(r=><div className="fh-quick-meta" key={r.id}><span>{r.kind==='match'?name(r.a)+' VS '+name(r.b):rowTitle(r)}</span><b>{r.kind==='match'?r.score_a+' : '+r.score_b:'已完成'}</b></div>)}</div><a href="/dojo?view=scoreReview">完整賽果審查</a></>:event?<EventFinishStats key={event.id} db={db} event={event} name={name}/>:<p>先選擇賽事。</p>}
  </section></div>}
 </main>
}
