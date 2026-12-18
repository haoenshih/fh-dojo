'use client';
import {useEffect,useState,useCallback,useRef,useId,memo,cloneElement} from 'react';
import {STATUS,EFFECTS,TARGETS,emptyEffect,emptySkill,emptyCharacter,filterCharacters,validateCharacter,BUCKET,IMAGE_TYPES} from '../lib/duel-catalog.mjs';
import {SkillCard,FaceIcon,AttributeToken} from './duel-skill-card.jsx';
import {outcomeModes,ROLLERS,emptyOutcome,DICE_FACES,diceFaces,AUTO_EFFECTS,MANUAL_EFFECTS,STATUS_EFFECTS,outcomeHasTarget} from '../lib/duel-v242.mjs';
import {catalogValidationIssue} from '../lib/duel-editor-nav.mjs';
import {ELEMENTS} from '../lib/duel-mastery.mjs';
import {ENERGY_DEFAULT,ENERGY_SCOPES,isEnergy,energyText} from '../lib/duel-energy.mjs';
import {ElementMark,ElementSelect,UploadIcon,MasteryAdmin} from './duel-mastery.jsx';
const Field=({label,children})=>children?.type===ElementSelect?<div className="field"><span>{label}</span>{cloneElement(children,{label})}</div>:<label className="field"><span>{label}</span>{children}</label>;
const replace=(arr,i,v)=>arr.map((x,j)=>i===j?v:x);
function useRowFolds(length){
 const name=useId(),root=useRef(null),previous=useRef(length);
 useEffect(()=>{if(length>previous.current){const rows=root.current?.querySelectorAll(':scope > details');const last=rows?.[rows.length-1];if(last){last.open=true;last.scrollIntoView({block:'nearest'})}}previous.current=length},[length]);
 return {name,root};
}
function EnergyFields({value,change}){
 return <><Field label="計算能量屬性"><ElementSelect value={value.energy_element} allowEmpty={false} onChange={v=>change('energy_element',v)}/></Field><Field label="計算範圍"><select value={value.energy_scope} onChange={e=>change('energy_scope',e.target.value)}>{Object.entries(ENERGY_SCOPES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><Field label="最多擲出數量"><input type="number" required min="1" max="20" value={value.energy_max} onChange={e=>change('energy_max',e.target.value)}/></Field><small className="fh-energy-preview">{energyText(value)}</small></>
}
function EffectList({label,items,onChange,strict=false}){
 const {name,root}=useRowFolds(items.length);
 return <div className="duel-effects" ref={root}><div className="section-title"><h4>{label} ({items.length})</h4><button type="button" className="secondary" disabled={items.length>=10} onClick={()=>onChange([...items,emptyEffect()])}>＋ 效果</button></div>{items.map((e,i)=><details className="fh-editor-fold" name={name} key={i}><summary><span>{i+1}. {EFFECTS[e.type]||"效果"} · {TARGETS[e.target]}</span><b>{isEnergy(e)?'× '+e.amount:e.amount}{Number(e.duration)>0?" / "+e.duration+" 回合":""}</b></summary><div className="duel-effect">
 <div className="duel-fields"><Field label="效果"><select value={e.type} onChange={x=>onChange(replace(items,i,{...e,type:x.target.value,...(x.target.value==='energy_damage'?{...ENERGY_DEFAULT,amount:10,duration:0}:{})}))}>{Object.entries(EFFECTS).filter(([k])=>!strict||['damage','energy_damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown'].includes(k)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
 <Field label="目標"><select value={e.target} onChange={x=>onChange(replace(items,i,{...e,target:x.target.value}))}>{Object.entries(TARGETS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
 <Field label={isEnergy(e)?"每顆能量追加傷害":"數值"}><input type="number" min={isEnergy(e)?1:0} max={isEnergy(e)?50000:1000000} required value={e.amount} onChange={x=>onChange(replace(items,i,{...e,amount:x.target.value}))}/></Field>
 <Field label="持續回合（0 = 即時）"><input type="number" min="0" max="99" required disabled={isEnergy(e)} value={e.duration} onChange={x=>onChange(replace(items,i,{...e,duration:x.target.value}))}/></Field>{isEnergy(e)&&<EnergyFields value={e} change={(k,v)=>onChange(replace(items,i,{...e,[k]:v}))}/>}</div>
 <Field label="觸發條件／補充規則"><textarea rows={2} maxLength={1000} value={e.condition} onChange={x=>onChange(replace(items,i,{...e,condition:x.target.value}))}/></Field><button type="button" className="secondary" onClick={()=>onChange(items.filter((_,j)=>i!==j))}>移除效果</button></div></details>)}</div>
}
function Art({db,row}){const src=row.image_path&&db?.storage.from(BUCKET).getPublicUrl(row.image_path).data.publicUrl;return <div className="duel-art">{src?<img src={src} alt={row.name+' 角色圖'} loading="lazy"/>:<span aria-label="尚無角色圖片">FH</span>}</div>}
function EffectsView({list}){return list?.length?<ul className="duel-effect-view">{list.map((e,i)=><li key={i}>{EFFECTS[e.type]} · {TARGETS[e.target]} · 數值 {e.amount}{e.duration>0?' · '+e.duration+' 回合':''}{e.condition?'：'+e.condition:''}</li>)}</ul>:<p className="muted">無</p>}
function SkillView({db,s}){return <SkillCard db={db} s={s}/>}
function FacePicker({value,onChange}){
 const selected=diceFaces(value);
 return <details className="fh2421-face-picker"><summary>成功骰面（{selected.length}/6） <span className="fh242-dice-marks">{selected.map(id=><FaceIcon key={id} face={id}/>)}</span></summary><div className="fh2421-face-options">{DICE_FACES.map(f=><label key={f.id}><input type="checkbox" checked={selected.includes(f.id)} onChange={e=>onChange(e.target.checked?[...selected,f.id]:selected.filter(id=>id!==f.id))}/><FaceIcon face={f.id}/><span>{f.label}</span></label>)}</div></details>
}
function RequirementEditor({db,s,onChange,onBusy,onError}){
 const rows=s.requirements||[],available=ELEMENTS.filter(el=>!rows.some(r=>r.element===el));
 const {name,root}=useRowFolds(rows.length);
 return <div className="fh242-outcome" ref={root}><div className="section-title"><h4>發動所需屬性／能量</h4><button type="button" className="secondary" disabled={!available.length} onClick={()=>onChange([...rows,{element:available[0],count:1,icon_path:null}])}>＋ 屬性需求</button></div><p className="muted">各種屬性可設定所需數量。只顯示實體發動條件，不改變技能傷害屬性或自動擲骰。</p>{rows.map((r,i)=><details className="fh-editor-fold" name={name} key={i}><summary><span><AttributeToken db={db} element={r.element} path={r.icon_path||(s.element===r.element?s.element_icon_path:null)}/> {r.element} 屬性</span><b>× {r.count}</b></summary><div className="fh2421-req-edit"><AttributeToken db={db} element={r.element} path={r.icon_path||(s.element===r.element?s.element_icon_path:null)}/><Field label="屬性"><ElementSelect value={r.element} allowEmpty={false} options={ELEMENTS.filter(el=>el===r.element||available.includes(el))} onChange={v=>{if(v!==r.element)onChange(replace(rows,i,{...r,element:v,icon_path:null}))}}/></Field><Field label="所需數量"><input required type="number" min="1" max="20" value={r.count} onChange={e=>onChange(replace(rows,i,{...r,count:e.target.value}))}/></Field><UploadIcon db={db} path={r.icon_path} label="需求圖示（選填）" onChange={v=>onChange(replace(rows,i,{...r,icon_path:v}))} onBusy={onBusy} onError={onError}/><button type="button" className="secondary" onClick={()=>onChange(rows.filter((_,j)=>i!==j))}>移除</button></div></details>)}</div>
}
function OutcomeEditor({skill:s,onChange,part}){
 const rows=s.outcomes||[],set=(i,k,v)=>onChange('outcomes',replace(rows,i,{...rows[i],[k]:v}));
 const bn=s.element_bonus;
 const {name,root}=useRowFolds(part==='base'?0:rows.length);
 const changeMode=(i,mode)=>{const o=rows[i],manual=MANUAL_EFFECTS.includes(mode);onChange('outcomes',replace(rows,i,{...o,mode,...(mode==='energy_damage'?ENERGY_DEFAULT:{}),target:mode==='seal_enemy_skill'?'opponent':['self_damage','immune_base_next'].includes(mode)?'self':outcomeHasTarget(o.mode)&&o.target?o.target: (['heal','shield','reduce','ongoing_heal','reset_cooldown'].includes(mode)?'self':'opponent'),duration:['immune_base_next','seal_enemy_skill'].includes(mode)?1:STATUS_EFFECTS.includes(mode)||manual?Math.max(1,Number(o.duration)||1):0,amount:['ignore_weakness','immune_base_next','seal_enemy_skill'].includes(mode)?0:mode==='energy_damage'?10:mode==='reduce'?Math.min(100,Number(o.amount)||0):o.amount,element:o.element||'草'}))};
 if(part==='base')return <div className="fh242-outcome"><label><input type="checkbox" checked={!!s.ignore_weakness} onChange={e=>onChange('ignore_weakness',e.target.checked)}/> 此招式不計算弱點（基礎效果）</label><p className="muted">勾選後任何成功結果皆不加弱點20點傷害。</p><label><input type="checkbox" checked={!!bn} onChange={e=>onChange('element_bonus',e.target.checked?{element:'草',amount:20,trigger:'base'}:null)}/> 指定對手自身屬性加傷</label>{bn&&<div className="duel-fields"><Field label="對方自身屬性"><ElementSelect value={bn.element} onChange={v=>onChange('element_bonus',{...bn,element:v})}/></Field><Field label="額外傷害"><input type="number" min="0" max="1000000" required value={bn.amount} onChange={e=>onChange('element_bonus',{...bn,amount:e.target.value})}/></Field><Field label="觸發條件"><select value={bn.trigger} onChange={e=>onChange('element_bonus',{...bn,trigger:e.target.value})}><option value="base">基礎招式成功</option><option value="dice">角色骰成功</option></select></Field></div>}</div>;
 return <div ref={root} className="fh-editor-outcomes"><div className="section-title"><h4>獨立角色骰結果（{rows.length}/10）</h4><button type="button" disabled={rows.length>=10} onClick={()=>onChange('outcomes',[...rows,emptyOutcome()])}>＋ 新增黑框結果</button></div><p className="muted">每組是可獨立點選的結果。原本的追加效果仍保留為另一組；不會同時重複套用。</p>
 {rows.map((o,i)=><details className="fh-editor-fold fh-editor-outcome-fold" name={name} key={i}><summary><span>{i+1}. {outcomeModes()[o.mode]||"判定結果"} <span className="fh242-dice-marks">{diceFaces(o).map(id=><FaceIcon key={id} face={id}/>)}</span></span><b>{o.amount}</b></summary><div className="fh242-outcome"><div className="section-title"><strong>判定結果 {i+1}</strong><button type="button" className="secondary" onClick={()=>onChange('outcomes',rows.filter((_,j)=>j!==i))}>移除</button></div><div className="duel-fields"><Field label="結果種類"><select value={o.mode} onChange={e=>changeMode(i,e.target.value)}>{Object.entries(outcomeModes()).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><Field label={isEnergy(o)?"每顆能量追加傷害":"值"}><input type="number" min={isEnergy(o)?1:0} max={isEnergy(o)?50000:o.mode==='reduce'?100:1000000} required value={o.amount} disabled={['ignore_weakness','immune_base_next','seal_enemy_skill'].includes(o.mode)} onChange={e=>set(i,'amount',e.target.value)}/></Field>{isEnergy(o)&&<EnergyFields value={o} change={(k,v)=>set(i,k,v)}/>}{o.mode==='roll'&&<><Field label="擲骰方"><select value={o.roller} onChange={e=>set(i,'roller',e.target.value)}>{Object.entries(ROLLERS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><Field label="擲骰次數"><input type="number" min="1" max="10" required value={o.rolls} onChange={e=>set(i,'rolls',e.target.value)}/></Field></>}{outcomeHasTarget(o.mode)&&<Field label="目標"><select value={o.target||'opponent'} onChange={e=>set(i,'target',e.target.value)}>{Object.entries(TARGETS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>}{(AUTO_EFFECTS.includes(o.mode)||MANUAL_EFFECTS.includes(o.mode))&&<Field label="持續回合（0＝即時）"><input type="number" min={STATUS_EFFECTS.includes(o.mode)?1:0} max="99" required disabled={AUTO_EFFECTS.includes(o.mode)&&!STATUS_EFFECTS.includes(o.mode)} value={o.duration??0} onChange={e=>set(i,'duration',e.target.value)}/></Field>}{['self_damage','immune_base_next'].includes(o.mode)&&<Field label="目標"><input disabled value="自身上場角色"/></Field>}{o.mode==='seal_enemy_skill'&&<><Field label="目標"><input disabled value="對手上場角色的一項招式"/></Field><Field label="持續回合"><input disabled value="對手下一回合（1）"/></Field></>}{o.mode==='ignore_weakness'&&<Field label="目標"><input disabled value="本招式（不計算弱點）"/></Field>}{o.mode==='element_bonus'&&<Field label="目標"><input disabled value="對方上場角色"/></Field>}{o.mode==='element_bonus'&&<Field label="對方自身屬性"><ElementSelect value={o.element} onChange={v=>set(i,'element',v)}/></Field>}</div><div className="fh2421-face-fields"><FacePicker value={o} onChange={v=>set(i,'faces',v)}/><Field label="文字敘述"><textarea rows={2} value={o.condition} required={MANUAL_EFFECTS.includes(o.mode)||!diceFaces(o).length} maxLength={500} onChange={e=>set(i,'condition',e.target.value)}/></Field></div>{o.mode==='seal_enemy_skill'&&<p className="notice">成功時由發動者選擇對手四項招式之一，對手下一回合不得使用。獨立於原本冷卻；下個行動回合結束解除。</p>}{o.mode==='immune_base_next'&&<p className="notice">對手下一個完整攻擊回合內免除技能的基礎傷害數值；弱點加傷、其他效果與角色骰追加正常結算。對手失敗或主動換角也會消耗此保護。</p>}{o.mode==='self_damage'&&<p className="muted">實際扣除自身 HP（依現有效果、減傷及同時淘汰規則結算）。</p>}{MANUAL_EFFECTS.includes(o.mode)&&<p className="notice">此種類尚無自動結算規則；玩家選擇後記錄實體判定，不會自行改變回合、交換或血量。請由現場雙方／裁判依文字敘述處理。</p>}<EffectList strict label="本結果其他效果" items={o.effects} onChange={v=>set(i,'effects',v)}/>{o.mode==='chain'&&<p className="muted">成功保留回合、只能再用同一組連擊；失敗或角色淘汰時結束。</p>}{o.mode==='roll'&&<p className="muted">至少一次擲骰成功時，本結果其他效果合併觸發一次。</p>}</div></details>)}</div>
}
const SKILL_SECTIONS=[['general','招式設定'],['requirements','能量需求'],['base','基礎效果'],['extra','追加效果'],['outcomes','黑框結果']];
const SkillEditorPanels=memo(function SkillEditorPanels({db,s,i,active,section,skill,removeSkill,setBusy,setErr}){
 return <section className="fh-editor-skill-page" data-editor-page={s.id} hidden={!active}>
       <div data-editor-section="general" hidden={section!=='general'}><div className="duel-fields"><Field label="中文招式名稱"><input required maxLength={80} value={s.name} onChange={e=>skill(i,'name',e.target.value)}/></Field><Field label="日文招式名稱（選填）"><input maxLength={80} value={s.name_ja||''} onChange={e=>skill(i,'name_ja',e.target.value)}/></Field><Field label="基礎傷害"><input required type="number" min="0" max="1000000" value={s.damage} onChange={e=>skill(i,'damage',e.target.value)}/></Field><Field label="技能屬性"><ElementSelect value={s.element} onChange={v=>{if(v!==s.element){skill(i,'element',v);skill(i,'element_icon_path',null)}}}/></Field><UploadIcon db={db} path={s.element_icon_path} label="上傳屬性圖示" onChange={v=>skill(i,'element_icon_path',v)} onBusy={setBusy} onError={setErr}/></div><Field label="招式說明／實體判定規則"><textarea rows={2} maxLength={1000} value={s.description} onChange={e=>skill(i,'description',e.target.value)}/></Field><small className="muted">基礎招式失敗：不扣血、不觸發效果、進入冷卻並結束回合。</small><button className="secondary fh-editor-remove" type="button" onClick={()=>removeSkill(s,i)}>移除招式</button></div>
       <div data-editor-section="requirements" hidden={section!=='requirements'}><RequirementEditor db={db} s={s} onChange={v=>skill(i,'requirements',v)} onBusy={setBusy} onError={setErr}/></div>
       <div data-editor-section="base" hidden={section!=='base'}><OutcomeEditor skill={s} onChange={(k,v)=>skill(i,k,v)} part="base"/><EffectList label="基礎效果" items={s.base_effects} onChange={v=>skill(i,'base_effects',v)}/></div>
       <div data-editor-section="extra" hidden={section!=='extra'}><Field label="角色骰子追加效果成功條件（玩家實際擲骰）"><textarea rows={2} maxLength={500} value={s.dice_condition} onChange={e=>skill(i,'dice_condition',e.target.value)}/></Field><EffectList label="原本的追加效果（同一組）" items={s.extra_effects} onChange={v=>skill(i,'extra_effects',v)}/></div>
       <div data-editor-section="outcomes" hidden={section!=='outcomes'}><OutcomeEditor skill={s} onChange={(k,v)=>skill(i,k,v)} part="outcomes"/></div>
     </section>;
});
function CompactEditor({db,editor,file,fileInput,busy,err,setBusy,setErr,setFile,change,skill,save,cancel}){
 const [page,P]=useState('profile'),[section,S]=useState('general'),[dirty,D]=useState(false);
 const dialog=useRef(null),form=useRef(null),body=useRef(null),heading=useRef(null);
 const initial=useRef(JSON.stringify(editor)),latest=useRef(editor);latest.current=editor;
 useEffect(()=>{const el=dialog.current;el.showModal();heading.current?.focus();return()=>{if(el.open)el.close()}},[]);
 useEffect(()=>{D(JSON.stringify(editor)!==initial.current||!!file)},[editor,file]);
 useEffect(()=>{if(body.current)body.current.scrollTop=0},[page,section]);
 const current=editor.skills.find(s=>s.id===page),pageTitle=current?current.name||'未命名招式':page==='appearance'?'屬性與圖片':'角色資料';
 function select(id){P(id);if(id==='profile'||id==='appearance'||!current)S('general')}
 function addSkill(){const s=emptySkill();change('skills',[...editor.skills,s]);P(s.id);S('general')}
 const removeSkill=useCallback((s,i)=>{if(!confirm('移除此招式？儲存後生效。'))return;const skills=latest.current.skills;change('skills',skills.filter(x=>x.id!==s.id));P(skills[i+1]?.id||skills[i-1]?.id||'profile');S('general')},[change]);
 function close(){if(!busy&&(!dirty||confirm('尚未儲存的編輯將會捨棄，確定關閉？')))cancel()}
 function reveal(field){
  const target=field.closest('[data-editor-page]'),tab=field.closest('[data-editor-section]');
  if(target)P(target.dataset.editorPage);S(tab?.dataset.editorSection||'general');
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
   for(let parent=field.parentElement;parent&&parent!==form.current;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
   field.scrollIntoView({block:'nearest'});field.focus({preventScroll:true});field.reportValidity();
  }));
 }
 function submit(e){
  e.preventDefault();if(busy)return;
  const invalid=form.current.querySelector('input:invalid, select:invalid, textarea:invalid');
  if(invalid){const label=invalid.closest('label')?.querySelector('span')?.textContent||'欄位';setErr(label+'：'+invalid.validationMessage);reveal(invalid);return}
  const issue=catalogValidationIssue(editor);
  if(issue){setErr(issue.message);P(issue.page);S(issue.section);return}
  save(e);
 }
 return <dialog ref={dialog} className="fh-character-dialog" aria-labelledby="fh-character-title" onCancel={e=>{e.preventDefault();close()}}>
 <form ref={form} className="duel-editor fh-character-editor" noValidate onSubmit={submit}>
  <header className="fh-character-editor-header"><div><small>{editor.id?'編輯角色':'新增角色'} · {editor.code||'未編號'}</small><h2 id="fh-character-title" ref={heading} tabIndex={-1}>{editor.name||'未命名角色'}</h2></div><div className="fh-editor-header-meta"><span>HP {editor.max_hp}</span><span>{editor.skills.length}/10 招式</span></div><button type="button" className="secondary" disabled={busy} aria-label="關閉編輯器" onClick={close}>✕</button></header>
  {err&&<div className="error fh-editor-error" role="alert">{err}</div>}
  <fieldset disabled={busy} className="fh-character-editor-layout">
   <div className="fh-editor-sidebar" role="navigation" aria-label="角色編輯導覽">
    <div className="fh-editor-side-list">
     <button type="button" className={'secondary '+(page==='profile'?'active':'')} aria-pressed={page==='profile'} onClick={()=>select('profile')}>角色資料</button>
     <button type="button" className={'secondary '+(page==='appearance'?'active':'')} aria-pressed={page==='appearance'} onClick={()=>select('appearance')}>屬性與圖片</button>
     <div className="fh-editor-list-title"><strong>專屬招式</strong><small>{editor.skills.length}/10</small></div>
     {editor.skills.map((s,i)=><button type="button" key={s.id} className={'secondary fh-editor-skill-link '+(page===s.id?'active':'')} aria-pressed={page===s.id} onClick={()=>select(s.id)}><span>{i+1}. {s.name||'未命名招式'}</span><b>{s.damage}</b></button>)}
    </div>
    <select className="fh-editor-mobile-select" aria-label="切換角色資料或招式" value={page} onChange={e=>select(e.target.value)}><option value="profile">角色資料</option><option value="appearance">屬性與圖片</option><optgroup label="專屬招式">{editor.skills.map((s,i)=><option key={s.id} value={s.id}>{i+1}. {s.name||'未命名招式'} · {s.damage}</option>)}</optgroup></select>
    <button className="fh-editor-add" type="button" disabled={editor.skills.length>=10} onClick={addSkill}>＋ 新增招式</button>
   </div>
   <div className="fh-editor-main">
    <div className="fh-editor-main-heading"><h3>{pageTitle}</h3>{current&&<div className="fh-editor-stepper"><button className="secondary" type="button" aria-label="上一招" disabled={editor.skills.indexOf(current)===0} onClick={()=>select(editor.skills[editor.skills.indexOf(current)-1].id)}>◀</button><small>{editor.skills.indexOf(current)+1}/{editor.skills.length}</small><button className="secondary" type="button" aria-label="下一招" disabled={editor.skills.indexOf(current)+1===editor.skills.length} onClick={()=>select(editor.skills[editor.skills.indexOf(current)+1].id)}>▶</button></div>}</div>
    {current&&<div className="fh-editor-tabs" aria-label="招式編輯分類">{SKILL_SECTIONS.map(([id,label])=><button type="button" key={id} aria-pressed={section===id} className={'secondary '+(section===id?'active':'')} onClick={()=>S(id)}>{label}{id==='requirements'?' '+(current.requirements||[]).length:id==='base'?' '+(current.base_effects.length+Number(!!current.ignore_weakness)+Number(!!current.element_bonus)):id==='extra'?' '+current.extra_effects.length:id==='outcomes'?' '+(current.outcomes||[]).length:''}</button>)}</div>}
    <div className="fh-editor-scroll" ref={body}>
     <section data-editor-page="profile" hidden={page!=='profile'}><div className="duel-fields"><Field label="唯一角色編號"><input required maxLength={32} placeholder="FH-001" value={editor.code} onChange={e=>change('code',e.target.value)}/></Field><Field label="角色名稱"><input required maxLength={80} value={editor.name} onChange={e=>change('name',e.target.value)}/></Field><Field label="版本／系列（選填）"><input maxLength={80} value={editor.edition} onChange={e=>change('edition',e.target.value)}/></Field><Field label="最大 HP"><input type="number" required min="1" max="1000000" value={editor.max_hp} onChange={e=>change('max_hp',e.target.value)}/></Field><Field label="角色狀態"><select value={editor.status} onChange={e=>change('status',e.target.value)}>{Object.entries(STATUS).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></Field></div>
 <small className="muted">草稿可逐步建立；公開或全局禁用須有 7～10 項完整招式。同名不同版本不可同隊。</small>
 <Field label="角色說明"><textarea rows={3} maxLength={2000} value={editor.description} onChange={e=>change('description',e.target.value)}/></Field>
</section>
     <section data-editor-page="appearance" hidden={page!=='appearance'}> <div className="duel-fields"><Field label="角色自身屬性"><ElementSelect value={editor.own_element} onChange={v=>change('own_element',v)}/></Field><Field label="弱點設定"><ElementSelect value={editor.weakness} onChange={v=>{if(v!==editor.weakness){change('weakness',v);change('weakness_icon_path',null)}}}/></Field><UploadIcon db={db} path={editor.weakness_icon_path} label="上傳弱點圖示" onChange={v=>change('weakness_icon_path',v)} onBusy={setBusy} onError={setErr}/><Field label="養成特效屬性"><ElementSelect value={editor.mastery_theme} empty="自動依招式" onChange={v=>change('mastery_theme',v)}/></Field><UploadIcon db={db} path={editor.mastery_effect_path} label="專屬養成特效圖（宗師以上）" onChange={v=>change('mastery_effect_path',v)} onBusy={setBusy} onError={setErr}/></div><small className="muted">成功命中弱點固定追加 20 HP（不計算弱點招式除外）。</small>
 <div className="duel-upload"><Art db={db} row={editor}/><div><Field label="上傳有權使用的公開角色圖片（PNG/JPG/WebP，最多 5 MB）"><input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setFile(e.target.files?.[0]||null)}/></Field>{file&&<p>待上傳：{file.name}</p>}{editor.image_path&&<button type="button" className="secondary" onClick={()=>{change('image_path',null);setFile(null);if(fileInput.current)fileInput.current.value=''}}>移除圖片關聯</button>}<p>圖檔網址為公開；不應上傳私人資訊。更換／移除不刪除既有圖檔。</p></div></div>
</section>
     {editor.skills.map((s,i)=><SkillEditorPanels key={s.id} db={db} s={s} i={i} active={page===s.id} section={page===s.id?section:'general'} skill={skill} removeSkill={removeSkill} setBusy={setBusy} setErr={setErr}/>)}
    </div>
   </div>
  </fieldset>
  <div className="fh-editor-footer"><small role="status">{busy?'處理中…':dirty?'尚未儲存':'所有分類共用同一份草稿'}</small><button type="button" className="secondary" disabled={busy} onClick={close}>取消</button><button type="submit" disabled={busy}>{busy?'儲存中…':'儲存角色'}</button></div>
 </form>
 </dialog>
}
export default function DuelCatalog({db,owner,user}){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(!!db),[err,setErr]=useState(''),[message,setMessage]=useState(''),[search,setSearch]=useState(''),[status,setStatus]=useState('all'),[editor,setEditor]=useState(null),[detail,setDetail]=useState(null),[file,setFile]=useState(null),[busy,setBusy]=useState(false);
 const request=useRef(0), saving=useRef(false), fileInput=useRef(null);
 const refresh=useCallback(async()=>{let n=++request.current;if(!db){setLoading(false);return}setLoading(true);setErr('');try{const result=[];for(let i=0;i<50000;i+=500){let q=db.from('duel_characters').select('*');if(!owner)q=q.in('status',['active','banned']);const {data,error}=await q.order('code').range(i,i+499);if(error)throw error;result.push(...data);if(data.length<500)break;if(i===49500)throw Error('角色數量超過本版讀取上限');}if(n===request.current)setRows(result)}catch(e){if(n===request.current){setRows([]);setErr('角色圖鑑讀取失敗：'+(e.message||e)+'。若尚未安裝 V2.6 資料庫，請先執行 upgrade-v26.sql。')}}finally{if(n===request.current)setLoading(false)}},[db,owner]);
 useEffect(()=>{setRows([]);setEditor(null);setDetail(null);setFile(null);setStatus('all');refresh();return()=>{request.current++}},[refresh,owner,user?.id]);
 const shown=filterCharacters(rows,search,status),selected=rows.find(r=>r.id===detail);
 function edit(r){setEditor(r?structuredClone(r):emptyCharacter());setFile(null);setErr('');setMessage('');if(fileInput.current)fileInput.current.value=''}
 const change=useCallback((k,v)=>setEditor(c=>({...c,[k]:v})),[]);
 const skill=useCallback((i,k,v)=>setEditor(c=>({...c,skills:replace(c.skills,i,{...c.skills[i],[k]:v})})),[]);
 async function save(event){event.preventDefault();if(!db||!owner||saving.current||!editor)return;saving.current=true;setBusy(true);setErr('');setMessage('');try{
 let payload=validateCharacter(editor);
 if(file){const ext=IMAGE_TYPES[file.type];if(!ext||file.size===0||file.size>5242880)throw Error('圖片僅接受 PNG、JPG、WebP，大小不得超過 5 MB');const path=crypto.randomUUID()+'.'+ext;const r=await db.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false});if(r.error)throw r.error;payload.image_path=path;setEditor(c=>({...c,image_path:path}));setFile(null);if(fileInput.current)fileInput.current.value=''}
 const q=editor.id?db.from('duel_characters').update(payload).eq('id',editor.id).eq('revision',editor.revision):db.from('duel_characters').insert(payload);
 const {data,error}=await q.select('id').maybeSingle();if(error)throw error;if(!data)throw Error('角色已由其他管理員更新，或權限已變更；請關閉編輯後重新整理。');
 setEditor(null);setFile(null);setDetail(data.id);await refresh();setMessage('角色已儲存。');
 }catch(e){setErr(e.message||String(e))}finally{saving.current=false;setBusy(false)}}
 return <div className="duel-catalog">
 <section className="duel-banner panel"><div><span className="eyebrow">FH DUEL</span><h2>{owner?"角色與技能管理":"實體決鬥角色圖鑑"}</h2><p>{owner?"建立及更新角色、專屬招式與公開狀態。":"所有公開角色免費瀏覽。每位角色的專屬招式獨立設定。"}</p></div>{owner&&db&&<button disabled={busy} onClick={()=>edit(null)}>＋ 新增角色</button>}</section>
 {!db&&<div className="notice">尚未連線 Supabase。此版本不預載任何正式角色或卡面。</div>}
 {owner&&db&&<MasteryAdmin db={db}/>}
 {err&&!editor&&<div className="error" role="alert">{err}</div>}{message&&<div className="notice" role="status">{message}</div>}
 {editor&&owner&&<CompactEditor db={db} editor={editor} file={file} fileInput={fileInput} busy={busy} err={err} setBusy={setBusy} setErr={setErr} setFile={setFile} change={change} skill={skill} save={save} cancel={()=>{setEditor(null);setFile(null);setErr('')}}/>}
 <div className="duel-filters"><input aria-label="搜尋角色" placeholder="搜尋名稱、編號、版本" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="角色狀態" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">全部狀態</option>{Object.entries(STATUS).filter(([k])=>owner||['active','banned'].includes(k)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><button className="secondary" disabled={loading||busy} onClick={refresh}>重新整理</button></div>
 {loading?<div className="empty">讀取角色中…</div>:!shown.length?<div className="empty">{search?'沒有符合條件的角色。':'尚無可顯示的角色。'}</div>:<div className="duel-grid">{shown.map(r=><article className="panel duel-card" key={r.id}><Art db={db} row={r}/><div className="duel-card-body"><div className="section-title"><small>{r.code}</small><span className={'pill '+(r.status==='active'?'open':'')}>{STATUS[r.status]}</span></div><h3>{r.name}</h3>{r.edition&&<p>{r.edition}</p>}<p>HP {r.max_hp} · {r.skills.length} 項招式</p><ElementMark db={db} element={r.own_element}/><ElementMark db={db} element={r.weakness} path={r.weakness_icon_path} weak/><div className="actions"><button className="secondary" onClick={()=>setDetail(detail===r.id?null:r.id)}>{detail===r.id?'收起':'招式詳情'}</button>{owner&&<button disabled={busy} onClick={()=>edit(r)}>編輯</button>}</div></div></article>)}</div>}
 {selected&&<section className="panel duel-detail"><div className="section-title"><h2>{selected.name} · 招式資料</h2><button className="secondary" onClick={()=>setDetail(null)}>關閉</button></div><p>{selected.description}</p><p>{selected.code} · HP {selected.max_hp} · {STATUS[selected.status]}</p><div className="fh242-detail-grid">{selected.skills.map(s=><SkillView key={s.id} db={db} s={s}/>)}</div></section>}
 </div>
}
