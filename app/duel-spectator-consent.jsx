'use client';
import {useEffect,useRef,useState} from 'react';
import {spectatorHref} from '../lib/duel-spectator.mjs';
export default function SpectatorConsent({db,room,side,fresh}){
 const [state,setState]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[origin,setOrigin]=useState('');
 const seq=useRef(0),working=useRef(false);
 useEffect(()=>{setOrigin(window.location.origin);let stopped=false,running=false;
 async function load(){if(stopped||running||working.current)return;running=true;const n=++seq.current;try{const r=await db.rpc('duel_spectator_status',{p_room:room.id});if(r.error)throw r.error;if(!stopped&&n===seq.current){setState(r.data);setError('')}}catch(e){if(!stopped&&n===seq.current){setState(null);setError(e.message||'讀取失敗')}}finally{running=false}}
 load();const t=setInterval(load,3000);return()=>{stopped=true;seq.current++;clearInterval(t)}},[db,room.id]);
 const own=state?.['consent_'+side],other=state?.['consent_'+(side==='a'?'b':'a')],href=state?.token?spectatorHref(state.token):'',link=href&&origin?origin+href:'';
 async function change(allow){if(working.current)return;working.current=true;setBusy(true);setMessage('');const n=++seq.current;try{const r=await db.rpc('duel_spectator_consent',{p_room:room.id,p_allow:allow});if(r.error)throw r.error;if(n===seq.current){setState(r.data);setError('')}}catch(e){if(n===seq.current)setError(e.message||'設定失敗')}finally{working.current=false;setBusy(false)}}
 return <section className="panel spectator-consent"><h3>觀戰與大螢幕投影</h3><p>雙方同意後，持有連結的人即可免登入觀看暱稱、角色、血量、回合及已使用招式。未公開房間代碼、未使用技能及裁判理由。任何一方可隨時撤銷，舊連結立即失效。</p>
 {error&&<p className="error" role="alert">{error}（請確認 V2.15 SQL 已執行）</p>}
 <div className="actions"><span className={'pill '+(own?'open':'')}>我方：{state?(own?'同意':'未同意'):'讀取中'}</span><span className={'pill '+(other?'open':'')}>對方：{state?(other?'同意':'未同意'):'讀取中'}</span><button className={own?'secondary':''} disabled={!state||busy||(!own&&!fresh)} onClick={()=>{if(own||confirm('同意讓持有連結的觀眾觀看本場決鬥？'))change(!own)}}>{own?'撤銷觀戰權限':'同意開放觀戰'}</button></div>
 {link&&<><label className="field"><span>觀戰專用連結（不是加入房間連結）</span><input value={link} readOnly onFocus={e=>e.target.select()}/></label><div className="actions"><a className="screen-action-link" href={href} target="_blank" rel="noreferrer">開啟投影畫面 ↗</a><button className="secondary" onClick={async()=>{try{await navigator.clipboard.writeText(link);setMessage('已複製觀戰連結')}catch{setMessage('請手動複製上方連結')}}}>複製觀戰連結</button></div></>}{message&&<p role="status">{message}</p>}</section>
}
