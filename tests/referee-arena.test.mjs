import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import swc from 'next/dist/build/swc/index.js';import * as React from 'react';import * as runtime from 'react/jsx-runtime';import {renderToStaticMarkup} from 'react-dom/server';
import * as rules from '../lib/referee-console.mjs';import * as comp from '../lib/competition.mjs';import * as load from '../lib/workspace-load.mjs';
const event={sport:'戰鬥陀螺',score_rule:'points',target_score:4,participant_mode:'individual'},row={id:'m',a:'a',b:'b',score_a:1,score_b:0,referee_revision:1};
const log={match_id:'m',request_id:'1',kind:'spin',revision:1,before_a:0,before_b:0,after_a:1,after_b:0};
test('場地選擇優先保留目前指派場地，沒有指派時不載入其他場地',()=>{
 assert.equal(rules.arenaStation([1,2],2,[{station:1,status:'pending'}]),2);assert.equal(rules.arenaStation([1,2],'all',[{station:2,status:'pending'}]),2);assert.equal(rules.arenaStation([1],2,[]),1);assert.equal(rules.arenaStation([],1,[]),null);
 assert.equal(rules.refereeHref('e','s',2),'/referee?event=e&store=s&station=2');
});
test('逐分撤銷不跨越已改分版本，分類統計只依有效次數',()=>{
 assert.equal(rules.arenaCanUndo(row,[log]),true);assert.equal(rules.arenaCanUndo({...row,referee_revision:2},[log]),false);
 assert.equal(rules.arenaCanUndo(row,[{...log,kind:'reset'}]),false);assert.equal(rules.arenaCanUndo({...row,score_a:0,referee_revision:2},[log,{...log,request_id:'2',kind:'undo',undo_of:'1',revision:2,after_a:0}]),false);
 assert.deepEqual(rules.finishBreakdown({spin:1,burst:3}).items.map(x=>x.share),[25,0,75,0]);
 assert.equal(rules.pointAtTarget(event,{score_a:4,score_b:0}),true);assert.equal(rules.usesFinishScoring({...event,participant_mode:'multi'}),false);
});
const src=fs.readFileSync(new URL('../app/referee-console.jsx',import.meta.url),'utf8');
const {code}=swc.transformSync(src,{filename:'referee-console.jsx',jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
const mod={exports:{}},imports={'react/jsx-runtime':runtime,react:React,'../lib/referee-console.mjs':rules,'../lib/competition.mjs':comp,'../lib/workspace-load.mjs':load};
new Function('require','module','exports',code)(id=>{if(!(id in imports))throw Error(id);return imports[id]},mod,mod.exports);
const render=(p={})=>renderToStaticMarkup(React.createElement(mod.exports.ArenaScore,{row,event,names:['藍方','紅方'],logs:[log],disabled:false,held:false,point:()=>{},apply:()=>{},...p}));
test('獨立裁判台實際 JSX：兩側超大比分、四類 FINISH、到達勝分禁止再加分',()=>{
 const html=render();assert.match(html,/fh-arena-side side-a/);assert.match(html,/fh-arena-side side-b/);assert.match(html,/藍方 比分/);assert.match(html,/紅方 比分/);
 for(const label of ['SPIN FINISH','OVER FINISH','BURST FINISH','XTREME FINISH'])assert.ok(html.includes(label));assert.match(html,/disabled=""[^>]*>確認賽果/);
 const reached=render({row:{...row,score_a:4}});assert.match(reached,/disabled=""[^>]*aria-label="藍方 SPIN FINISH/);assert.match(reached,/已達勝分/);assert.doesNotMatch(reached,/disabled=""[^>]*>確認賽果/);
 const confirm=render({event:{...event,score_confirmation:true}});assert.match(confirm,/送出雙方確認/);
 const generic=render({event:{...event,score_rule:'bo3',target_score:2}});assert.doesNotMatch(generic,/SPIN FINISH/);assert.match(generic,/fh-arena-add/);
 assert.doesNotMatch(render({special:true,renderSpecial:()=>React.createElement('div',null,'原正式決鬥')}),/SPIN FINISH|確認賽果/);
});
