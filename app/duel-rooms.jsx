'use client';
import {useEffect,useState,useCallback,useRef,useMemo} from 'react';
import {normalizeCode,validCode,inviteHref,qrMatrix,roomPhase,roomSide,ROOM_LABELS} from '../lib/duel-rooms.mjs';
import {activeNameCount,roomLineupIssues} from '../lib/duel-ban.mjs';
import {BanStage,BanSummary,RoomDraft} from './duel-ban.jsx';
import {BUCKET} from '../lib/duel-catalog.mjs';
import {OfficialAssignments} from './event-duels.jsx';
import {PublicPlayerTitle} from './profile-glory.jsx';
import BattlePanel from './duel-battle.jsx';
import {ReviewConsent} from './duel-review.jsx';
import SpectatorConsent from './duel-spectator-consent.jsx';
function resultLabel(x){return x?({win:"勝利",loss:"敗北",draw:"平局"}[x.result]+" · "+(x.rated?(x.delta>0?"+":"")+x.delta+" RP":"不計分")+" · "):""}
function QR({url}){
 const result=useMemo(()=>{try{return qrMatrix(url)}catch{return null}},[url]);
 if(!result)return <p>無法產生 QR Code，請使用房間代碼或邀請連結。</p>;
 const size=result.length+8;let path='';result.forEach((row,y)=>row.forEach((v,x)=>{if(v)path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z'}));
 return <svg className="duel-room-qr" viewBox={'0 0 '+size+' '+size} role="img" aria-label="掃描加入決鬥房間" shapeRendering="crispEdges"><rect width={size} height={size} fill="white"/><path d={path} fill="black"/></svg>
}
async function allRows(make){let result=[];for(let i=0;i<50000;i+=500){const {data,error}=await make().range(i,i+499);if(error)throw error;result.push(...data);if(data.length<500)return result}throw Error('資料量超過本版讀取上限')}
function Preview({db,roster,own}){
 if(!roster)return <div className="empty">尚未公開編隊</div>;
 return <div className="room-roster">{roster.roster.map((c,i)=>{
 const img=c.image_path&&db.storage.from(BUCKET).getPublicUrl(c.image_path).data.publicUrl;
 return <article className={'room-char '+(roster.starter===i?'initial':'')} key={i}><div className="room-char-art">{img?<img src={img} alt={c.name}/>:<span>FH</span>}</div><div><strong>{c.name}</strong><small>{roster.starter===i?'初始上場':'備戰'} · HP {c.max_hp}</small>{own&&<details><summary>四項招式</summary><ul>{c.skills.map(s=><li key={s.id}>{s.name} · {s.damage}</li>)}</ul></details>}</div></article>})}</div>
}
export default function DuelRooms({db,user,login,inviteCode='',clearInvite=()=>{}}){
 const [code,setCode]=useState(inviteCode),[roomId,setRoomId]=useState(''),[room,setRoom]=useState(null),[rooms,setRooms]=useState([]),[lineups,setLineups]=useState([]),[catalog,setCatalog]=useState([]),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[syncError,setSyncError]=useState(''),[message,setMessage]=useState(''),[lastSync,setLastSync]=useState(0),[clock,setClock]=useState(Date.now()),[origin,setOrigin]=useState('');
 const [banMode,setBanMode]=useState(true),[results,setResults]=useState([]);
 const officialOpened=useRef(false),inFlight=useRef(false),seq=useRef(0),mySeq=useRef(0),roomRef=useRef('');
 useEffect(()=>{setOrigin(window.location.origin);const t=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(t)},[]);
 useEffect(()=>{if(inviteCode)setCode(inviteCode)},[inviteCode]);
 const loadLists=useCallback(async()=>{if(!db||!user?.id)return;const n=++mySeq.current;setLoading(true);try{
 const [roomResult,config,chars]=await Promise.all([db.from('duel_rooms').select('*').order('updated_at',{ascending:false}).limit(100),allRows(()=>db.from('duel_lineups').select('*').eq('player_id',user.id).order('updated_at',{ascending:false}).order('id')),allRows(()=>db.from('duel_characters').select('*').eq('status','active').order('code'))]);if(roomResult.error)throw roomResult.error;
 const results=await db.rpc("fh_duel_room_results");if(n===mySeq.current){setResults(results.data||[]);setRooms(roomResult.data||[]);setLineups(config);setCatalog(chars)}
 }catch(e){if(n===mySeq.current)setError('讀取房間或編隊失敗：'+(e.message||e)+'。確認 V2.8 SQL 已執行。')}finally{if(n===mySeq.current)setLoading(false)}},[db,user?.id]);
 useEffect(()=>{loadLists();return()=>{mySeq.current++}},[loadLists]);
 const refresh=useCallback(async(id)=>{if(!id||!db)return;const n=++seq.current;try{const {data,error}=await db.rpc('duel_room_state',{p_room:id});if(error)throw error;if(n===seq.current&&roomRef.current===id){setRoom(data);setLastSync(Date.now());setSyncError('')}}catch(e){if(n===seq.current&&roomRef.current===id)setSyncError('同步失敗：'+(e.message||e))}},[db]);
 useEffect(()=>{if(!roomId||!db)return;refresh(roomId);const timer=setInterval(()=>refresh(roomId),3500);const ch=db.channel('fh-duel-room-'+roomId).on('postgres_changes',{event:'UPDATE',schema:'public',table:'duel_rooms',filter:'id=eq.'+roomId},()=>refresh(roomId)).subscribe();return()=>{clearInterval(timer);db.removeChannel(ch);seq.current++}},[db,roomId,refresh]);
 function open(id){seq.current++;roomRef.current=id;setRoom(null);setRoomId(id);setSelected('');setLastSync(0);setSyncError('');setMessage('')}
 useEffect(()=>{if(!user?.id||officialOpened.current)return;officialOpened.current=true;const u=new URL(window.location.href),id=u.searchParams.get('official');if(id&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)){open(id);u.searchParams.delete('official');window.history.replaceState(window.history.state,'',u)}},[user?.id]);
 function leaveView(){seq.current++;roomRef.current='';setRoom(null);setRoomId('');setLastSync(0);setSyncError('');setMessage('');loadLists()}
 async function action(fn){if(inFlight.current||!db||!user)return;inFlight.current=true;setBusy(true);setError('');setMessage('');try{await fn()}catch(e){setError(e.message||String(e))}finally{inFlight.current=false;setBusy(false)}}
 async function rpc(name,args){const {data,error}=await db.rpc(name,args);if(error)throw error;return data}
 const phase=roomPhase(room,clock),side=roomSide(room,user?.id),ownReady=!!room?.['ready_'+side],opponent=side==='a'?room?.player_b:room?.player_a;
 const own=room?.rosters?.find(r=>r.player_id===user?.id),other=room?.rosters?.find(r=>r.player_id===opponent);
 const currentLineup=lineups.find(l=>l.id===selected),issues=currentLineup?roomLineupIssues(room,currentLineup,catalog):['請選擇編隊'];
 const fresh=!!lastSync&&!syncError&&clock-lastSync<15000,link=origin&&room?.code?inviteHref(origin,room.code):'';
 if(!db)return <div className="notice">尚未連線 Supabase，決鬥房間需要正式資料庫。</div>;
 if(!user)return <div className="panel"><h2>決鬥房間</h2>{inviteCode&&<p>受邀房間：{inviteCode}</p>}<p>請使用自己的 Google 帳號登入，兩位玩家須使用不同帳號。</p><button onClick={login}>Google 登入</button></div>;
 function copyLink(){action(async()=>{if(!navigator.clipboard)throw Error('無法使用剪貼簿，請手動複製邀請連結');await navigator.clipboard.writeText(link);setMessage('已複製邀請連結。')})}
 return <div className="duel-room-center">
 <section className="panel duel-banner"><div><h2>實體決鬥房間</h2><p>建立房間、邀請對手，依模式完成 BAN 選及三角色編隊，再實體猜拳先攻。</p></div>{roomId&&<button className="secondary" disabled={busy} onClick={leaveView}>房間列表</button>}</section>
 {error&&<div className="error" role="alert">{error}</div>}{message&&<div className="notice" role="status">{message}</div>}
 {!roomId?<><OfficialAssignments db={db} user={user} onOpen={open}/><div className="panel room-join"><h3>建立或加入房間</h3><div className="ban-mode-picker"><label className="field"><span>新房間模式</span><select value={banMode?'ban':'normal'} onChange={e=>setBanMode(e.target.value==='ban')}><option value="ban">BAN 選決鬥（各禁一個名稱）</option><option value="normal">一般決鬥（不禁用）</option></select></label><button disabled={busy||loading||(banMode&&activeNameCount(catalog)<5)} onClick={()=>action(async()=>{const id=await rpc('duel_create_room_mode',{p_ban_enabled:banMode});open(id);clearInvite();loadLists()})}>＋ 建立新房間</button></div>{banMode&&activeNameCount(catalog)<5&&!loading&&<p className="notice">BAN 選需要至少五個不同名稱的開放角色。目前 {activeNameCount(catalog)} 個。可先新增角色或改選一般決鬥。</p>}<form onSubmit={e=>{e.preventDefault();action(async()=>{if(!validCode(code))throw Error('請輸入 12 碼房間代碼');const id=await rpc('duel_join_room',{p_code:normalizeCode(code)});open(id);clearInvite();loadLists()})}}><label className="field"><span>房間代碼</span><input value={code} maxLength={16} autoCapitalize="characters" aria-label="房間代碼" placeholder="ABCDEF123456" onChange={e=>setCode(e.target.value)}/></label><button disabled={busy||!validCode(code)} type="submit">加入房間</button></form>{inviteCode&&<button className="secondary" onClick={()=>{setCode('');clearInvite()}}>清除邀請</button>}</div><div className="section-title"><h3>我的最近房間</h3><button className="secondary" disabled={loading||busy} onClick={loadLists}>重新整理</button></div>{!rooms.length&&!loading&&<div className="empty">尚未建立或加入決鬥房間。</div>}<div className="room-history">{rooms.map(r=><article className="panel" key={r.id}><div><strong>{r.code}</strong><p>{resultLabel(results.find(x=>x.room_id===r.id))}{ROOM_LABELS[roomPhase(r,clock)]} · {r.ban_enabled?'BAN 選':'一般'} · {r.player_a===user.id?'房主':'受邀玩家'}</p></div><button disabled={busy} className="secondary" onClick={()=>open(r.id)}>開啟</button></article>)}</div></>:<>{syncError&&<div className="error" role="alert">{syncError} <button className="secondary" onClick={()=>refresh(roomId)}>重試</button></div>}
 {!room?<div className="empty">讀取房間狀態中…</div>:<><div className="room-top panel"><div><span className="eyebrow">房間代碼</span><h2>{room.code}</h2><p>{ROOM_LABELS[phase]} · {room.ban_enabled?'BAN 選決鬥':'一般決鬥'}</p></div><span className={'pill '+(fresh?'open':'')}>{fresh?'即時同步中':'資料可能過期'}</span></div>
 {phase==='waiting'&&<div className="panel room-invite"><div>{link&&<QR url={link}/>}</div><div><h3>請對手掃描 QR Code</h3><p>用手機相機掃描，或在 FH 網站輸入房間代碼。對手需要自己的 Google 帳號。</p><label className="field"><span>邀請連結</span><input readOnly value={link} onFocus={e=>e.target.select()}/></label><button className="secondary" disabled={!link||busy} onClick={copyLink}>複製邀請連結</button><p>有效期限：{new Date(room.expires_at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}</p>{origin.includes('localhost')&&<p className="notice">localhost 連結只在本機有效，雙手機測試請使用正式 Vercel 網址。</p>}</div></div>}
 {phase==='ban'&&<BanStage key={room.id} db={db} room={room} side={side} catalog={catalog} disabled={busy||!fresh} loading={loading} onReload={loadLists} onBan={c=>action(async()=>{await rpc('duel_submit_ban',{p_room:roomId,p_character:c.id,p_revision:c.revision});await refresh(roomId)})}/>}
 <BanSummary room={room}/>
 {!room.battle&&<div className={"room-players "+(phase==="ready"?"fh-vs-ready":"")}>{['a','b'].map(s=><div key={s} className={'panel room-player '+(s===side?'own':'')}><h3>{room['name_'+s]||'等待玩家加入'} {s===side?'（我方）':''} <PublicPlayerTitle db={db} id={room['player_'+s]}/></h3><span className={'pill '+(room['ready_'+s]?'open':'')}>{room['ready_'+s]?'已鎖定編隊':room['player_'+s]?'尚未確認':'等待加入'}</span>{room.status==='started'&&room.first_player===room['player_'+s]&&<span className="pill open">先攻</span>}<Preview db={db} roster={s===side?own:other} own={s===side}/></div>)}</div>}
 {phase==='lineups'&&!ownReady&&<div className="panel"><h3>選擇並鎖定我的編隊</h3><label className="field"><span>已儲存編隊</span><select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">選擇編隊</option>{lineups.map(l=><option key={l.id} value={l.id}>{l.name}{roomLineupIssues(room,l,catalog).length?'（需要修正）':''}</option>)}</select></label>{currentLineup&&issues.length>0&&<p>{issues[0]}</p>}{!lineups.length&&<p>尚未儲存常用編隊，可使用下方即時編隊。</p>}<div className="actions"><button className="secondary" disabled={loading||busy} onClick={loadLists}>重新讀取編隊</button><button disabled={busy||!fresh||loading||!selected||!currentLineup||issues.length>0} onClick={()=>{if(confirm('確認鎖定這組三角色及十二招？鎖定後不可更換，須關閉房間才能重選。'))action(async()=>{await rpc('duel_lock_roster',{p_room:roomId,p_lineup:currentLineup.id,p_revision:currentLineup.revision});await refresh(roomId)})}}>確認並鎖定編隊</button></div></div>}
 {phase==='lineups'&&!ownReady&&<RoomDraft key={room.id} db={db} room={room} catalog={catalog} disabled={busy||!fresh} loading={loading} onReload={loadLists} onLock={d=>action(async()=>{await rpc('duel_lock_draft',{p_room:roomId,p_slots:d.slots,p_starter:d.starter});await refresh(roomId)})}/>}
 {phase==='lineups'&&ownReady&&<div className="notice">你的編隊已鎖定。等待對手確認後，雙方陣容才會公開。</div>}
 {phase==='ready'&&<div className="panel room-first"><h2>請雙方實體猜拳</h2><p>由猜拳勝方點擊「我方先攻」。伺服器只接受第一個有效選擇。</p><button disabled={busy||!fresh} onClick={()=>{if(confirm('已確認你是猜拳勝方？'))action(async()=>{await rpc('duel_claim_first',{p_room:roomId});await refresh(roomId)})}}>我方先攻</button></div>}
 {room.battle&&<BattlePanel db={db} room={room} user={user} fresh={fresh} busy={busy} error={error} syncError={syncError} onExit={leaveView} roomTools={<>
 {room.battle&&room.status==='started'&&<SpectatorConsent key={room.id} db={db} room={room} side={side} fresh={fresh}/>}
 {room.battle&&<ReviewConsent db={db} room={room} user={user} fresh={fresh} busy={busy} onConsent={(store,op)=>action(async()=>{await rpc('duel_review_consent',{p_room:roomId,p_store:store,p_action:op});await refresh(roomId)})}/>}
 {phase!=='closed'&&phase!=='finished'&&phase!=='draw'&&<button disabled={busy||!fresh||room.battle?.referee_paused} onClick={()=>{if(confirm('關閉本房間？未完成對戰不判定勝負。'))action(async()=>{await rpc('duel_close_room',{p_room:roomId});await refresh(roomId);await loadLists()})}}>關閉房間</button>}</>} onAction={args=>action(async()=>{try{await rpc('duel_battle_effect_act',args)}finally{await refresh(roomId)}})}/>}
 {phase==='started'&&!room.battle&&<div className="notice">戰鬥尚未初始化，請重新確認 V2.9 資料庫升級成功。</div>}
 {phase==='expired'&&<div className="notice">未開賽房間已逾期，請建立新房間。</div>}{phase==='closed'&&<div className="notice">房間已關閉，未完成的對戰不判定勝負。</div>}
 {!room.battle&&phase!=='closed'&&phase!=='finished'&&phase!=='draw'&&<button className="secondary" disabled={busy||!fresh||room.battle?.referee_paused} onClick={()=>{if(confirm('關閉本房間？進行中的對戰將中止，沒有勝負。需另建房間才能重新對戰。'))action(async()=>{await rpc('duel_close_room',{p_room:roomId});await refresh(roomId);await loadLists()})}}>關閉房間</button>}
 {lastSync>0&&<p className="muted">最後同步：{new Date(lastSync).toLocaleTimeString('zh-TW')} · 自動輪詢備援</p>}</>}</>}
 </div>
}
