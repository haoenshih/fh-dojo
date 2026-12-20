'use client';
import {useState,useEffect} from 'react';
import {POINT_DEFAULTS,winBonus,marginPoints} from '../lib/event-points.mjs';
import {TIERS} from '../lib/duel-ratings.mjs';
import {readRpc,startRefreshLoop} from '../lib/workspace-load.mjs';
export function usePointSettings(db){const [r,R]=useState(null);useEffect(()=>{if(!db)return;let live=true;const c=new AbortController();const loop=startRefreshLoop(async()=>{try{const x=await readRpc(db,'fh_point_settings',{},c.signal);if(x.error)throw x.error;if(live)R(x.data);return true}catch{return false}},{interval:60000});return()=>{live=false;c.abort();loop.stop()}},[db]);return r||POINT_DEFAULTS}
export function pointTier(points,thresholds){return [...TIERS].reverse().find((t,i)=>Number(points)>=Number(thresholds[TIERS.length-1-i]))?.id||'bronze'}
const fields={win_first:'首勝獎分',win_step:'每增加一勝的額外分',margin_first:'勝方分差1分獎分',margin_step:'勝方每多1分追加',loss_step:'敗方每1分分差扣分',duel_win:'決鬥勝利 RP',duel_loss:'決鬥落敗扣 RP',team_win:'戰隊勝方積分',team_loss:'戰隊敗方扣分',team_win_xp:'戰隊勝方 EXP',team_loss_xp:'戰隊敗方 EXP'};
const ranges=['1–8','9–16','17–32','33–64','65–128'];
const group=[['正式賽事（兩項競技共用）',['win_first','win_step','margin_first','margin_step','loss_step']],['決鬥 RP（獨立）',['duel_win','duel_loss']],['戰隊對抗（獨立）',['team_win','team_loss','team_win_xp','team_loss_xp']]];
export default function PointAdmin({db,changeTab}){const [r,R]=useState(null),[versions,V]=useState([]),[busy,B]=useState(false),[msg,M]=useState(''),[err,E]=useState('');
 async function load(){const x=await db.rpc('fh_point_admin');if(x.error)throw x.error;R(x.data.rule);V(x.data.versions||[])}
 useEffect(()=>{if(db)load().catch(e=>E(e.message))},[db]);
 const update=(k,v)=>R(x=>({...x,[k]:v}));
 const array=(k,i,v)=>update(k,r[k].map((x,j)=>i===j?v:x));
 async function save(e){e.preventDefault();if(!confirm('確定儲存？新開始的賽事、決鬥與戰隊對抗採新規則；既有積分不回算，段位門檻即時生效。'))return;B(true);E('');M('');try{const x=await db.rpc('fh_point_save',{p_rule:r,p_expected:versions[0]?.id});if(x.error)throw x.error;await load();M('積分規則已儲存')}catch(e){E(e.message)}finally{B(false)}}
 return <section className="panel"><h2>積分與段位設定</h2><p>正式賽事、決鬥 RP、戰隊、道館與賽季的設定入口。既有積分不回算；段位門檻改動會重新顯示目前段位。</p><div className="actions">{[['seasonAdmin','賽季加扣分'],['competitionAdmin','賽季算法／段位／審查'],['dojoRules','道館積分與養成']].map(([k,label])=><button key={k} className="secondary" onClick={()=>changeTab(k)}>{label}</button>)}</div>{err&&<p className="error">{err}</p>}{msg&&<p className="notice">{msg}</p>}{!r?<button onClick={()=>load().catch(e=>E(e.message))}>重新讀取</button>:<form onSubmit={save}>
 {group.map(([label,keys])=><details key={label} open={keys[0]==='win_first'}><summary>{label}</summary><div className="form-grid">{keys.map(k=><label key={k} className="field">{fields[k]}<input type="number" min="0" max="10000" required value={r[k]} onChange={e=>update(k,Number(e.target.value))}/></label>)}</div>{keys[0]==='win_first'&&<p>試算：3 勝 +{winBonus(3,r)}；勝分差2分 +{marginPoints(true,2,0,r)}；敗分差2分 {marginPoints(false,0,2,r)}</p>}</details>)}
 <details open><summary>正式賽事冠亞季軍獎分</summary><div className="tablewrap"><table><thead><tr><th>參賽人數</th><th>冠軍</th><th>亞軍</th><th>季軍</th></tr></thead><tbody>{ranges.map((label,i)=><tr key={label}><th>{label}</th>{r.podium[i].map((x,j)=><td key={j}><input aria-label={label+' '+['冠軍','亞軍','季軍'][j]} type="number" min="0" max="10000" required style={{width:'100%',minWidth:54}} value={x} onChange={e=>update('podium',r.podium.map((row,k)=>i===k?row.map((v,l)=>l===j?Number(e.target.value):v):row))}/></td>)}</tr>)}</tbody></table></div></details>
 {['tiers','duel_tiers','team_tiers'].map((k,i)=><details key={k}><summary>{['正式賽事','決鬥 RP','戰隊'] [i]}段位門檻</summary><div className="form-grid">{r[k].map((x,j)=><label className="field" key={j}>{(i===2?['青銅','白銀','黃金','白金','鑽石','傳奇','宗師','王者','神話']:TIERS.map(t=>t.label))[j]}<input type="number" min="0" max="99999999" required disabled={j===0} value={x} onChange={e=>array(k,j,Number(e.target.value))}/></label>)}</div></details>)}
 <p>補位機器人、輪空與無效對戰不計分。決鬥 RP 仍以1000起算，同對手每日有效場次上限不變，戰隊同日重複對抗不計分。128人以上名次獎分維持0。</p>
 <div className="actions"><button disabled={busy}>儲存新規則</button><button className="secondary" type="button" disabled={busy} onClick={()=>R(structuredClone(POINT_DEFAULTS))}>恢復預設值（尚未儲存）</button></div></form>}
 <details><summary>設定版本紀錄（最近20筆）</summary>{versions.map(v=><p key={v.id}>版本 #{v.id} · {v.effective_at==='-infinity'?'初始規則':new Date(v.effective_at).toLocaleString('zh-TW')}</p>)}</details></section>
}
