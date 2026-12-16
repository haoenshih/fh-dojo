-- FH 2.0 增量更新：僅在已經執行過 FH 1.0 schema.sql 的同一個資料庫執行。
-- 不刪除或重新建立既有資料表／使用者／賽事／比分。
begin;
alter table public.events add column if not exists sport text not null default '戰鬥陀螺' check(char_length(trim(sport)) between 1 and 40);
alter table public.events add column if not exists participant_mode text not null default 'individual' check(participant_mode in ('individual','team','multi'));
alter table public.events add column if not exists score_rule text not null default 'points' check(score_rule in ('points','bo1','bo3','bo5','custom'));
alter table public.events add column if not exists custom_rule text not null default '' check(char_length(custom_rule)<=500);
alter table public.events add column if not exists score_direction text not null default 'higher' check(score_direction in ('higher','lower'));
alter table public.events add column if not exists team_size int not null default 2 check(team_size between 2 and 12);
alter table public.events add column if not exists heat_size int not null default 4 check(heat_size between 3 and 16);
alter table public.events add column if not exists heat_advancers int not null default 2 check(heat_advancers between 1 and 8);
alter table public.events drop constraint if exists events_format_check;
alter table public.events add constraint events_format_check check(format in ('single','double','round_robin','swiss','heats'));
alter table public.events add constraint fh_mode_format check((participant_mode='multi')=(format='heats'));
alter table public.events add constraint fh_heat_advancers check(heat_advancers<=heat_size/2);
alter table public.events add constraint fh_multi_rule check(participant_mode<>'multi' or score_rule in ('points','custom'));
alter table public.events add constraint fh_bo_target check((score_rule<>'bo1' or target_score=1) and (score_rule<>'bo3' or target_score=2) and (score_rule<>'bo5' or target_score=3));
alter table public.events add constraint fh_noncustom_direction check(score_rule='custom' or score_direction='higher');
alter table public.events add constraint fh_custom_rule check(score_rule<>'custom' or char_length(trim(custom_rule))>0);
alter table public.events add constraint fh_revival_mode check(not revival_enabled or (participant_mode='individual' and format='single')) not valid;
create table public.event_teams(
 event_id uuid not null, captain_id uuid not null, team_id uuid not null references public.teams(id), team_name text not null,
 primary key(event_id,captain_id), unique(event_id,team_id),
 foreign key(event_id,captain_id) references public.entries(event_id,player_id) on delete cascade
);
create table public.event_team_members(
 event_id uuid not null,captain_id uuid not null,player_id uuid not null references public.profiles(id),
 primary key(event_id,player_id),foreign key(event_id,captain_id) references public.event_teams(event_id,captain_id) on delete cascade
);
create table public.heats(
 id uuid primary key default gen_random_uuid(),event_id uuid not null references public.events on delete cascade,
 round int not null check(round>0),position int not null check(position>0),station int not null check(station>0),
 advance_count int not null check(advance_count>0),status text not null default 'pending' check(status in ('pending','done')),
 finished_by uuid references public.profiles,finished_at timestamptz,unique(event_id,round,position)
);
create table public.heat_entries(
 heat_id uuid not null references public.heats on delete cascade,player_id uuid not null references public.profiles,
 score int check(score between 0 and 1000000000),place int check(place>0),primary key(heat_id,player_id),unique(heat_id,place)
);
alter table public.event_teams enable row level security;
alter table public.event_team_members enable row level security;
alter table public.heats enable row level security;
alter table public.heat_entries enable row level security;
create policy event_teams_public_read on public.event_teams for select using(true);
create policy event_team_members_public_read on public.event_team_members for select using(true);
create policy heats_public_read on public.heats for select using(true);
create policy heat_entries_public_read on public.heat_entries for select using(true);
revoke all on public.event_teams,public.event_team_members,public.heats,public.heat_entries from anon,authenticated;
grant select on public.event_teams,public.event_team_members,public.heats,public.heat_entries to anon,authenticated;
create or replace function public.register(p_event uuid) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;
begin
 if auth.uid() is null then raise exception '請登入';end if;
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'open' then raise exception '報名已截止';end if;
 if e.participant_mode='team' then raise exception '團體賽請由隊長選擇戰隊報名';end if;
 if e.premium_only and not exists(select 1 from public.memberships where player_id=auth.uid() and premium_until>now()) then raise exception '此賽事限有效付費會員';end if;
 if (select count(*) from public.entries where event_id=p_event)>=e.capacity then raise exception '已額滿';end if;
 insert into public.entries(event_id,player_id) values(p_event,auth.uid());
end $$;
create function public.register_team(p_event uuid,p_team uuid,p_members uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;t public.teams; member_id uuid;
begin
 if auth.uid() is null then raise exception '請登入';end if;
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'open' or e.participant_mode<>'team' then raise exception '不是開放報名的團體賽';end if;
 select * into t from public.teams where id=p_team and owner_id=auth.uid();
 if not found then raise exception '僅隊長可報名自己的戰隊';end if;
 if p_members is null or cardinality(p_members)<>e.team_size or not auth.uid()=any(p_members) or (select count(distinct x) from unnest(p_members) x)<>e.team_size then raise exception '名單必須含隊長且人數正確、不重複';end if;
 if (select count(*) from public.entries where event_id=p_event)>=e.capacity then raise exception '已額滿';end if;
 foreach member_id in array p_members loop
  if member_id<>auth.uid() and not exists(select 1 from public.team_requests where team_id=p_team and player_id=member_id and status='accepted') then raise exception '僅可選擇已加入戰隊的成員';end if;
  if e.premium_only and not exists(select 1 from public.memberships where player_id=member_id and premium_until>now()) then raise exception '所有參賽成員必須是有效付費會員';end if;
  if exists(select 1 from public.event_team_members where event_id=p_event and player_id=member_id) then raise exception '有成員已參加其他隊伍';end if;
 end loop;
 insert into public.entries(event_id,player_id) values(p_event,auth.uid());
 insert into public.event_teams values(p_event,auth.uid(),p_team,t.name);
 insert into public.event_team_members select p_event,auth.uid(),x from unnest(p_members) x;
end$$;
-- 既有 cancel_signup 刪除 captain entry 時，同時級聯刪除本場隊伍名單；不刪除原始戰隊。
create function public.advance_heats(p_event uuid,p_expected_round int) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;r int; roster uuid[]; n int; groups int; g int; cnt int; h uuid; target int; i int; champion_id uuid;
begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'running' or e.participant_mode<>'multi' then raise exception '無權限或非多人競賽';end if;
 select coalesce(max(round),0) into r from public.heats where event_id=p_event;
 if r<>p_expected_round then raise exception '輪次已變更，請重新整理';end if;
 if exists(select 1 from public.heats where event_id=p_event and status='pending') then raise exception '請先完成所有分組計分';end if;
 if r=0 then
  select array_agg(player_id order by seed) into roster from public.entries where event_id=p_event and seed>0;
 else
  -- 交錯上一輪各組名次，且不重複參賽者
  select array_agg(x.player_id order by x.place,h.position) into roster from public.heat_entries x join public.heats h on h.id=x.heat_id where h.event_id=p_event and h.round=r and x.place<=h.advance_count;
 end if;
 n=coalesce(cardinality(roster),0);
 if n=0 then raise exception '找不到參賽選手';end if;
 if n=1 then
  champion_id=roster[1];update public.events set status='finished',champion=champion_id where id=p_event;return;
 end if;
 groups=(n+e.heat_size-1)/e.heat_size;
 for g in 1..groups loop
  cnt=(n-g)/groups+1;
  target=case when groups=1 then 1 else least(e.heat_advancers,greatest(1,cnt-1)) end;
  insert into public.heats(event_id,round,position,station,advance_count) values(p_event,r+1,g,1+(g-1)%e.stations,target) returning id into h;
  for i in g..n by groups loop
   insert into public.heat_entries(heat_id,player_id) values(h,roster[i]);
  end loop;
 end loop;
end$$;
create function public.submit_heat(p_heat uuid,p_results jsonb,p_final boolean default false) returns void language plpgsql security definer set search_path='' as $$
declare h public.heats;e public.events; x jsonb; pid uuid;s int; expected int;seen uuid[]:='{}';
begin
 select * into h from public.heats where id=p_heat;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=h.event_id for update;select * into h from public.heats where id=p_heat for update;
 if not public.can_score(e.store_id) or e.status<>'running' or h.status<>'pending' then raise exception '無權限或此組已完成';end if;
 if exists(select 1 from public.heats where event_id=h.event_id and station=h.station and status='pending' and (round,position)<(h.round,h.position)) then raise exception '該場地還有上一場';end if;
 select count(*) into expected from public.heat_entries where heat_id=p_heat;
 if jsonb_typeof(p_results)<>'array' or jsonb_array_length(p_results)<>expected then raise exception '請提交本組所有選手的成績';end if;
 for x in select * from jsonb_array_elements(p_results) loop
  pid=(x->>'player_id')::uuid;s=(x->>'score')::int;
  if pid is null or pid=any(seen) or s is null or s<0 or s>1000000000 or not exists(select 1 from public.heat_entries where heat_id=p_heat and player_id=pid) then raise exception '名單或成績不合法';end if;
  seen=array_append(seen,pid);update public.heat_entries set score=s where heat_id=p_heat and player_id=pid;
 end loop;
 if p_final then
  if exists(select 1 from public.heat_entries where heat_id=p_heat group by score having count(*)>1) then raise exception '同分請依賽規加賽或裁定後填入可區分的成績；本版不支援並列名次';end if;
  with ordered as(select player_id,row_number() over(order by case when e.score_direction='lower' then score end asc,case when e.score_direction='higher' then score end desc) place from public.heat_entries where heat_id=p_heat)
   update public.heat_entries x set place=o.place from ordered o where x.heat_id=p_heat and x.player_id=o.player_id;
  update public.heats set status='done',finished_by=auth.uid(),finished_at=now() where id=p_heat;
 end if;
end$$;

create or replace function public.add_round(p_event uuid,p_round int,p_pairs jsonb) returns void language plpgsql security definer set search_path='' as $$
declare e public.events; x jsonb; a_id uuid; b_id uuid; used uuid[]:='{}'; pos int:=0;
begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'running' or e.participant_mode='multi' then raise exception '無權限或狀態不符';end if;
 if exists(select 1 from public.matches where event_id=p_event and status='pending') or p_round<>(select coalesce(max(round),0)+1 from public.matches where event_id=p_event) then raise exception '輪次已變更，請重新整理';end if;
 if jsonb_array_length(p_pairs)<1 or jsonb_array_length(p_pairs)>e.capacity then raise exception '無效配對';end if;
 for x in select * from jsonb_array_elements(p_pairs) loop
  a_id=(x->>'a')::uuid;b_id=(x->>'b')::uuid;
  if a_id is null or a_id=any(used) or b_id=any(used) or a_id=b_id or not exists(select 1 from public.entries where event_id=p_event and player_id=a_id and seed>0) or (b_id is not null and not exists(select 1 from public.entries where event_id=p_event and player_id=b_id and seed>0)) then raise exception '選手重複或不存在';end if;
  used=array_append(used,a_id);if b_id is not null then used=array_append(used,b_id);end if;
  pos=pos+1;
  insert into public.matches(event_id,round,position,station,group_name,a,b,winner,status,finished_at) values(p_event,p_round,pos,1+(pos-1)%e.stations,coalesce(x->>'group',''),a_id,b_id,case when b_id is null then a_id end,case when b_id is null then 'done' else 'pending' end,case when b_id is null then now() end);
 end loop;
end$$;
create or replace function public.finish_event(p_event uuid,p_champion uuid) returns void language plpgsql security definer set search_path='' as $$declare e public.events;begin select * into e from public.events where id=p_event for update;if not found or not public.can_manage(e.store_id) or e.status<>'running' or e.participant_mode='multi' or not exists(select 1 from public.matches where event_id=p_event) or exists(select 1 from public.matches where event_id=p_event and status='pending') then raise exception '無權限或還有未完成對戰';end if;if p_champion is not null and not exists(select 1 from public.entries where event_id=p_event and player_id=p_champion and seed>0) then raise exception '選手不存在';end if;update public.events set status='finished',champion=p_champion where id=p_event;end$$;
create or replace function public.submit_score(p_match uuid,p_a int,p_b int) returns void language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;
begin
 select * into m from public.matches where id=p_match; if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;select * into m from public.matches where id=p_match for update;
 if not public.can_score(e.store_id) or e.status<>'running' or m.status<>'pending' or m.b is null then raise exception '無權限或比賽已完成';end if;
 if e.participant_mode='multi' or p_a is null or p_b is null or p_a<0 or p_b<0 or p_a=p_b or greatest(p_a,p_b)>1000000000 then raise exception '分數無效或平手';end if;
 if e.score_rule='points' and (greatest(p_a,p_b)<e.target_score or least(p_a,p_b)>=e.target_score or greatest(p_a,p_b)>e.target_score+3) then raise exception '比分不符合勝分規則';end if;
 if e.score_rule in ('bo1','bo3','bo5') and (greatest(p_a,p_b)<>e.target_score or least(p_a,p_b)>=e.target_score) then raise exception '勝局數不符合 BO 賽制';end if;
 if exists(select 1 from public.matches where event_id=m.event_id and station=m.station and status='pending' and (round,position)<(m.round,m.position)) then raise exception '此場地仍有更早的比賽';end if;
 update public.matches set score_a=p_a,score_b=p_b,winner=case when (e.score_rule='custom' and e.score_direction='lower' and p_a<p_b) or ((e.score_rule<>'custom' or e.score_direction='higher') and p_a>p_b) then m.a else m.b end,status='done',finished_at=now() where id=p_match;
 insert into public.score_audit(match_id,operator,score_a,score_b) values(p_match,auth.uid(),p_a,p_b);
end$$;
create or replace function public.live_score(p_match uuid,p_a int,p_b int) returns void language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;
begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;select * into m from public.matches where id=p_match for update;
 if not public.can_score(e.store_id) or e.status<>'running' or m.status<>'pending' or m.b is null then raise exception '無權限或比賽已完成';end if;
 if e.participant_mode='multi' or p_a is null or p_b is null or p_a<0 or p_b<0 or greatest(p_a,p_b)>1000000000 or (e.score_rule='points' and greatest(p_a,p_b)>e.target_score+3) or (e.score_rule in ('bo1','bo3','bo5') and greatest(p_a,p_b)>e.target_score) then raise exception '分數不合法';end if;
 if exists(select 1 from public.matches where event_id=m.event_id and station=m.station and status='pending' and (round,position)<(m.round,m.position)) then raise exception '此場地仍有更早的比賽';end if;
 update public.matches set score_a=p_a,score_b=p_b where id=p_match;
end$$;
revoke execute on function public.register_team(uuid,uuid,uuid[]),public.advance_heats(uuid,int),public.submit_heat(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.register_team(uuid,uuid,uuid[]),public.advance_heats(uuid,int),public.submit_heat(uuid,jsonb,boolean) to authenticated;
alter publication supabase_realtime add table public.event_teams,public.event_team_members,public.heats,public.heat_entries;
commit;
