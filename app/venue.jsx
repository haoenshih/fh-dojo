'use client';
import {useEffect,useRef,useState} from 'react';
import {bibLabel,checkinMatrix,normalizeCheckin,validCheckin,stationState,playerQueue,rowPlayers} from '../lib/venue.mjs';
import './venue.css';
export function useVenueCalls(db,eventId,enabled){
 const [s,S]=useState({id:null,rows:[],error:''});
 useEffect(()=>{if(!db||!eventId||!enabled)return;let dead=false,seq=0;
 const load=async()=>{const n=++seq;const {data,error}=await db.from('fh_station_calls').select('*').eq('event_id',eventId);if(!dead&&n===seq)S({id:eventId,rows:data||[],error:error?.message||''})};
 load();const timer=setInterval(load,8000);const channel=db.channel('fh-venue-'+eventId+'-'+Math.random().toString(36).slice(2)).on('postgres_changes',{event:'*',schema:'public',table:'fh_station_calls',filter:'event_id=eq.'+eventId},load).subscribe();return()=>{dead=true;clearInterval(timer);db.removeChannel(channel)};
 },[db,eventId,enabled]);return s.id===eventId?s:{rows:[],error:''};
}
export function QRCheckinDesk({db,event,refresh}){
 const [code,C]=useState(''),[busy,B]=useState(false),[message,M]=useState(''),[camera,K]=useState(false);const video=useRef(null);
 useEffect(()=>{if(!camera)return;let stopped=false,stream,frame;async function scan(){
  try{if(!('BarcodeDetector' in window)||!navigator.mediaDevices?.getUserMedia)throw Error('此瀏覽器不支援相機 QR 辨識，請手動輸入或使用外接掃描器。');const detector=new window.BarcodeDetector({formats:['qr_code']});stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(stopped){stream.getTracks().forEach(t=>t.stop());return}video.current.srcObject=stream;await video.current.play();const loop=async()=>{if(stopped)return;try{const codes=await detector.detect(video.current);const found=codes.find(x=>validCheckin(x.rawValue));if(found&&!stopped){C(normalizeCheckin(found.rawValue));K(false);return}}catch{}if(!stopped)frame=setTimeout(loop,250)};loop()}catch(e){if(!stopped){M(e.message);K(false)}}}
 scan();return()=>{stopped=true;clearTimeout(frame);stream?.getTracks().forEach(t=>t.stop())};
 },[camera]);
 async function redeem(e){e.preventDefault();if(busy||!validCheckin(code))return;B(true);M('');try{const {data,error}=await db.rpc('fh_redeem_checkin',{p_event:event.id,p_code:normalizeCheckin(code)});if(error)throw error;M('報到成功：'+bibLabel(data));C('');await refresh()}catch(e){M(e.message)}finally{B(false)}}
 return <section className="venue-panel"><h3>QR 快速報到</h3><p>掃描玩家手機的報到碼，或手動輸入 12 碼。確認後才完成報到。</p><form className="venue-actions" onSubmit={redeem}><input aria-label="玩家報到碼" placeholder="12 碼報到碼" value={code} onChange={e=>C(e.target.value)} autoComplete="off"/><button disabled={busy||!validCheckin(code)}>確認報到</button><button type="button" className="secondary" onClick={()=>K(v=>!v)}>{camera?'關閉相機':'掃描 QR'}</button></form>{camera&&<video className="venue-camera" ref={video} muted playsInline/>}{message&&<p role="status">{message}</p>}</section>
}
function QR({code}){const m=checkinMatrix(code),n=m.length;return <svg viewBox={'0 0 '+(n+8)+' '+(n+8)} width="180" role="img" aria-label="一次性報到 QR Code" shapeRendering="crispEdges"><rect width={n+8} height={n+8} fill="white"/>{m.flatMap((r,y)=>r.map((v,x)=>v?<rect key={x+':'+y} x={x+4} y={y+4} width="1" height="1" fill="#111"/>:null))}</svg>}
export function PlayerVenue({db,event,entry,userId,rows,heatEntries,calls}){
 const [token,T]=useState(null),[busy,B]=useState(false),[err,E]=useState(''),[now,N]=useState(0);
 useEffect(()=>{T(null);E('')},[event.id,entry.player_id,entry.checked_in,userId]);useEffect(()=>{if(!token)return;N(Date.now());const i=setInterval(()=>N(Date.now()),1000);return()=>clearInterval(i)},[token]);
 const queue=playerQueue(event,rows,heatEntries,entry.player_id,calls),expired=token&&now>=Date.parse(token.expires_at);
 async function issue(){B(true);E('');try{const {data,error}=await db.rpc('fh_issue_checkin',{p_event:event.id});if(error)throw error;T(data);N(Date.now())}catch(e){E(e.message)}finally{B(false)}}
 return <section className="venue-panel venue-player"><div className="venue-head"><h3>我的參賽證</h3><strong>{bibLabel(entry.bib_no)}</strong></div><p>{entry.checked_in?'✓ 已報到':'尚未報到'}{entry.player_id!==userId?' · 隊伍由隊長出示報到碼':''}</p>
 {event.status==='open'&&!entry.checked_in&&entry.player_id===userId&&<><button disabled={busy} onClick={issue}>{token?'重新產生報到碼':'出示 QR 報到碼'}</button>{token&&!expired&&<div className="venue-qr"><QR code={token.code}/><strong>{token.code}</strong><span>有效期限剩餘 {Math.max(0,Math.ceil((Date.parse(token.expires_at)-now)/1000))} 秒</span><button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(token.code)}catch{E('請手動複製畫面上的代碼')}}}>複製代碼</button></div>}{expired&&<p>報到碼已過期，請重新產生。</p>}</>}
 {event.status==='running'&&(queue.length?queue.map(q=><article key={q.row.id} className={'venue-ticket '+q.state}><span>{q.label}</span><strong>{q.row.station} 號台</strong><p>第 {q.row.round} 輪 · 第 {q.row.position} 場 · {q.ahead?('前面還有 '+q.ahead+' 場'):'請留意裁判叫號'}</p></article>):<p>目前沒有待賽場次，請留意下一輪安排。</p>)}{err&&<p role="alert">{err}</p>}</section>
}
export function VenueDesk({event,stations,calls,name,entries,heatEntries,rpc,busy}){
 const multi=event.participant_mode==='multi',label=id=>bibLabel(entries.find(e=>e.player_id===id)?.bib_no)+' '+name(id);
 return <section className="venue-panel"><h3>場地叫號管理</h3><div className="venue-grid">{stations.map(st=>{const v=stationState(st,calls);return <article key={st.station} className={'venue-station '+v.state}><div className="venue-head"><strong>{st.station} 號台</strong><span>{v.label}</span></div>{st.current?<><p>{rowPlayers(st.current,multi,heatEntries).map(label).join(' ／ ')}</p><small>{st.next?'下一場：'+rowPlayers(st.next,multi,heatEntries).map(label).join(' ／ '):'無後續場次'}</small><div className="venue-actions">{['call','playing','reset'].map((a,i)=><button key={a} className={a==='call'?'':'secondary'} disabled={busy||(a==='playing'&&v.state!=='called')||(a==='reset'&&!v.call)} onClick={()=>rpc('fh_station_action',{p_event:event.id,p_station:st.station,p_row:st.current.id,p_action:a})}>{[v.call?'重新叫號':'叫號','開始對戰','取消叫號'][i]}</button>)}</div></>:<p>無待賽場次</p>}</article>})}</div></section>
}
export function ForfeitButton({match,name,rpc,busy}){
 const [player,P]=useState(''),[reason,R]=useState('');
 return <details className="venue-forfeit"><summary>缺席／棄權</summary><label>棄權選手<select value={player} onChange={e=>P(e.target.value)}><option value="">請選擇</option>{[match.a,match.b].filter(Boolean).map(id=><option key={id} value={id}>{name(id)}</option>)}</select></label><input aria-label="棄權原因" value={reason} onChange={e=>R(e.target.value)} maxLength={500} placeholder="例：三次叫號未到"/><button className="secondary" disabled={busy||!player||!reason.trim()} onClick={()=>{if(confirm('確認 '+name(player)+' 本場棄權？將判對手勝出，保留實際比分，不可用此按鈕撤回。'))rpc('fh_forfeit_match',{p_match:match.id,p_player:player,p_reason:reason.trim()})}}>確認本場棄權</button></details>
}
export function CallSound({calls,stations}){
 const [on,O]=useState(false),context=useRef(null),seen=useRef(new Set());
 const current=stations.map(s=>stationState(s,calls)).filter(v=>v.state==='called'&&v.call);
 function beep(){const c=context.current;if(!c||c.state!=='running')return;for(let i=0;i<3;i++){const osc=c.createOscillator(),g=c.createGain();osc.type='sine';osc.frequency.value=[660,880,660][i];osc.connect(g);g.connect(c.destination);const t=c.currentTime+i*.19;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.16,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.16);osc.start(t);osc.stop(t+.17)}}
 useEffect(()=>{if(!on)return;for(const v of current){if(!seen.current.has(v.call.call_id)){seen.current.add(v.call.call_id);beep()}}},[on,calls,stations]);
 useEffect(()=>()=>{context.current?.close().catch(()=>{})},[]);
 return <button className="secondary" aria-pressed={on} onClick={async()=>{if(on){O(false);return}try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;context.current??=new Audio();await context.current.resume();seen.current=new Set(current.map(v=>v.call.call_id));O(true);beep()}catch{O(false)}}}>{on?'關閉叫號音效':'啟用叫號音效'}</button>
}
export function BotCheckin({t,name,busy,issue,redeem}){
 const [id,I]=useState(''),[code,C]=useState('');const eligible=t.entries.filter(e=>!e.checked_in);
 return <section className="venue-panel"><h3>BOT QR 報到測試</h3><p>先將一位 BOT 取消報到，再模擬本人出示參賽證與管理員核銷。全程為本機資料。</p><div className="venue-actions"><select aria-label="未報到 BOT" value={id} onChange={e=>I(e.target.value)}><option value="">選擇未報到 BOT</option>{eligible.map(e=><option key={e.player_id} value={e.player_id}>{bibLabel(e.bib_no)} {name(e.player_id)}</option>)}</select><button disabled={busy||!eligible.some(e=>e.player_id===id)} onClick={()=>issue(id)}>模擬出示 QR</button></div>{t.testToken&&<div className="venue-qr"><QR code={t.testToken.code}/><strong>{t.testToken.code}</strong><button className="secondary" onClick={()=>C(t.testToken.code)}>填入報到碼</button></div>}<div className="venue-actions"><input value={code} onChange={e=>C(e.target.value)} placeholder="測試報到碼"/><button disabled={busy||!validCheckin(code)} onClick={()=>{redeem(normalizeCheckin(code));C('')}}>模擬掃碼報到</button></div></section>
}
