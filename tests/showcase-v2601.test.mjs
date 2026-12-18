import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import swc from 'next/dist/build/swc/index.js';
import * as runtime from 'react/jsx-runtime';
import React from 'react';

function loadComponent(file,imports){
 const source=fs.readFileSync(new URL('../app/'+file,import.meta.url),'utf8');
 const {code}=swc.transformSync(source,{filename:file,jsc:{parser:{syntax:'ecmascript',jsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
 const module={exports:{}};
 new Function('require','module','exports',code)(id=>id==='react/jsx-runtime'?runtime:imports[id]||{},module,module.exports);
 return module.exports;
}
test('個人主頁的實際 JSX：展示櫥窗與角色養成每人各有唯一 key，重新讀取與更換玩家也不重用',()=>{
 const Showcase=()=>null,MasteryCollection=()=>null;
 const mock={'react':{useState:v=>[v,()=>{}],useEffect:()=>{}},'./showcase.jsx':{__esModule:true,default:Showcase,useShowcase:()=>({data:null,error:'',reload(){}})},'./duel-mastery.jsx':{MasteryCollection},'./glory.jsx':{useEquipment:()=>({value:{},unlocks:[]})},'./competition-v226.jsx':{useCurrentCompetition:()=>({})},'./duel-rank-motion.jsx':{useRankMotion:()=>({})},'./profile-glory.jsx':{styleClass:()=>''}};
 const PlayerProfile=loadComponent('player-profile.jsx',mock).default;
 function panels(target){
  const tree=PlayerProfile({db:{},user:{id:'player-a'},target,formalData:{matches:[],events:[]},profile:{display_name:'Player'}});
  const children=React.Children.toArray(tree.props.children);
  const matches=children.filter(el=>el.type===Showcase||el.type===MasteryCollection);
  assert.equal(matches.length,2);
  assert.equal(matches.filter(el=>el.type===Showcase).length,1);
  assert.equal(matches.filter(el=>el.type===MasteryCollection).length,1);
  assert.equal(new Set(matches.map(el=>el.key)).size,2,'同層 React key 必須不同');
  return matches.map(el=>el.key);
 }
 const a=panels('player-a');
 for(let n=0;n<20;n++)assert.deepEqual(panels('player-a'),a);
 assert.ok(panels('player-b').every(key=>!a.includes(key)));
});
test('展示資料讀取失敗顯示重試，空回應不當作永久載入',()=>{
 const mock={'react':{useState:v=>[v,()=>{}],useEffect:()=>{}},'../lib/fh-v260.mjs':{BACKGROUNDS:{}},'../lib/workspace-load.mjs':{readRpc(){},errorMessage:e=>e.message}};
 const Showcase=loadComponent('showcase.jsx',mock).default;
 const tree=Showcase({db:{},target:'a',self:true,config:null,error:'連線逾時',reload(){}});
 const walk=node=>{if(Array.isArray(node))return node.flatMap(walk);if(node&&typeof node==='object'&&node.props)return [node,...walk(node.props.children)];return []};
 const nodes=walk(tree);
 assert.ok(nodes.some(n=>n.type==='button'&&n.props.children==='重新讀取'));
 assert.ok(nodes.some(n=>n.props.role==='alert'));
 assert.equal(nodes.filter(n=>n.props.children==='讀取展示設定中…').length,0);
});
