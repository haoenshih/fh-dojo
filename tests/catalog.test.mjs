import test from 'node:test';
import assert from 'node:assert/strict';
import {categories,filterEvents,categorySummary,sportRanking,getCategoryUrl,categoryInfo} from '../lib/catalog.mjs';
const events=[
{id:'1',name:'旋風盃',store_id:'a',status:'running',starts_at:'2027-01-01',participant_mode:'individual'},
{id:'2',name:'TCG Cup',sport:'寶可夢卡牌',store_id:'a',status:'finished',starts_at:'2027-01-02',participant_mode:'individual'},
{id:'3',name:'寶可夢交流',sport:'寶可夢卡牌',store_id:'b',status:'open',starts_at:'2027-01-03',participant_mode:'individual'},
{id:'4',name:'小隊賽',sport:'寶可夢卡牌',store_id:'a',status:'finished',participant_mode:'team'},
{id:'5',name:'競速',sport:'自訂競速',store_id:'a',status:'finished',participant_mode:'multi',champion:'p2'},
{id:'6',name:'團體陀螺',sport:'戰鬥陀螺',store_id:'a',status:'finished',participant_mode:'team'},
{id:'7',name:'競速2',sport:'自訂競速',store_id:'a',status:'running',participant_mode:'multi',champion:'p1'}
];
const m=(event_id,a,b,winner,status='done')=>({event_id,a,b,winner,status,score_a:winner===a?4:2,score_b:winner===b?4:2});
const data={events,matches:[m('1','p1','p2','p1'),m('2','p1','p2','p2'),m('3','p1','p2','p1'),m('2','p1','p2','p1','pending'),m('2','p1',null,'p1'),m('4','p1','p2','p1'),m('6','p1','p2','p2')],event_teams:[{event_id:'4',captain_id:'p1',team_id:'t1'},{event_id:'4',captain_id:'p2',team_id:'t2'},{event_id:'6',captain_id:'p1',team_id:'t1'},{event_id:'6',captain_id:'p2',team_id:'t2'}]};
test('分類包括預設及自訂項目、舊資料預設陀螺',()=>{assert.equal(categories(events).length,5);assert.equal(filterEvents(events,{sport:'戰鬥陀螺'}).length,2);assert.equal(categoryInfo('toString').label,'CUSTOM')});
test('賽事分類同時依項目、店家、狀態、模式及搜尋篩選',()=>{assert.deepEqual(filterEvents(events,{sport:'寶可夢卡牌',store:'a',mode:'individual',status:'finished',search:'tcg'}).map(e=>e.id),['2']);assert.equal(categorySummary(filterEvents(events,{sport:'寶可夢卡牌'})).total,3)});
test('各項目排行完全獨立，排除待計分及輪空',()=>{assert.equal(sportRanking(data,'戰鬥陀螺','a','individual')[0].id,'p1');const r=sportRanking(data,'寶可夢卡牌','a','individual');assert.equal(r[0].id,'p2');assert.equal(r[0].points,3);assert.equal(sportRanking(data,'all','all','individual').length,0)});
test('店家篩選及團體以戰隊識別碼排行',()=>{assert.equal(sportRanking(data,'寶可夢卡牌','b','individual')[0].id,'p1');assert.equal(sportRanking(data,'寶可夢卡牌','a','team')[0].id,'t1');assert.equal(sportRanking(data,'戰鬥陀螺','a','team')[0].id,'t2')});
test('多人只計已完賽冠軍',()=>assert.deepEqual(sportRanking(data,'自訂競速','a','multi'),[{id:'p2',n:1,points:3}]));
test('分類網址保持既有 query 和 hash，支援繁體中文',()=>{const u=getCategoryUrl('https://example.com/?x=1#token','寶可夢卡牌','rank');assert.equal(u.searchParams.get('sport'),'寶可夢卡牌');assert.equal(u.searchParams.get('view'),'rank');assert.equal(u.hash,'#token');assert.equal(getCategoryUrl(u,'all').searchParams.has('sport'),false)});
