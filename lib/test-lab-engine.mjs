import {nextRound,standings} from './tournament.mjs';
import {emptySkill} from './duel-catalog.mjs';
import {legalSwaps} from './duel-battle.mjs';
import {effectEntries,reserveChoices} from './duel-effects.mjs';
export const OWNER='00000000-0000-4000-8000-000000000001';
export const BOT=i=>'00000000-0000-4000-8000-'+String(i+100).padStart(12,'0');
const STORE='00000000-0000-4000-8000-000000000002';
export const bootstrapSQL=`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;grant insert,select on storage.objects to authenticated,anon;`;
const fx=(type,target,amount,duration=0,condition='')=>({type,target,amount,duration,condition});
export function sampleCatalog(){
 return ['蒼風','赤炎','碧岩','銀電','星霧'].map((name,i)=>({code:'LAB_'+i,name:'測試・'+name,max_hp:100,skills:Array.from({length:7},(_,j)=>({...emptySkill(),name:['衝擊','連擊','守護擊','回復擊','重擊','震波','試探'][j],damage:[30,20,10,15,40,25,10][j],dice_condition:j===0?'測試骰子成功':'',extra_effects:j===0?[fx('damage','opponent',20)]:[],base_effects:j===2?[fx('shield','self',10,1)]:j===3?[fx('heal','self',15)]:[]}))}));
}
const int=(v,min,max)=>{const n=Number(v);if(String(v).trim()===''||!Number.isInteger(n)||n<min||n>max)throw Error('數字超出允許範圍');return n};
export const queue=matches=>matches.filter(m=>m.status==='pending').filter((m,i,a)=>a.findIndex(n=>n.station===m.station)===i);
export function randomScore(e){const high=e.score_rule==='custom'?50+Math.floor(Math.random()*50):e.target_score,low=Math.floor(Math.random()*high);return Math.random()<.5?[high,low]:[low,high]}
export class TestLab{
 constructor(db){this.db=db;this.event=null;this.room=null}
 async init(sql){this.drawEnabled=sql.includes('create table if not exists public.fh_event_draws');this.venueEnabled=sql.includes('create table if not exists public.fh_station_calls');await this.db.exec(bootstrapSQL);await this.db.exec(sql);await this.db.query('insert into auth.users values($1,$2)',[OWNER,JSON.stringify({name:'測試管理員'})]);await this.db.query("insert into public.staff(user_id,role) values($1,'owner')",[OWNER]);await this.db.query("insert into public.stores(id,name,region) values($1,'測試道館','測試')",[STORE]);}
 async as(id){await this.db.exec('reset role');await this.db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);await this.db.exec('set role '+(id?'authenticated':'anon'))}
 async rpc(n,p=[]){return (await this.db.query('select public.'+n+'('+p.map((_,i)=>'$'+(i+1)).join(',')+') as val',p)).rows[0].val}
 async rows(sql,p=[]){return (await this.db.query(sql,p)).rows}
 async bots(n){await this.db.exec('reset role');for(let i=1;i<=n;i++)await this.db.query('insert into auth.users values($1,$2) on conflict do nothing',[BOT(i),JSON.stringify({name:'BOT-'+String(i).padStart(2,'0')})]);}
 async createTournament(c){
 const count=int(c.count,2,64),stations=int(c.stations,1,16),mode=c.mode||'individual',rule=c.rule||'points',format=mode==='multi'?'heats':c.format,direction=rule==='custom'&&c.direction==='lower'?'lower':'higher';
 if(!['individual','team','multi'].includes(mode)||!['points','bo1','bo3','bo5','custom'].includes(rule)||!['single','double','round_robin','swiss','heats'].includes(format)||(format==='heats')!==(mode==='multi')||(mode==='multi'&&!['points','custom'].includes(rule)))throw Error('無效賽制或計分規則');
 const target=({bo1:1,bo3:2,bo5:3})[rule]||int(c.target,1,99),groups=format==='round_robin'?int(c.groups||1,1,Math.floor(count/2)):1,swiss=int(c.swiss||4,1,20),teamSize=int(c.teamSize||2,2,12),heatSize=int(c.heatSize||4,3,16),heatAdvance=int(c.heatAdvance||2,1,Math.floor(heatSize/2)),sport=String(c.sport||'戰鬥陀螺').trim();
 if(!sport||sport.length>40)throw Error('請輸入競技項目');
 const total=mode==='team'?count*teamSize:count;if(total>256)throw Error('每次模擬最多 256 名 BOT（含戰隊成員）');
 await this.bots(total);await this.as(OWNER);
 this.event=(await this.rows("insert into public.events(store_id,name,starts_at,format,capacity,stations,target_score,group_count,swiss_rounds,revival_enabled,sport,participant_mode,score_rule,score_direction,custom_rule,team_size,heat_size,heat_advancers) values($1,'BOT 測試賽',now(),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id",[STORE,format,count,stations,target,groups,swiss,format==='single'&&mode==='individual'&&!!c.revival,sport,mode,rule,direction,rule==='custom'?'BOT 模擬：'+(direction==='lower'?'低分優先':'高分優先'):'',teamSize,heatSize,heatAdvance]))[0].id;
 const captains=[];
 for(let i=1;i<=count;i++){
  const captain=BOT(mode==='team'?(i-1)*teamSize+1:i);captains.push(captain);
  if(mode==='team'){
   const members=Array.from({length:teamSize},(_,j)=>BOT((i-1)*teamSize+j+1));
   await this.db.exec('reset role');const team=(await this.rows("insert into public.teams(name,owner_id) values($1,$2) returning id",['BOT隊伍-'+i+'-'+this.event.slice(0,8),captain]))[0].id;
   for(const m of members.slice(1))await this.db.query("insert into public.team_requests(team_id,player_id,status) values($1,$2,'accepted')",[team,m]);
   await this.as(captain);await this.rpc('register_team',[this.event,team,members]);
  }else{await this.as(captain);await this.rpc('register',[this.event])}
 }
 await this.as(OWNER);for(const captain of captains)await this.rpc('checkin',[this.event,captain,true]);return this.tournament();}
 async tournament(){if(!this.event)return null;await this.as(OWNER);const [event]=await this.rows('select * from public.events where id=$1',[this.event]);const entries=await this.rows('select e.*,coalesce(t.team_name,p.display_name) display_name from public.entries e join public.profiles p on p.id=e.player_id left join public.event_teams t on t.event_id=e.event_id and t.captain_id=e.player_id where e.event_id=$1 order by seed,player_id',[this.event]);const matches=(await this.rows('select * from public.matches where event_id=$1 order by round,position',[this.event])).map(m=>({...m,score_direction:event.score_direction}));const heats=await this.rows('select * from public.heats where event_id=$1 order by round,position',[this.event]);const heatEntries=await this.rows('select x.* from public.heat_entries x join public.heats h on h.id=x.heat_id where h.event_id=$1 order by x.place nulls last,x.player_id',[this.event]);const members=await this.rows('select m.*,p.display_name from public.event_team_members m join public.profiles p on p.id=m.player_id where m.event_id=$1 order by m.player_id',[this.event]);const draw=this.drawEnabled?(await this.rows('select * from public.fh_event_draws where event_id=$1',[this.event]))[0]||null:null;const calls=this.venueEnabled?await this.rows('select * from public.fh_station_calls where event_id=$1 order by station',[this.event]):[];return {event,entries,matches,heats,heatEntries,members,draw,calls,stats:event.format==='round_robin'?Array.from({length:event.group_count},(_,i)=>({name:'第 '+(i+1)+' 組',rows:standings(entries.filter(e=>e.seed>0&&(e.seed-1)%event.group_count===i).map(e=>e.player_id),matches)})):[{name:'本場戰績',rows:standings(entries.filter(e=>e.seed>0).map(e=>e.player_id),matches)}]}}
 async checkin(id,checked){await this.as(OWNER);await this.rpc('checkin',[this.event,id,checked]);return this.tournament()}
 async venueAction(station,row,action){await this.as(OWNER);await this.rpc('fh_station_action',[this.event,station,row,action]);return this.tournament()}
 async forfeit(match,player,reason){await this.as(OWNER);await this.rpc('fh_forfeit_match',[match,player,reason]);return this.tournament()}
 async issueCheckin(player){await this.as(player);const token=await this.rpc('fh_issue_checkin',[this.event]);return {...await this.tournament(),testToken:{...token,player}}}
 async reviewCardDemo(){
 let t=await this.createTournament({count:2,stations:1,target:4,format:'single'});await this.rpc('fh_review_mode',[t.event.id,true]);t=await this.start();const m=t.matches[0];
 await this.rpc('fh_review_propose',[m.id,4,1,0,'']);await this.as(m.a);await this.rpc('fh_review_respond',[m.id,1,'confirm','']);await this.as(m.b);await this.rpc('fh_review_respond',[m.id,1,'dispute','BOT 測試：實際比分 4:2']);
 await this.as(OWNER);await this.rpc('fh_review_propose',[m.id,4,2,1,'BOT 裁判重新確認']);await this.as(m.a);await this.rpc('fh_review_respond',[m.id,2,'confirm','']);const card=await this.rpc('fh_my_player_card');await this.as(m.b);await this.rpc('fh_review_respond',[m.id,2,'confirm','']);
 await this.as(OWNER);await this.rpc('fh_review_finalize',[m.id,2,false,'']);t=await this.advance();const review=(await this.rpc('fh_review_list',[t.event.store_id,0])).rows.find(r=>r.match_id===m.id);const verified=await this.rpc('fh_lookup_player_card',[t.event.store_id,card.code]);return {...t,reviewTest:{review,card,verified:verified.code===card.code}};
 }
 async noticeInbox(player){await this.as(player);const inbox=await this.rpc('fh_inbox',[0,false,30]);return {...await this.tournament(),testInbox:{...inbox,player}}}
 async redeemCheckin(code){await this.as(OWNER);await this.rpc('fh_redeem_checkin',[this.event,code]);return this.tournament()}
 async publishDraw(slots,seeds,revision){await this.as(OWNER);await this.rpc('fh_publish_draw',[this.event,slots,seeds,revision]);return this.tournament()}
 async start(){await this.as(OWNER);const t=await this.tournament();if(t.draw){await this.rpc('fh_start_draw',[this.event,t.draw.revision]);return this.tournament()}await this.rpc('start_event',[this.event]);return this.advance()}
 async advance(){const t=await this.tournament();if(!t||t.event.status!=='running')throw Error('賽事未進行');if(t.event.participant_mode==='multi'){await this.rpc('advance_heats',[this.event,Math.max(0,...t.heats.map(h=>h.round))]);return this.tournament()}const r=nextRound(t.event,t.entries.filter(x=>x.seed>0),t.matches);if(r.rows.length)await this.rpc('add_round',[this.event,r.round,JSON.stringify(r.rows)]);else await this.rpc('finish_event',[this.event,r.champion]);return this.tournament()}
 async score(id,a,b,live=false){await this.as(OWNER);await this.rpc(live?'live_score':'submit_score',[id,int(a,0,1000000000),int(b,0,1000000000)]);return this.tournament()}
 async heatScore(id,results,final){await this.as(OWNER);await this.rpc('submit_heat',[id,JSON.stringify(results.map(x=>({...x,score:int(x.score,0,1000000000)}))),!!final]);return this.tournament()}
 async ticket(id,revive=false){await this.as(OWNER);await this.rpc(revive?'revive':'grant_ticket',[this.event,id]);return this.tournament()}
 async auto(all=false){let t=await this.tournament();if(t.event.status==='open')t=await this.start();for(let round=0;round<100&&t.event.status==='running';round++){
 if(t.event.participant_mode==='multi'){for(const h of t.heats.filter(x=>x.status==='pending')){const members=t.heatEntries.filter(x=>x.heat_id===h.id);const vals=members.map((_,i)=>(i+1)*10);for(let i=vals.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[vals[i],vals[j]]=[vals[j],vals[i]]}await this.rpc('submit_heat',[h.id,JSON.stringify(members.map((m,i)=>({player_id:m.player_id,score:vals[i]}))),true])}}
 else for(const m of t.matches.filter(x=>x.status==='pending')){const [a,b]=randomScore(t.event);await this.rpc('submit_score',[m.id,a,b])}
 t=await this.tournament();if(!all)return t;t=await this.advance()}if(t.event.status==='running')throw Error('超出模擬輪次上限，可手動繼續');return t}
 async createDuel(ban,first='a'){await this.bots(2);await this.as(OWNER);let chars=await this.rows('select * from public.duel_characters order by code');if(!chars.length){for(const c of sampleCatalog())await this.db.query("insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,$3,'active',$4)",[c.code,c.name,c.max_hp,JSON.stringify(c.skills)]);chars=await this.rows('select * from public.duel_characters order by code')}
 await this.as(BOT(1));this.room=await this.rpc('duel_create_room_mode',[!!ban]);const code=(await this.rpc('duel_room_state',[this.room])).code;await this.as(BOT(2));await this.rpc('duel_join_room',[code]);
 if(ban){await this.ban('a',chars[0].id,chars[0].revision);await this.ban('b',chars[1].id,chars[1].revision)}
 const pool=ban?chars.slice(2):chars;const slots=pool.slice(0,3).map(c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)}));
 for(const side of ['a','b']){await this.as(BOT(side==='a'?1:2));await this.rpc('duel_lock_draft',[this.room,JSON.stringify(slots),0])}
 await this.as(BOT(first==='a'?1:2));await this.rpc('duel_claim_first',[this.room]);return this.duel()}
 async ban(side,id,rev){await this.as(BOT(side==='a'?1:2));await this.rpc('duel_submit_ban',[this.room,id,rev])}
 async duel(){if(!this.room)return null;await this.as(BOT(1));return this.rpc('duel_room_state',[this.room])}
 async act(side,action,skill=null,success=null,slot=null,dice=null,choices={}){const r=await this.duel();await this.as(BOT(side==='a'?1:2));await this.rpc('duel_battle_effect_act',[this.room,r.battle.revision,action,skill,success,slot,dice,JSON.stringify(choices)]);return this.duel()}
 async autoDuel(all=false){let r=await this.duel();for(let i=0;i<(all?300:1)&&['action','replace'].includes(r.battle.phase);i++){const b=r.battle,side=b.current_player===r.player_a?'a':'b',other=side==='a'?'b':'a',own=b['state_'+side],opp=b['state_'+other];if(b.phase==='replace'){r=await this.act(side,'forced_swap',null,null,legalSwaps(own)[0]);continue}const roster=r.rosters.find(x=>x.player_id===b.current_player).roster,skill=roster[own.active].skills.find(s=>s.id!==own.blocked&&s.damage>0);if(!skill)throw Error('沒有可自動攻擊的招式');const dice=skill.extra_effects?.length?Math.random()<.5:null,choices={};for(const {key,e} of effectEntries(skill,dice)){const reserve=reserveChoices(e,own,opp);if(e.condition||reserve.length)choices[key]={...(e.condition?{apply:true}:{}),...(reserve.length?{slot:reserve[0]}:{})}}r=await this.act(side,'attack',skill.id,true,null,dice,choices)}return r}
}
