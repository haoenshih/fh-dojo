import test from 'node:test';import assert from 'node:assert/strict';import {nextRound,standings} from '../lib/tournament.mjs';
function simulate(format,n,opts={}){
 const e={format,group_count:2,swiss_rounds:4,...opts}, entries=Array.from({length:n},(_,i)=>({player_id:'p'+i,seed:i+1})),matches=[];
 for(let i=0;i<50;i++){
  const r=nextRound(e,entries,matches);
  if(!r.rows.length)return {matches,r};
  let used=r.rows.flatMap(x=>[x.a,x.b].filter(Boolean));assert.equal(new Set(used).size,used.length);
  matches.push(...r.rows.map(x=>({...x,round:r.round,status:'done',winner:x.a,score_a:x.b?4:0,score_b:0})))
 }throw Error('未結束');
}
test('單淘汰 16 人，15 場',()=>{let {matches,r}=simulate('single',16);assert.equal(matches.filter(x=>x.b).length,15);assert.ok(r.champion)});
test('單淘汰 11 人，10 場',()=>assert.equal(simulate('single',11).matches.filter(x=>x.b).length,10));
test('雙淘汰多種人數，所有非冠軍均負兩次',()=>{for(let n=2;n<=33;n++){let {matches,r}=simulate('double',n);let s=standings(Array.from({length:n},(_,i)=>'p'+i),matches);assert.equal(s.filter(x=>x.id!==r.champion&&x.losses!==2).length,0);assert.ok([0,1].includes(s.find(x=>x.id===r.champion).losses))}});
test('雙淘汰決賽重置',()=>{let e={format:'double'},p=[{player_id:'a',seed:1},{player_id:'b',seed:2}],m=[{a:'a',b:'b',winner:'a',round:1,status:'done',score_a:4,score_b:0},{a:'a',b:'b',winner:'b',round:2,status:'done',score_a:0,score_b:4}];assert.equal(nextRound(e,p,m).rows.length,1)});
test('分組循環每組每對只相遇一次',()=>{let {matches}=simulate('round_robin',10);let played=matches.filter(x=>x.b);assert.equal(played.length,20);assert.equal(new Set(played.map(x=>[x.a,x.b].sort().join(':'))).size,20)});
test('瑞士制輪數、奇數輪空',()=>{let {matches}=simulate('swiss',11);assert.equal(Math.max(...matches.map(x=>x.round)),4);assert.equal(matches.filter(x=>!x.b).length,4)});

test('所有2至256人單淘汰，首輪補齊且往後無輪空',()=>{
 for(let n=2;n<=256;n++){
  const {matches}=simulate('single',n),size=2**Math.ceil(Math.log2(n)),first=matches.filter(x=>x.round===1);
  assert.equal(first.length,size/2,n);assert.equal(first.filter(x=>!x.b).length,size-n,n);
  assert.equal(matches.filter(x=>x.b).length,n-1,n);assert.ok(matches.filter(x=>!x.b).every(x=>x.round===1),n);
 }
});
