import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {emptySkill,TARGETS} from '../lib/duel-catalog.mjs';
import {emptyOutcome,normalizeNewSkill,selectedSkill,outcomeModes,outcomeLabel} from '../lib/duel-v242.mjs';
import {effectInputIssues} from '../lib/duel-effects.mjs';
import {motionFrame,battleMotion} from '../lib/duel-motion.mjs';
import {mediaCue,musicNotes,MUSIC_LENGTH,SOUND_NOTES} from '../lib/duel-media.mjs';
import {portalAllowed} from '../lib/portals.mjs';
const o=(mode,more={})=>({...emptyOutcome(),mode,faces:['down'],amount:40,...more});
const normalized=x=>normalizeNewSkill({...emptySkill(),name:'招式',outcomes:[x]});
const read=f=>readFileSync(new URL('../app/'+f,import.meta.url),'utf8');
test('黑框一次追加、連擊與指定骰數的六種目標，舊招式預設對手上場',()=>{
 for(const mode of ['once','chain','roll'])for(const target of Object.keys(TARGETS)){
  const s=normalized(o(mode,{target}));assert.equal(s.outcomes[0].target,target);
  const chosen=selectedSkill(s,0,[true,false,true]);
  if(target==='opponent')assert.deepEqual(chosen.extra_effects,[]);
  else assert.deepEqual(chosen.extra_effects,[{type:'damage',target,amount:mode==='roll'?80:40,duration:0,condition:''}]);
 }
 assert.throws(()=>normalized(o('once',{target:'bad'})));
 const s=normalized(o('roll',{target:'opponent_reserve'}));const own={hp:[100,100,100],active:0};
 assert.equal(effectInputIssues(selectedSkill(s,0,[true,false,true]),true,{},own,own).length,1);
 assert.deepEqual(selectedSkill(s,0,[false,false,false]).extra_effects,[]);
});
test('兩種新效果不會改錯對手目標，免疫不是一般減傷、自傷走現有扣血引擎',()=>{
 assert.ok(outcomeModes().immune_base_next);assert.ok(outcomeModes().self_damage);
 const immune=normalized(o('immune_base_next'));assert.equal(immune.outcomes[0].amount,0);assert.equal(immune.outcomes[0].target,'self');assert.equal(immune.outcomes[0].duration,1);
 assert.deepEqual(selectedSkill(immune,0).extra_effects,[]);assert.match(outcomeLabel(immune.outcomes[0]),/追加效果照受/);
 const self=normalized(o('self_damage'));assert.deepEqual(selectedSkill(self,0).extra_effects,[{type:'damage',target:'self',amount:40,duration:0,condition:''}]);
});
test('漢堡選單登入或登出在前、管理入口依角色授權，保留未讀及四項個人功能',()=>{
 const m=read('workspace-menu.jsx'),w=read('workspace.jsx');
 assert.ok(m.indexOf("user?'登出':'Google 登入'")<m.indexOf("playerItems.map"));
 for(const item of ['notifications','pushSettings','resultReview','playerCard'])assert.ok(m.includes(item));
 assert.match(m,/portalAllowed\(p,access\)/);assert.ok(!portalAllowed('admin',{owner:false}));assert.ok(!portalAllowed('dojo',{canReferee:false}));assert.ok(portalAllowed('admin',{owner:true}));
 assert.doesNotMatch(w,/workspaceLinks\(|<InboxButton/);assert.match(w,/group\.id==='account'/);assert.match(w,/<WorkspaceMenu/);
});
test('個人雙積分卡不在小螢幕變單欄、養成只顯示出過場的一角色一橫列',()=>{
 const c=read('fh-v2425.css'),m=read('duel-mastery.jsx'),p=read('player-profile.jsx');
 assert.match(c,/\.fh-profile \.fh-sports-grid\{[^}]*repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(m,/filter\(c=>Number\(c.appearances\)>0\)/);
 assert.match(m,/\['等級','名稱','場數','勝率','擊敗'\]/);
 assert.match(m,/shown.map\(c=><div className=\{'fh-mastery-banner/);
 assert.match(p,/fh-edit-nickname/);
});
test('免疫真實結果、屬性粒子與原創音效節奏對應，HP 動畫不改寫狀態',()=>{
 const make=(rev,hp)=>({id:'r',player_a:'a',player_b:'b',battle:{revision:rev,phase:'action',turn_number:rev,current_player:rev===1?'a':'b',state_a:{active:0,hp:[100,100,100],effects:[]},state_b:{active:0,hp:[hp,100,100],effects:[]}},recent_actions:rev===2?[{revision:2,player_id:'a',action:'attack',detail:{success:true,base_immune:true,element:'火',dice:true}}]:[]});
 const cue=battleMotion(motionFrame(make(1,100)),make(2,80),'a');
 assert.equal(cue.sides.b.baseImmune,true);assert.equal(cue.sides.b.impactElement,'火');assert.equal(cue.sides.b.changes[0].delta,-20);
 const fx=mediaCue(cue);assert.ok(fx.sounds.some(x=>x.name==='guard'));assert.ok(SOUND_NOTES.hit.some(n=>n[2]>=.2));assert.ok(fx.sounds.find(x=>x.name==='turn').at>.8);
 assert.ok(MUSIC_LENGTH>=32);assert.deepEqual(musicNotes(0),musicNotes(MUSIC_LENGTH));
 const c=read('fh-v2425.css');assert.match(c,/\.fh2424-compact \.motion-on \.fh2425-hp-anim/);assert.match(c,/prefers-reduced-motion:reduce/);
});
