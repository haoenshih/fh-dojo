'use client';
import {usePointSettings} from './point-settings.jsx';
import {useState} from 'react';
import {sportRanking} from '../lib/catalog.mjs';
import {winBonus,podiumPoints,POINT_DEFAULTS} from '../lib/event-points.mjs';
export function EventPointsDesk({event,entries,profiles,matches,rpc,busy,name,db}){const settings=usePointSettings(db);const rule=event.event_point_rule||(event.status==='open'?settings:POINT_DEFAULTS);
 const [botName,setBotName]=useState('');
 if(!event.event_points_v2)return null;
 const bots=entries.filter(x=>profiles.some(p=>p.id===x.player_id&&p.event_bot_event_id===event.id));
 const supported=event.participant_mode==='individual'&&!event.score_confirmation&&!(event.sport==='PLAKORO寶可骰'&&event.score_rule==='bo1'&&event.target_score===1);
 return <details className="panel" open={event.status==='open'}><summary>正式賽事積分・補位機器人</summary>
 <p>首勝 +{rule.win_first}，每多一勝加 {rule.win_step}；勝方分差1分 +{rule.margin_first}，每多1分加 {rule.margin_step}；敗方每1分分差扣 {rule.loss_step}。輪空、棄權、機器人對戰不計分。</p>
 <div className="tablewrap"><table><thead><tr><th>參賽人數</th><th>冠軍</th><th>亞軍</th><th>季軍</th></tr></thead><tbody>{[[1,8],[9,16],[17,32],[33,64],[65,128]].map(([a,b])=><tr key={a}><td>{a}–{b}</td>{[1,2,3].map(p=><td key={p}>+{podiumPoints(b,p,rule)}</td>)}</tr>)}</tbody></table></div>
 <p>報到人數（含機器人）：{event.event_points_size??entries.filter(x=>x.checked_in).length}；129 人以上未設定名次獎分。</p>
 {event.status==='open'&&supported&&<form className="form-row" onSubmit={async e=>{e.preventDefault();if(await rpc('fh_event_bot_add',{p_event:event.id,p_name:botName.trim()}))setBotName('')}}><label className="field"><span>機器人名稱</span><input value={botName} onChange={e=>setBotName(e.target.value)} maxLength={40} required placeholder="補位選手名稱"/></label><button disabled={busy||entries.length>=event.capacity||!botName.trim()}>＋ 新增賽事機器人</button></form>}
 {event.status==='open'&&!supported&&<p>此模式需要真人帳號確認，不支援補位機器人。</p>}
 {bots.length>0&&<><h3>補位機器人（{bots.length}）</h3>{bots.map(b=><div className="inline" key={b.player_id}><span>{name(b.player_id)} · BOT</span>{event.status==='open'&&<button className="secondary" disabled={busy} onClick={()=>{if(confirm('移除機器人並清除已公開抽籤？'))rpc('fh_event_bot_remove',{p_event:event.id,p_bot:b.player_id})}}>移除</button>}</div>)}</>}
 <EventPointResults event={event} matches={matches} profiles={profiles} name={name}/>
 {event.status==='finished'&&<><h3>名次獎分</h3>{event.event_rank_awards?.length?event.event_rank_awards.map(a=><p key={a.player_id}>{['','冠軍','亞軍','季軍'][a.place]} · {name(a.player_id)} +{a.points}</p>):<p>本場無名次獎分。</p>}</>}
 </details>
}

export function EventPointResults({event,matches=[],profiles=[],name}){
 if(!event.event_points_v2)return null;
 const rows=sportRanking({events:[event],matches,profiles},event.sport,'all','individual');
 if(!rows.length)return null;
 return <div className="tablewrap"><table><thead><tr><th>選手</th><th>有效勝場</th><th>勝場積分</th><th>分差積分</th><th>名次獎分</th><th>本場總積分</th></tr></thead><tbody>{rows.map(r=>{const award=(event.event_rank_awards||[]).filter(a=>a.player_id===r.id).reduce((n,a)=>n+Number(a.points),0),bonus=winBonus(r.wins,event.event_point_rule||POINT_DEFAULTS);return <tr key={r.id}><td>{name(r.id)}</td><td>{r.wins}</td><td>{bonus}</td><td>{r.points-bonus-award}</td><td>{award}</td><td><strong>{r.points>0?'+':''}{r.points}</strong></td></tr>})}</tbody></table></div>
}
