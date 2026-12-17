'use client';
import {useState} from 'react';
import {BUCKET,EFFECTS,TARGETS} from '../lib/duel-catalog.mjs';
import {blankLineup,characterOptions,changeCharacter,toggleSkill,confirmRevision} from '../lib/duel-lineups.mjs';
import {allowedCatalog,bansRevealed,noDuplicateBanNames,roomLineupIssues,activeNameCount} from '../lib/duel-ban.mjs';
const charLabel=c=>c.name+(c.edition?' · '+c.edition:'')+' ['+c.code+']';
function Art({db,c}){const src=c?.image_path?db.storage.from(BUCKET).getPublicUrl(c.image_path).data.publicUrl:null;return <div className="lineup-art">{src?<img src={src} alt={c.name}/>:<span>FH</span>}</div>}
export function BanStage({db,room,side,catalog,disabled,loading,onReload,onBan}){
 const [search,setSearch]=useState(''),[selected,setSelected]=useState('');
 const own=room.ban_choices?.find(b=>b.player_id===room['player_'+side]),chosen=catalog.find(c=>c.id===selected),locked=room['ban_ready_'+side];
 const candidates=catalog.filter(c=>c.status==='active'&&(!search.trim()||charLabel(c).toLowerCase().includes(search.trim().toLowerCase())||c.id===selected));
 return <section className="panel ban-stage"><div className="section-title"><h2>角色 BAN 選</h2><span className="pill">{Number(!!room.ban_ready_a)+Number(!!room.ban_ready_b)} / 2 已鎖定</span></div>
 <p>雙方各自秘密禁用一個角色名稱。同名的所有版本都會被禁用，兩人都不能使用。</p>
 <div className="ban-progress">{['a','b'].map(s=><div key={s}><strong>{room['name_'+s]}{s===side?'（我方）':''}</strong><small>{room['ban_ready_'+s]?'已鎖定':'尚未鎖定'}</small></div>)}</div>
 {locked?<div className="ban-wait"><span>已鎖定我的 BAN</span><h3>{own?.character_name||'已確認'}</h3><p>等待另一方確認後，同時公開兩個選擇。</p></div>:<>
 <label className="field"><span>搜尋角色</span><input placeholder="搜尋名稱或編號" value={search} onChange={e=>setSearch(e.target.value)}/></label>
 <div className="ban-catalog">{candidates.map(c=><button type="button" className={'ban-card '+(selected===c.id?'ban-picked':'')} key={c.id} aria-pressed={selected===c.id} disabled={disabled||loading} onClick={()=>setSelected(c.id)}><Art db={db} c={c}/><strong>{c.name}</strong><small>{c.edition||c.code}</small></button>)}</div>
 {!candidates.length&&<p>沒有符合的開放角色。</p>}
 {chosen&&<div className="ban-preview"><strong>即將禁用：{chosen.name}</strong><p>同名版本將一併禁用。鎖定後不能更改。</p></div>}
 <div className="actions"><button className="secondary" disabled={disabled||loading} onClick={onReload}>重新讀取圖鑑</button><button disabled={disabled||loading||!chosen} onClick={()=>{if(confirm('確定禁用「'+chosen.name+'」及全部同名版本？送出後無法更改。'))onBan(chosen)}}>鎖定 BAN</button></div></>}
 </section>
}
export function BanSummary({room}){
 if(!bansRevealed(room))return null;
 return <section className="panel ban-summary"><div className="section-title"><h3>本場禁用角色</h3><span className="pill">{noDuplicateBanNames(room)} 個名稱</span></div><div className="ban-summary-grid">{['a','b'].map(s=>{const x=room.ban_choices?.find(b=>b.player_id===room['player_'+s]);return <div key={s}><small>{room['name_'+s]} 的 BAN</small><strong>{x?.character_name||'—'}</strong><span className="ban-cross" aria-hidden="true">×</span></div>})}</div><small>雙方皆不可選擇禁用名稱及其版本。</small></section>
}
function SkillDetails({s}){return <details className="ban-skill-detail"><summary>規則</summary>{s.description&&<p>{s.description}</p>}{s.dice_condition&&<p>骰子：{s.dice_condition}</p>}{[['基礎',s.base_effects],['追加',s.extra_effects]].map(([name,list])=>list?.length>0&&<ul key={name}>{list.map((e,i)=><li key={i}>{name}・{EFFECTS[e.type]}・{TARGETS[e.target]}・{e.amount}{e.duration?'／'+e.duration+' 回合':''}{e.condition?'／'+e.condition:''}</li>)}</ul>)}</details>}
export function RoomDraft({db,room,catalog,disabled,loading,onReload,onLock}){
 const [draft,setDraft]=useState(blankLineup),[search,setSearch]=useState(['','','']);
 const allowed=allowedCatalog(room,catalog),errors=roomLineupIssues(room,draft,catalog),selectedCount=draft.slots.filter(s=>s.character_id).length;
 const total=draft.slots.reduce((sum,s)=>sum+s.skill_ids.length,0);
 function slotUpdate(i,f){setDraft(v=>({...v,slots:v.slots.map((s,j)=>j===i?f(s):s)}))}
 return <section className="panel ban-draft"><div className="section-title"><h3>本場即時編隊</h3><span className="pill">{selectedCount}/3 角色 · {total}/12 招式</span></div><p>只鎖定本場，不會改動你的常用編隊。</p>
 {activeNameCount(allowed)<3&&!loading&&<p className="error">可用名稱不足三個，請重新讀取圖鑑或關閉房間。</p>}
 <fieldset disabled={disabled||loading}><div className="lineup-slots">{draft.slots.map((s,i)=>{
 const c=allowed.find(c=>c.id===s.character_id),stale=c&&s.character_revision!==c.revision;
 const opts=characterOptions(allowed,draft.slots,i).filter(c=>!search[i].trim()||charLabel(c).toLowerCase().includes(search[i].trim().toLowerCase())||c.id===s.character_id);
 return <section key={i} className={'lineup-slot '+(draft.starter===i?'starter':'')}><div className="lineup-slot-head"><strong>角色 {i+1}</strong><label className="lineup-radio"><input type="radio" name="room-draft-starter" checked={draft.starter===i} onChange={()=>setDraft(v=>({...v,starter:i}))}/>先發</label></div><Art db={db} c={c}/><div className="lineup-slot-body">
 <input aria-label={'搜尋角色 '+(i+1)} placeholder="搜尋角色" value={search[i]} onChange={e=>setSearch(v=>v.map((x,j)=>j===i?e.target.value:x))}/>
 <select aria-label={'本場角色 '+(i+1)} value={s.character_id} onChange={e=>{setDraft(v=>changeCharacter(v,i,allowed.find(x=>x.id===e.target.value)));setSearch(v=>v.map((x,j)=>j===i?'':x))}}><option value="">選擇角色</option>{s.character_id&&!opts.some(x=>x.id===s.character_id)&&<option value={s.character_id} disabled>目前不可用</option>}{opts.map(x=><option key={x.id} value={x.id}>{charLabel(x)}</option>)}</select>
 {c&&<><div className="lineup-skill-head"><strong>{c.max_hp} HP</strong><span>{s.skill_ids.length}/4 招式</span></div>{stale&&<button type="button" className="secondary" onClick={()=>slotUpdate(i,v=>confirmRevision(v,c))}>確認更新後角色</button>}{c.skills.map(skill=>{const pos=s.skill_ids.indexOf(skill.id);return <div className={'lineup-skill '+(pos>=0?'chosen':'')} key={skill.id}><button type="button" className="lineup-skill-select" aria-pressed={pos>=0} disabled={!!stale||(pos<0&&s.skill_ids.length===4)} onClick={()=>slotUpdate(i,v=>toggleSkill(v,skill.id,c))}><span className="lineup-skill-number">{pos>=0?pos+1:'+'}</span><strong>{skill.name}</strong><span>{skill.damage} 傷害</span></button><SkillDetails s={skill}/></div>})}</>}
 </div></section>})}</div></fieldset>
 <div className="lineup-save"><p>{errors[0]||'三個角色與十二項專屬招式配置完成'}</p><div className="actions"><button className="secondary" disabled={disabled||loading} onClick={onReload}>更新角色</button><button disabled={disabled||loading||errors.length>0} onClick={()=>{if(confirm('確認鎖定本場三個角色與各四招？'))onLock(draft)}}>鎖定本場編隊</button></div></div></section>
}
