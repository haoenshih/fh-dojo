'use client';
import {useState,useCallback,useEffect,useRef} from 'react';
import DuelCatalog from './duel-catalog.jsx';
import DuelRooms from './duel-rooms.jsx';
import DuelStats from './duel-stats.jsx';
import DuelRatings from './duel-ratings.jsx';
import {BUCKET,EFFECTS,TARGETS} from '../lib/duel-catalog.mjs';
import {blankLineup,characterOptions,changeCharacter,toggleSkill,lineupIssues,confirmRevision,lineupPayload} from '../lib/duel-lineups.mjs';
const replace=(arr,i,v)=>arr.map((x,j)=>i===j?v:x);
const label=c=>c.name+(c.edition?' · '+c.edition:'')+' ['+c.code+']';
async function pageRows(makeQuery){
 const result=[];for(let offset=0;offset<50000;offset+=500){const {data,error}=await makeQuery().range(offset,offset+499);if(error)throw error;result.push(...data);if(data.length<500)return result}
 throw Error('資料量超過本版讀取上限');
}
function CardArt({db,c}){const src=c?.image_path?db.storage.from(BUCKET).getPublicUrl(c.image_path).data.publicUrl:null;return <div className="lineup-art">{src?<img src={src} alt={c.name+' 圖片'}/>:<span>FH</span>}</div>}
function Effects({list}){return list?.length?<ul>{list.map((e,i)=><li key={i}>{EFFECTS[e.type]} · {TARGETS[e.target]} · 數值 {e.amount}{e.duration?' · '+e.duration+' 回合':''}{e.condition?'／'+e.condition:''}</li>)}</ul>:null}
function Skill({s,slot,disabled,onClick}){
 const pos=slot.skill_ids.indexOf(s.id);return <div className={'lineup-skill '+(pos>=0?'chosen':'')}><button type="button" className="lineup-skill-select" aria-pressed={pos>=0} disabled={disabled||pos<0&&slot.skill_ids.length>=4} onClick={onClick}><span className="lineup-skill-number">{pos>=0?pos+1:'＋'}</span><strong>{s.name}</strong><span>{s.damage} 傷害</span></button><details><summary>招式規則</summary>{s.description&&<p>{s.description}</p>}<h4>基礎效果</h4><Effects list={s.base_effects}/>{!s.base_effects?.length&&<p>無</p>}<h4>骰子追加效果</h4>{s.dice_condition&&<p>{s.dice_condition}</p>}<Effects list={s.extra_effects}/>{!s.extra_effects?.length&&<p>無</p>}</details></div>
}
function Lineups({db,user,login}){
 const [catalog,setCatalog]=useState([]),[lineups,setLineups]=useState([]),[editor,setEditor]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[msg,setMsg]=useState(''),[search,setSearch]=useState(['','','']);
 const token=useRef(0),working=useRef(false);
 const load=useCallback(async()=>{const n=++token.current;setLoading(true);setErr('');try{const [chars,teams]=await Promise.all([pageRows(()=>db.from('duel_characters').select('*').eq('status','active').order('code')),pageRows(()=>db.from('duel_lineups').select('*').eq('player_id',user.id).order('updated_at',{ascending:false}).order('id'))]);if(n===token.current){setCatalog(chars);setLineups(teams);return true}}catch(e){if(n===token.current)setErr('讀取編隊失敗：'+(e.message||e)+'。請確認 V2.7 SQL 已執行。')}finally{if(n===token.current)setLoading(false)}return false},[db,user?.id]);
 useEffect(()=>{if(db&&user?.id)load();else setLoading(false);return()=>{token.current++}},[load,db,user?.id]);
 if(!db)return <div className="notice">尚未連線 Supabase，編隊功能需要正式資料庫。</div>;
 if(!user)return <div className="panel"><h2>我的決鬥編隊</h2><p>登入 Google 後即可免費建立及儲存自己的三角色隊伍。</p><button onClick={login}>Google 登入</button></div>;
 function edit(row){if(editor&&!confirm('放棄目前尚未儲存的編隊修改？'))return;setEditor(row?structuredClone(row):blankLineup());setSearch(['','','']);setErr('');setMsg('')}
 function slotChange(i,s){setEditor(e=>({...e,slots:replace(e.slots,i,s)}))}
 async function save(e){e.preventDefault();if(working.current||!editor||loading)return;working.current=true;setBusy(true);setErr('');setMsg('');try{
 const payload=lineupPayload(editor,catalog);
 const q=editor.id?db.from('duel_lineups').update(payload).eq('id',editor.id).eq('revision',editor.revision):db.from('duel_lineups').insert(payload);
 const {data,error}=await q.select('id').maybeSingle();if(error)throw error;if(!data)throw Error('編隊已被其他裝置修改或刪除，請重新讀取後編輯。');
 setEditor(null);await load();setMsg('編隊已儲存。');
 }catch(e){setErr(e.message||String(e))}finally{working.current=false;setBusy(false)}}
 async function remove(row){if(working.current||!confirm('刪除編隊「'+row.name+'」？不會刪除角色資料。'))return;working.current=true;setBusy(true);setErr('');setMsg('');try{const {data,error}=await db.from('duel_lineups').delete().eq('id',row.id).eq('revision',row.revision).select('id').maybeSingle();if(error)throw error;if(!data)throw Error('編隊已變更或已刪除，請重新讀取。');if(editor?.id===row.id)setEditor(null);await load();setMsg('編隊已刪除。')}catch(e){setErr(e.message||String(e))}finally{working.current=false;setBusy(false)}}
 const issues=editor?lineupIssues(editor,catalog):[];
 return <div className="lineup-center">
 <section className="panel duel-banner"><div><h2>我的決鬥編隊</h2><p>三隻不同名稱的角色，各選四個專屬招式，指定初始上場角色。</p></div><button disabled={loading||busy} onClick={()=>edit(null)}>＋ 新增編隊</button></section>
 {err&&<div className="error" role="alert">{err}</div>}{msg&&<div className="notice" role="status">{msg}</div>}
 {loading&&<div className="notice">讀取角色及編隊中…</div>}
 <div className="lineup-toolbar"><span>{catalog.length} 隻開放角色 · {lineups.length} 個已儲存編隊</span><button className="secondary" disabled={busy||loading} onClick={load}>更新角色及編隊</button></div>
 {catalog.length<3&&!loading&&<div className="notice">圖鑑尚未準備足夠角色：請管理員建立至少三隻不同名稱、具備 7～10 個招式且開放使用的角色。</div>}
 {editor&&<form className="panel lineup-editor" onSubmit={save}><div className="section-title"><h2>{editor.id?'編輯編隊':'建立編隊'}</h2><button className="secondary" type="button" disabled={busy} onClick={()=>{if(confirm('放棄未儲存修改？'))setEditor(null)}}>取消</button></div>
 <fieldset disabled={busy||loading}><label className="field"><span>編隊名稱</span><input maxLength={60} required value={editor.name} placeholder="我的常用編隊" onChange={e=>setEditor(v=>({...v,name:e.target.value}))}/></label>
 <div className="lineup-slots">{editor.slots.map((slot,i)=>{
 const c=catalog.find(x=>x.id===slot.character_id);const stale=c&&slot.character_revision!==c.revision;
 const opts=characterOptions(catalog,editor.slots,i).filter(x=>!search[i]||label(x).toLowerCase().includes(search[i].trim().toLowerCase())||x.id===slot.character_id);
 return <section className={'lineup-slot '+(editor.starter===i?'starter':'')} key={i}><div className="lineup-slot-head"><strong>角色 {i+1}</strong><label className="lineup-radio"><input type="radio" name="starter" checked={editor.starter===i} onChange={()=>setEditor(e=>({...e,starter:i}))}/> 初始上場</label></div>
 <CardArt db={db} c={c}/><div className="lineup-slot-body"><input aria-label={'搜尋角色 '+(i+1)} placeholder="搜尋名稱／編號" value={search[i]} onChange={e=>setSearch(v=>replace(v,i,e.target.value))}/><select aria-label={'角色 '+(i+1)} value={slot.character_id} onChange={e=>{setEditor(v=>changeCharacter(v,i,catalog.find(x=>x.id===e.target.value)));setSearch(v=>replace(v,i,''))}}><option value="">選擇角色</option>{slot.character_id&&!opts.some(x=>x.id===slot.character_id)&&<option value={slot.character_id} disabled>{c?label(c):slot.character_name||'角色已停用或不存在'}（不可用）</option>}{opts.map(x=><option value={x.id} key={x.id}>{label(x)}</option>)}</select>
 {c?<><p className="lineup-hp">{c.name} · HP {c.max_hp}</p>{stale&&<div className="notice">角色資料已更新。請檢查最新技能後確認。<button type="button" className="secondary" onClick={()=>slotChange(i,confirmRevision(slot,c))}>確認新版角色</button></div>}<div className="lineup-skill-head"><strong>專屬招式</strong><span className={slot.skill_ids.length===4?'gold':''}>{slot.skill_ids.length}/4</span></div>{c.skills.map(s=><Skill key={s.id} s={s} slot={slot} disabled={!!stale} onClick={()=>slotChange(i,toggleSkill(slot,s.id,c))}/>)}</>:<p>{slot.character_id?'原角色已不可用，請替換。':'選擇角色後顯示專屬招式。'}</p>}</div></section>})}</div>
 <div className="lineup-save"><div>{issues.length?<p>{issues[0]}{issues.length>1?'（另 '+(issues.length-1)+' 項）':''}</p>:<p className="gold">三隻角色、十二項招式配置完成</p>}</div><button disabled={busy||loading||issues.length>0||!editor.name.trim()} type="submit">{busy?'處理中…':'儲存編隊'}</button></div></fieldset></form>}
 <h3>已儲存編隊</h3>
 {!lineups.length&&!loading&&<div className="empty">尚未建立編隊。</div>}
 <div className="lineup-saved">{lineups.map(row=>{const problems=lineupIssues(row,catalog);return <article className="panel" key={row.id}><div className="section-title"><h3>{row.name}</h3><span className={'pill '+(!problems.length?'open':'')}>{problems.length?'需要重新確認':'配置完整'}</span></div><div className="lineup-three">{row.slots.map((s,i)=>{const c=catalog.find(r=>r.id===s.character_id);return <div key={i}><CardArt db={db} c={c}/><strong>{c?.name||s.character_name||'不可用角色'}</strong><small>{i===row.starter?'初始上場':'備戰'} · {s.skill_ids.length}/4</small><small>{c?s.skill_ids.map(id=>c.skills.find(x=>x.id===id)?.name||'已移除招式').join('、'):'角色目前不可用'}</small></div>})}</div>{problems.length>0&&<p>{problems[0]}</p>}<div className="actions"><button disabled={busy||loading} onClick={()=>edit(row)}>編輯</button><button className="secondary" disabled={busy||loading} onClick={()=>remove(row)}>刪除</button></div></article>})}</div>
 <p className="muted">編隊只對自己可見；可在正式決鬥房間鎖定常用陣容或建立本場編隊。</p></div>
}
export default function DuelHub(props){
 const [view,setView]=useState(props.inviteCode?'rooms':'catalog');
 function switchView(v){if(v===view)return;if(view==='lineups'&&!confirm('離開編隊？尚未儲存的修改不會保留。'))return;setView(v)}
 return <><div className="duel-hub-nav" aria-label="決鬥中心"><button className={view==='catalog'?'':'secondary'} aria-pressed={view==='catalog'} onClick={()=>switchView('catalog')}>角色圖鑑</button><button className={view==='lineups'?'':'secondary'} aria-pressed={view==='lineups'} onClick={()=>switchView('lineups')}>我的編隊</button><button className={view==='rooms'?'':'secondary'} aria-pressed={view==='rooms'} onClick={()=>switchView('rooms')}>決鬥房間</button><button className={view==='stats'?'':'secondary'} aria-pressed={view==='stats'} onClick={()=>switchView('stats')}>數據中心</button><button className={view==='ratings'?'':'secondary'} aria-pressed={view==='ratings'} onClick={()=>switchView('ratings')}>決鬥段位</button></div>{view==='catalog'?<DuelCatalog {...props}/>:view==='lineups'?<Lineups key={props.user?.id||'guest'} {...props}/>:view==='stats'?<DuelStats key={props.user?.id||'guest'} {...props}/>:view==='ratings'?<DuelRatings key={props.user?.id||'guest'} {...props}/>:<DuelRooms key={props.user?.id||'guest'} {...props}/>}</>
}
