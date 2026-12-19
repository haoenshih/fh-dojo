'use client';
import {useState,useEffect} from 'react';
import {readRpc,errorMessage} from '../lib/workspace-load.mjs';
import {finishBreakdown} from '../lib/referee-console.mjs';
export default function FinishStats({db,target}){
 const [open,O]=useState(false),[state,S]=useState({data:null,error:'',busy:false}),[seq,Q]=useState(0);
 useEffect(()=>{if(!open||!db||!target)return;const c=new AbortController();S({data:null,error:'',busy:true});readRpc(db,'fh_player_finish_stats',{p_player:target},c.signal).then(r=>{if(!c.signal.aborted)S({data:r.data,error:r.error?errorMessage(r.error):'',busy:false})}).catch(e=>{if(!c.signal.aborted)S({data:null,error:errorMessage(e),busy:false})});return()=>c.abort()},[open,db,target,seq]);
 const stats=finishBreakdown(state.data);
 return <section className="panel fh-finish-profile"><div className="section-title"><h3>戰鬥陀螺 · 競技得分分析</h3><button className="secondary" onClick={()=>O(v=>!v)}>{open?'收合':'查看分析'}</button></div>{open&&<>{state.busy?<p>讀取中…</p>:state.error?<div role="alert" className="error">{state.error}<button className="secondary" onClick={()=>Q(v=>v+1)}>重試</button></div>:stats.total?<><p>{stats.total} 次已辨識 FINISH · {state.data.matches} 場正式個人賽</p>{stats.items.map(x=><div key={x.id} className={'fh-finish-bar '+x.id}><div><b>{x.label}</b><span>{x.count} 次 · {x.share}%</span></div><div className="fh-finish-track"><i style={{width:x.share+'%'}}/></div></div>)}</>:<p>尚無具完整 FINISH 記錄的正式個人完賽。</p>}<small>僅統計新版已確認的正式個人積分賽；手動更正或舊版未分類資料不臆測。</small></>}</section>
}
