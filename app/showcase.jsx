'use client';
import {useState,useEffect} from 'react';
import {BACKGROUNDS} from '../lib/fh-v260.mjs';
import {artUrl,MasteryAura,MasteryMark} from './duel-mastery.jsx';
import {readRpc} from '../lib/workspace-load.mjs';
export function useShowcase(db,target,user){
 const [state,S]=useState({target:null,viewer:null,data:null,error:''});
 const [rev,R]=useState(0);
 useEffect(()=>{let alive=true;const c=new AbortController();if(db&&target&&user?.id)readRpc(db,'fh_showcase',{p_player:target},c.signal).then(r=>{if(r.error)throw r.error;if(alive)S({target,viewer:user.id,data:r.data,error:''})}).catch(e=>{if(alive)S({target,viewer:user.id,data:null,error:e.message})});return()=>{alive=false;c.abort()}},[db,target,user?.id,rev]);
 return {...(state.target===target&&state.viewer===user?.id?state:{data:null,error:''}),reload:()=>R(n=>n+1)};
}
export default function Showcase({db,target,self,config,error,reload,limited}){
 const [data,D]=useState(null),[fault,E]=useState(''),[edit,X]=useState(false),[draft,V]=useState(null),[busy,B]=useState(false),[msg,M]=useState('');
 useEffect(()=>{if(!db||!target||(!self&&(!config?.show_characters||!config?.character_ids?.length))||!config)return;let live=true;const c=new AbortController();readRpc(db,'fh_character_mastery',{p_player:target},c.signal).then(r=>{if(r.error)throw r.error;if(live)D(r.data)}).catch(e=>{if(live)E(e.message)});return()=>{live=false;c.abort()}},[db,target,self,config?.show_characters,!!config,config?.character_ids?.join(',')]);
 const options=(data?.characters||[]).filter(c=>c.appearances>0),chars=(config?.character_ids||[]).map(id=>options.find(c=>c.character_id===id)).filter(Boolean);
 async function save(){B(true);E('');try{const r=await db.rpc('fh_showcase_save',{p_background:draft.background,p_characters:draft.character_ids,p_stamps:draft.show_stamps,p_show_characters:draft.show_characters,p_broadcast:draft.broadcast_identity});if(r.error)throw r.error;X(false);reload();M('展示櫥窗已更新')}catch(e){E(e.message)}finally{B(false)}}
 async function share(){const link=new URL('/player?view=friends&player='+encodeURIComponent(target),location.origin).href;try{await navigator.clipboard.writeText(link);M('已複製個人頁連結（需登入）')}catch{M(link)}}
 return <section className="panel fh-showcase"><div className="section-title"><h2>個人展示櫥窗</h2><div className="actions"><button className="secondary" onClick={share}>分享</button>{self&&config&&<button className="secondary" disabled={busy} onClick={()=>{V({...config,character_ids:[...(config.character_ids||[])]});X(v=>!v)}}>{edit?'取消':'編輯櫥窗'}</button>}</div></div>
 {(error||fault)&&<p className="error" role="alert">{error||fault}</p>}{msg&&<p role="status" className="notice">{msg}</p>}
 {!config&&!error&&<p>讀取展示設定中…</p>}
 {edit&&draft&&<div className="fh-showcase-editor"><h3>選擇個人背景</h3><div className="fh-bg-grid">{Object.entries(BACKGROUNDS).map(([k,n])=><button type="button" key={k} className={'fh-bg-choice '+(draft.background===k?'selected':'secondary')} aria-pressed={draft.background===k} style={k==='equipment'?{}:{backgroundImage:'linear-gradient(transparent,#12152bbd),url(/fh-pixel/'+k+'.png)'}} onClick={()=>V({...draft,background:k})}>{n}</button>)}</div><h3>招牌角色（最多三隻）</h3><div className="fh-showcase-picks">{[0,1,2].map(i=><label key={i}>位置 {i+1}<select value={draft.character_ids[i]||''} onChange={e=>{const ids=[...draft.character_ids];ids[i]=e.target.value;V({...draft,character_ids:ids.filter(Boolean)})}}><option value="">不展示</option>{options.filter(c=>!draft.character_ids.includes(c.character_id)||draft.character_ids[i]===c.character_id).map(c=><option key={c.character_id} value={c.character_id}>{c.name} · LV.{c.level}</option>)}</select></label>)}</div>
 {['show_stamps','show_characters','broadcast_identity'].map((k,i)=><label key={k} className="check"><input type="checkbox" checked={!!draft[k]} onChange={e=>V({...draft,[k]:e.target.checked})}/>{['公開道館印章','公開招牌角色','允許公開賽事投影展示我的已裝備造型、寶可骰段位'][i]}</label>)}<button disabled={busy} onClick={save}>{busy?'儲存中…':'儲存展示設定'}</button></div>}
 {config&&(self||config.show_characters)&&<><h3>招牌角色</h3>{!data&&(self||config.character_ids?.length)?<p>讀取出戰角色…</p>:chars.length?<div className="fh-showcase-characters">{chars.map(c=><article key={c.character_id}><MasteryAura db={db} character={c} limited={limited}>{artUrl(db,c.image_path)?<img loading="lazy" src={artUrl(db,c.image_path)} alt={c.name}/>:<b>{c.name.slice(0,2)}</b>}</MasteryAura><strong>{c.name}</strong><MasteryMark character={c}/><small>{c.appearances} 場 · {Math.round(c.wins/c.appearances*100)}% 勝率 · {c.kos} 擊敗</small></article>)}</div>:<p>{self?'從已出戰角色選最多三隻，展示養成特效。':'尚未設定招牌角色。'}</p>}</>}
 {config&&(self||config.show_stamps)&&<><h3>道館印章 <small>{config.stamps?.length||0} 館</small></h3><div className="fh-stamp-grid">{(config.stamps||[]).map(s=><article key={s.store_id}><div className={'fh-stamp '+(s.champions?'gold':s.visits>=10?'rare':'')}><b>{s.champions?'王':s.visits>=10?'✦':'印'}</b></div><strong>{s.name}</strong><small>{s.visits} 場完賽{s.champions>0?' · '+s.champions+' 冠軍':''}</small></article>)}</div>{!config.stamps?.length&&<p>完成已報到的道館實體賽事後，即可取得到訪印章。</p>}<small>由正式完賽紀錄即時統計；不增加競技積分。</small></>}
 </section>
}
