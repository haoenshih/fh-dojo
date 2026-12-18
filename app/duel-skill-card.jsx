'use client';
import {ELEMENT_COLORS} from '../lib/duel-mastery.mjs';
import {EFFECTS,TARGETS} from '../lib/duel-catalog.mjs';
import {skillTitle,outcomeLabel} from '../lib/duel-v242.mjs';
import {ElementMark} from './duel-mastery.jsx';
export function shortEffect(e){const target=e.target==='opponent'?'':TARGETS[e.target]+'：';return target+(EFFECTS[e.type]||e.type)+(e.type==='lock_swap'?'':' '+e.amount+(e.type==='reduce'?'%':''))+(e.duration?'・'+e.duration+'回合':'')+(e.condition?'（'+e.condition+'）':'')}
export function EffectLines({list}){return (list||[]).map((e,i)=><span key={i}>{shortEffect(e)}</span>)}
export function SkillHeader({s,db}){const t=skillTitle(s);return <div className="fh242-skill-head" style={{'--skill-color':ELEMENT_COLORS[s.element]||'#b4b9d5'}}><ElementMark db={db} element={s.element} path={s.element_icon_path}/><div className="fh242-skill-name"><strong>{t.cn}</strong>{t.ja&&<small>{t.ja}</small>}</div><b>{s.damage}</b></div>}
export function DiceMark({condition}){const faces=[['站立','立'],['倒立','倒'],['趴臥','趴'],['俯臥','趴'],['仰躺','仰'],['仰臥','仰'],['側躺','側']].filter(([name])=>String(condition||'').includes(name));return <span className="fh242-dice-marks">{(faces.length?[...new Set(faces.map(x=>x[1]))]:['◆']).map(x=><span className="fh242-die" key={x}>{x}</span>)}</span>}
export function SkillContent({db,s,compact=false}){return <><SkillHeader db={db} s={s}/><div className="fh242-skill-info">{s.description&&!compact&&<p>{s.description}</p>}{s.ignore_weakness&&<span className="fh242-no-weak">◇ 此招式不計算弱點</span>}{s.base_effects?.length>0&&<div className="fh242-base"><EffectLines list={s.base_effects}/></div>}{s.element_bonus&&<span className="fh242-base">對{ s.element_bonus.element }屬性 +{s.element_bonus.amount}（{s.element_bonus.trigger==='dice'?'角色骰成功':'招式成功'}）</span>}
 {s.extra_effects?.length>0&&<div className="fh242-dice-row"><DiceMark condition={s.dice_condition}/><div><small>{s.dice_condition}</small><EffectLines list={s.extra_effects}/></div></div>}{(s.outcomes||[]).map((o,i)=><div className="fh242-dice-row" key={i}><DiceMark condition={o.condition}/><div><small>{o.condition}</small><strong>{outcomeLabel(o)||'觸發效果'}</strong><EffectLines list={o.effects}/></div></div>)}</div></>}
export function SkillCard({db,s,compact=false}){return <div className="fh242-card"><SkillContent db={db} s={s} compact={compact}/></div>}
