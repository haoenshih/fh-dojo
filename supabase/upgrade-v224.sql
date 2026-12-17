-- FH V2.24 seasons and collectible achievements; independent from lifetime ratings.
begin;
create table if not exists public.fh_seasons(
 id uuid primary key default gen_random_uuid(),name text not null check(char_length(btrim(name)) between 1 and 80),
 sport text not null check(sport in('戰鬥陀螺','PLAKORO寶可骰')),
 starts_at timestamptz not null,ends_at timestamptz not null check(ends_at>starts_at),
 initial_points int not null default 1000 check(initial_points between 0 and 100000),
 win_points int not null default 20 check(win_points between 0 and 1000),
 loss_points int not null default 20 check(loss_points between 0 and 1000),
 carry_percent int not null default 50 check(carry_percent between 0 and 100),
 scope text not null default 'both' check(scope in('formal','both')),
 status text not null default 'draft' check(status in('draft','active','ended')),
 created_at timestamptz not null default now()
);
create table if not exists public.fh_season_results(
 season_id uuid references public.fh_seasons(id),player_id uuid references public.profiles(id),
 points bigint not null,games bigint not null,wins bigint not null,losses bigint not null,draws bigint not null,rank bigint not null,peak_points bigint not null,
 primary key(season_id,player_id)
);
create table if not exists public.fh_rewards(
 id uuid primary key default gen_random_uuid(),name text not null check(char_length(btrim(name)) between 1 and 80),
 kind text not null check(kind in('badge','avatar','frame','title')),
 rarity text not null default 'common' check(rarity in('common','rare','epic','legend','limited')),
 emblem text not null default 'star' check(emblem in('star','swords','shield','crown','flame','dice','spin','flag','medal')),
 image_path text check(image_path ~ '^[0-9a-f-]{36}\.(png|jpg|webp)$'),
 animation boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.fh_achievements(
 id uuid primary key default gen_random_uuid(),name text not null check(char_length(btrim(name)) between 1 and 80),
 description text not null default '' check(char_length(description)<=500),
 sport text not null default 'all' check(sport in('all','戰鬥陀螺','PLAKORO寶可骰')),
 metric text not null check(metric in('games','wins','streak','points','champions','runner_up','third_place','events','friends','team','character_games','character_wins','skill_success','store_events','season_rank','manual')),
 target int not null default 1 check(target between 1 and 1000000),
 subject_id uuid,season_id uuid references public.fh_seasons(id),starts_at timestamptz,ends_at timestamptz,
 hidden boolean not null default false,active boolean not null default true,
 reward_ids uuid[] not null default '{}' check(cardinality(reward_ids) between 1 and 8),
 created_at timestamptz not null default now(),
 check(ends_at is null or starts_at is null or ends_at>starts_at)
);
create table if not exists public.fh_achievement_awards(
 achievement_id uuid references public.fh_achievements(id),player_id uuid references public.profiles(id),
 reward_ids uuid[] not null,earned_at timestamptz not null default now(),revoked boolean not null default false,
 primary key(achievement_id,player_id)
);
create table if not exists public.fh_reward_audit(
 id bigint generated always as identity primary key,achievement_id uuid references public.fh_achievements(id),player_id uuid references public.profiles(id),
 actor_id uuid references public.profiles(id),action text not null check(action in('grant','revoke')),reason text not null,created_at timestamptz not null default now()
);
create table if not exists public.fh_equipped_rewards(
 player_id uuid references public.profiles(id),kind text not null check(kind in('badge','avatar','frame','title')),
 reward_id uuid not null references public.fh_rewards(id),primary key(player_id,kind)
);
-- Private tables; owner editors only. Player access is through filtered RPCs.
do $$declare t text;begin
 foreach t in array array['fh_seasons','fh_season_results','fh_rewards','fh_achievements','fh_achievement_awards','fh_reward_audit','fh_equipped_rewards'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('drop policy if exists fh_owner_read on public.%I',t);
 execute format('create policy fh_owner_read on public.%I for select to authenticated using(public.is_owner())',t);
 end loop;
 foreach t in array array['fh_rewards','fh_achievements'] loop
 execute format('grant insert,update on public.%I to authenticated',t);
 execute format('drop policy if exists fh_owner_insert on public.%I',t);
 execute format('create policy fh_owner_insert on public.%I for insert to authenticated with check(public.is_owner())',t);
 execute format('drop policy if exists fh_owner_update on public.%I',t);
 execute format('create policy fh_owner_update on public.%I for update to authenticated using(public.is_owner()) with check(public.is_owner())',t);
 end loop;
end$$;
revoke update on public.fh_rewards from authenticated;
grant update(name,rarity,emblem,image_path,animation) on public.fh_rewards to authenticated;
-- Public art only: owner upload; immutable object paths.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('fh-reward-art','fh-reward-art',true,5242880,array['image/png','image/jpeg','image/webp']) on conflict(id) do nothing;
drop policy if exists fh_reward_art_upload on storage.objects;
create policy fh_reward_art_upload on storage.objects for insert to authenticated with check(bucket_id='fh-reward-art' and public.is_owner() and name ~ '^[0-9a-f-]{36}\.(png|jpg|webp)$');
-- Stable stream. Official individual matches count once; linked official duel rooms
-- never double count; casual PLAKORO uses existing eligible/rate-limited ledger.
create or replace view public.fh_season_games as
 select m.id game_id,e.sport,m.finished_at game_at,m.a player_a,m.b player_b,m.winner,'formal'::text source
 from public.matches m join public.events e on e.id=m.event_id
 where m.status='done' and m.b is not null and m.winner in(m.a,m.b) and m.finished_at is not null and e.participant_mode='individual' and e.sport in('戰鬥陀螺','PLAKORO寶可骰')
 union all
 select d.room_id,'PLAKORO寶可骰',d.started_at,d.player_a,d.player_b,d.winner,'casual'
 from public.duel_rating_matches d where not exists(select 1 from public.fh_event_duels x where x.room_id=d.room_id);
revoke all on public.fh_season_games from public,anon,authenticated;
create or replace function public.fh_season_calculate(p_season uuid)
returns table(player_id uuid,points bigint,games bigint,wins bigint,losses bigint,draws bigint,rank bigint,peak_points bigint)
language sql stable security definer set search_path='' as $$
 with s as(select * from public.fh_seasons where id=p_season),
 prev as(select p.id from public.fh_seasons p,s where p.sport=s.sport and p.status='ended' and p.ends_at<=s.starts_at and p.id<>s.id order by p.ends_at desc limit 1),
 games as(select g.* from public.fh_season_games g,s where g.sport=s.sport and g.game_at>=s.starts_at and g.game_at<s.ends_at and g.game_at<=now() and (s.scope='both' or g.source='formal')),
 pg as(select g.game_id,g.game_at,p.id player_id,case when g.winner is null then 0 when g.winner=p.id then 1 else -1 end outcome from games g cross join lateral(values(g.player_a),(g.player_b)) p(id)),
 seq as(select pg.*,greatest(0,s.initial_points+coalesce((r.points-s.initial_points)*s.carry_percent/100,0)) + sum(case when pg.outcome=1 then s.win_points when pg.outcome=-1 then -s.loss_points else 0 end) over(partition by pg.player_id order by pg.game_at,pg.game_id rows unbounded preceding) raw
 from pg cross join s left join public.fh_season_results r on r.season_id=(select id from prev) and r.player_id=pg.player_id),
 floored as(select seq.*,raw-least(0,min(raw) over(partition by seq.player_id order by game_at,game_id rows unbounded preceding)) adjusted from seq),
 totals as(select f.player_id,count(*) games,count(*) filter(where outcome=1) wins,count(*) filter(where outcome=-1) losses,count(*) filter(where outcome=0) draws,
 (array_agg(adjusted order by game_at desc,game_id desc))[1] points,max(adjusted) peak_points from floored f group by f.player_id)
 select t.player_id,t.points,t.games,t.wins,t.losses,t.draws,rank() over(order by t.points desc,t.wins desc,t.losses asc),t.peak_points from totals t
$$;
create or replace function public.fh_season_save(p_id uuid,p_data jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare sid uuid;old public.fh_seasons%rowtype;
begin
 if not public.is_owner() then raise exception '僅平台管理員可操作';end if;
 if p_id is not null then select * into old from public.fh_seasons where id=p_id for update;
  if not found or old.status<>'draft' then raise exception '僅草稿可修改規則';end if;
 end if;
 if p_id is null then
 insert into public.fh_seasons(name,sport,starts_at,ends_at,initial_points,win_points,loss_points,carry_percent,scope)
 values(btrim(p_data->>'name'),p_data->>'sport',(p_data->>'starts_at')::timestamptz,(p_data->>'ends_at')::timestamptz,(p_data->>'initial_points')::int,(p_data->>'win_points')::int,(p_data->>'loss_points')::int,(p_data->>'carry_percent')::int,p_data->>'scope') returning id into sid;
 else
 update public.fh_seasons set name=btrim(p_data->>'name'),sport=p_data->>'sport',starts_at=(p_data->>'starts_at')::timestamptz,ends_at=(p_data->>'ends_at')::timestamptz,
 initial_points=(p_data->>'initial_points')::int,win_points=(p_data->>'win_points')::int,loss_points=(p_data->>'loss_points')::int,carry_percent=(p_data->>'carry_percent')::int,scope=p_data->>'scope' where id=p_id returning id into sid;
 end if;return sid;
end$$;
create or replace function public.fh_season_transition(p_id uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.fh_seasons%rowtype;
begin
 if not public.is_owner() then raise exception '僅平台管理員可操作';end if;
 lock table public.fh_seasons in share row exclusive mode;
 select * into s from public.fh_seasons where id=p_id for update;
 if not found then raise exception '賽季不存在';end if;
 if p_action='activate' then
  if s.status<>'draft' or s.ends_at<=now() or exists(select 1 from public.fh_seasons x where x.id<>s.id and x.sport=s.sport and (x.status='active' or (x.status='ended' and x.ends_at>s.starts_at))) then raise exception '同項目已有賽季、時間衝突或已逾期';end if;
  update public.fh_seasons set status='active' where id=p_id;
 elsif p_action='close' then
  if s.status<>'active' or now()<s.ends_at then raise exception '須在賽季結束時間後結算';end if;
  insert into public.fh_season_results select p_id,c.* from public.fh_season_calculate(p_id)c;update public.fh_seasons set status='ended' where id=p_id;
 else raise exception '未知操作';end if;
end$$;
create or replace function public.fh_season_list() returns setof public.fh_seasons language sql stable security definer set search_path='' as $$
 select * from public.fh_seasons where status<>'draft' order by starts_at desc
$$;
create or replace function public.fh_season_board(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare s public.fh_seasons%rowtype;
begin
 select * into s from public.fh_seasons where id=p_id and (status<>'draft' or public.is_owner());if not found then raise exception '賽季不存在或未公開';end if;
 return (with rows as (
 select r.player_id,r.points,r.games,r.wins,r.losses,r.draws,r.rank,r.peak_points from public.fh_season_results r where s.status='ended' and r.season_id=p_id
 union all select c.* from public.fh_season_calculate(p_id)c where s.status<>'ended'
 ),toprows as(select r.*,p.display_name name from rows r join public.profiles p on p.id=r.player_id order by rank,player_id limit 100)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(x) order by x.rank,x.player_id) from toprows x),'[]'),'mine',(select to_jsonb(r) from rows r where r.player_id=auth.uid()),'total',(select count(*) from rows),'best_peak',greatest((select max(r.peak_points) from rows r where r.player_id=auth.uid()),(select max(r.peak_points) from public.fh_season_results r join public.fh_seasons h on h.id=r.season_id where h.sport=s.sport and r.player_id=auth.uid()))));
end$$;
-- A definition may be edited but existing earned reward IDs are preserved.
create or replace function public.fh_achievement_validate() returns trigger language plpgsql set search_path='' as $$
declare s public.fh_seasons%rowtype;
begin
 if (select count(distinct id) from public.fh_rewards where id=any(new.reward_ids))<>cardinality(new.reward_ids) then raise exception '獎勵不存在或重複';end if;
 if new.metric in('character_games','character_wins','skill_success','store_events') and new.subject_id is null then raise exception '請指定角色、技能或道館';end if;
 if new.metric in('character_games','character_wins','skill_success') and new.sport<>'PLAKORO寶可骰' then raise exception '角色及技能條件限寶可骰';end if;
 if new.metric in('points','season_rank') and new.season_id is null then raise exception '請指定賽季';end if;
 if new.metric='third_place' then raise exception '現有賽程未提供獨立季軍欄位';end if;
 if new.metric in('friends','team') and (new.season_id is not null or new.starts_at is not null or new.ends_at is not null or new.sport<>'all') then raise exception '社群條件只支援全站目前狀態';end if;
 if new.season_id is not null then
 select * into s from public.fh_seasons where id=new.season_id;
 if not found or new.sport<>s.sport or new.starts_at is not null or new.ends_at is not null then raise exception '賽季條件須使用相同項目且不另設日期';end if;
 end if;
 return new;
end$$;
drop trigger if exists fh_achievement_validate on public.fh_achievements;
create trigger fh_achievement_validate before insert or update on public.fh_achievements for each row execute function public.fh_achievement_validate();
create or replace function public.fh_achievement_value(p_player uuid,p_achievement uuid) returns bigint
language plpgsql stable security definer set search_path='' as $$
declare a public.fh_achievements%rowtype;s public.fh_seasons%rowtype;lo timestamptz;hi timestamptz;scope text:='both';n bigint:=0;
begin
 select * into a from public.fh_achievements where id=p_achievement;if not found then return 0;end if;
 lo:=coalesce(a.starts_at,'-infinity');hi:=least(coalesce(a.ends_at,'infinity'),now());
 if a.season_id is not null then select * into s from public.fh_seasons where id=a.season_id;
 if s.status='draft' then return 0;end if;lo:=s.starts_at;hi:=least(s.ends_at,now());scope:=s.scope;end if;
 if a.metric in('games','wins','streak') then
 with g as(select game_id,game_at,winner,case when winner=p_player then 1 else 0 end won from public.fh_season_games where p_player in(player_a,player_b) and game_at>=lo and game_at<hi and (a.sport='all' or sport=a.sport) and (scope='both' or source='formal')),
 q as(select *,sum(case when won=0 then 1 else 0 end) over(order by game_at,game_id) grp from g)
 select case a.metric when 'games' then count(*) when 'wins' then count(*) filter(where won=1) else coalesce((select max(t.n) from(select sum(won) n from q group by grp)t),0) end into n from q;
 elsif a.metric in('points','season_rank') then
 if s.status='ended' then select case when a.metric='points' then r.points else case when r.rank<=a.target then a.target else 0 end end into n from public.fh_season_results r where r.season_id=s.id and r.player_id=p_player;
 elsif a.metric='points' and s.status='active' then select r.points into n from public.fh_season_calculate(s.id)r where r.player_id=p_player;end if;
 elsif a.metric in('champions','events','store_events','runner_up') then
 select count(*) into n from public.events e join public.entries x on x.event_id=e.id and x.player_id=p_player and x.checked_in and x.seed>0
 where e.status='finished' and e.participant_mode='individual' and e.starts_at>=lo and e.starts_at<hi and (a.sport='all' or e.sport=a.sport)
 and (a.metric<>'champions' or e.champion=p_player)
 and (a.metric<>'store_events' or e.store_id=a.subject_id)
 and (a.metric<>'runner_up' or (e.format='single' and e.champion<>p_player and exists(select 1 from public.matches m where m.event_id=e.id and m.status='done' and m.b is not null and m.winner=e.champion and p_player in(m.a,m.b) and m.round=(select max(round) from public.matches where event_id=e.id))));
 elsif a.metric='friends' then select count(distinct case when sender=p_player then receiver else sender end) into n from public.friends where status='accepted' and p_player in(sender,receiver);
 elsif a.metric='team' then select count(distinct id) into n from public.teams t where t.owner_id=p_player or exists(select 1 from public.team_requests r where r.team_id=t.id and r.player_id=p_player and r.status='accepted');
 elsif a.metric in('character_games','character_wins','skill_success') then
 -- Only completed, unpaused, server-validated rated rooms; official rooms need approved match.
 with eligible as(select r.id,b.winner from public.duel_rooms r join public.duel_battles b on b.room_id=r.id where p_player in(r.player_a,r.player_b) and r.started_at>=lo and r.started_at<hi and b.phase in('finished','draw') and not b.referee_paused and
 (exists(select 1 from public.fh_event_duels x join public.matches m on m.id=x.match_id where x.room_id=r.id and x.active and m.status='done')
 or (scope='both' and not exists(select 1 from public.fh_event_duels x where x.room_id=r.id) and exists(select 1 from public.duel_rating_matches x where x.room_id=r.id)))),
 roster as(select e.id,e.winner,rr.starter,q.ord-1 slot,q.c from eligible e join public.duel_room_rosters rr on rr.room_id=e.id and rr.player_id=p_player cross join lateral jsonb_array_elements(rr.roster) with ordinality q(c,ord)),
 acts as(select b.* from public.duel_battle_actions b join eligible e on e.id=b.room_id where b.player_id=p_player and not exists(select 1 from public.duel_review_audit u where u.room_id=b.room_id and u.action='undo' and u.target_revision=b.revision))
 select case when a.metric='skill_success' then (select count(*) from acts where action='attack' and detail->>'success'='true' and detail->>'skill_id'=a.subject_id::text)
 else (select count(distinct r.id) from roster r where r.c->>'character_id'=a.subject_id::text and (a.metric<>'character_wins' or r.winner=p_player) and (r.slot=r.starter or exists(select 1 from acts x where x.room_id=r.id and x.action in('swap','forced_swap') and x.detail->>'slot'=r.slot::text))) end into n;
 end if;
 return coalesce(n,0);
end$$;
create or replace function public.fh_reward_owned(p_player uuid,p_reward uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.fh_achievement_awards a where a.player_id=p_player and not a.revoked and p_reward=any(a.reward_ids))
$$;
create or replace function public.fh_refresh_achievements() returns integer
language plpgsql security definer set search_path='' as $$
declare n int;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 insert into public.fh_achievement_awards(achievement_id,player_id,reward_ids)
 select a.id,auth.uid(),a.reward_ids from public.fh_achievements a where a.active and a.metric<>'manual'
 and not exists(select 1 from public.fh_achievement_awards x where x.achievement_id=a.id and x.player_id=auth.uid())
 and public.fh_achievement_value(auth.uid(),a.id)>=a.target on conflict do nothing;
 get diagnostics n=row_count;return n;
end$$;
create or replace function public.fh_award_manage(p_achievement uuid,p_player uuid,p_action text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare a public.fh_achievements%rowtype;
begin
 if not public.is_owner() then raise exception '僅平台管理員可操作';end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception '請填寫原因';end if;
 select * into a from public.fh_achievements where id=p_achievement;if not found then raise exception '成就不存在';end if;
 if p_action='grant' then
 insert into public.fh_achievement_awards(achievement_id,player_id,reward_ids) values(a.id,p_player,a.reward_ids)
 on conflict(achievement_id,player_id) do update set revoked=false where public.fh_achievement_awards.revoked;
 elsif p_action='revoke' then
 update public.fh_achievement_awards set revoked=true where achievement_id=a.id and player_id=p_player and not revoked;
 else raise exception '未知操作';end if;
 if not found then raise exception '無狀態變更';end if;
 insert into public.fh_reward_audit(achievement_id,player_id,actor_id,action,reason) values(a.id,p_player,auth.uid(),p_action,btrim(p_reason));
end$$;
create or replace function public.fh_collection() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 return jsonb_build_object(
 'achievements',(select coalesce(jsonb_agg(to_jsonb(x) order by x.earned desc,x.name),'[]') from(
 select a.id,a.name,a.description,a.metric,a.target,a.sport,a.hidden,
 (aw.achievement_id is not null and not aw.revoked) earned,coalesce(aw.revoked,false) revoked,aw.earned_at,
 case when aw.achievement_id is not null and not aw.revoked then a.target else public.fh_achievement_value(auth.uid(),a.id) end progress,
 (select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.fh_rewards r where r.id=any(coalesce(aw.reward_ids,a.reward_ids))) rewards
 from public.fh_achievements a left join public.fh_achievement_awards aw on aw.achievement_id=a.id and aw.player_id=auth.uid()
 where (a.active and not a.hidden) or aw.achievement_id is not null)x),
 'hidden_count',(select count(*) from public.fh_achievements a where a.active and a.hidden and not exists(select 1 from public.fh_achievement_awards x where x.achievement_id=a.id and x.player_id=auth.uid())),
 'rewards',(select coalesce(jsonb_agg(to_jsonb(r) order by r.kind,r.name),'[]') from public.fh_rewards r where public.fh_reward_owned(auth.uid(),r.id)),
 'equipped',(select coalesce(jsonb_object_agg(q.kind,q.reward_id),'{}') from public.fh_equipped_rewards q where q.player_id=auth.uid() and public.fh_reward_owned(auth.uid(),q.reward_id)));
end$$;
create or replace function public.fh_equip_reward(p_kind text,p_reward uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_kind not in('badge','avatar','frame','title') then raise exception '無效裝備類型';end if;
 if p_reward is null then delete from public.fh_equipped_rewards where player_id=auth.uid() and kind=p_kind;return;end if;
 if not exists(select 1 from public.fh_rewards where id=p_reward and kind=p_kind) or not public.fh_reward_owned(auth.uid(),p_reward) then raise exception '尚未解鎖此獎勵';end if;
 insert into public.fh_equipped_rewards(player_id,kind,reward_id) values(auth.uid(),p_kind,p_reward) on conflict(player_id,kind) do update set reward_id=excluded.reward_id;
end$$;
create or replace function public.fh_public_equipment(p_player uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(q.kind,to_jsonb(r)),'{}') from public.fh_equipped_rewards q join public.fh_rewards r on r.id=q.reward_id where q.player_id=p_player and public.fh_reward_owned(p_player,q.reward_id)
$$;
-- Original starter emblems, stable IDs so migration re-run never overwrites user changes.
insert into public.fh_rewards(id,name,kind,rarity,emblem) values
 ('24000000-0000-4000-8000-000000000001','初出茅廬','badge','common','swords'),
 ('24000000-0000-4000-8000-000000000002','十勝新星','badge','rare','star'),
 ('24000000-0000-4000-8000-000000000003','百戰勇者','badge','epic','shield'),
 ('24000000-0000-4000-8000-000000000004','勢不可擋','badge','epic','flame'),
 ('24000000-0000-4000-8000-000000000005','道館霸主','badge','legend','crown'),
 ('24000000-0000-4000-8000-000000000006','骰運之神','badge','rare','dice'),
 ('24000000-0000-4000-8000-000000000007','旋風戰神','badge','rare','spin'),
 ('24000000-0000-4000-8000-000000000008','征戰四方','badge','rare','flag'),
 ('24000000-0000-4000-8000-000000000009','勇者之星','avatar','rare','star'),
 ('24000000-0000-4000-8000-000000000010','榮耀金框','frame','legend','crown'),
 ('24000000-0000-4000-8000-000000000011','百戰勇者','title','epic','shield')
on conflict(id) do nothing;
insert into public.fh_achievements(id,name,description,sport,metric,target,reward_ids) values
 ('24100000-0000-4000-8000-000000000001','初出茅廬','完成第一場有效實體對戰','all','games',1,array['24000000-0000-4000-8000-000000000001']::uuid[]),
 ('24100000-0000-4000-8000-000000000002','十勝新星','累計獲勝十場','all','wins',10,array['24000000-0000-4000-8000-000000000002','24000000-0000-4000-8000-000000000009']::uuid[]),
 ('24100000-0000-4000-8000-000000000003','百戰勇者','累計獲勝一百場','all','wins',100,array['24000000-0000-4000-8000-000000000003','24000000-0000-4000-8000-000000000011']::uuid[]),
 ('24100000-0000-4000-8000-000000000004','勢不可擋','連續五場勝利','all','streak',5,array['24000000-0000-4000-8000-000000000004']::uuid[]),
 ('24100000-0000-4000-8000-000000000005','道館霸主','取得個人正式賽事冠軍','all','champions',1,array['24000000-0000-4000-8000-000000000005','24000000-0000-4000-8000-000000000010']::uuid[]),
 ('24100000-0000-4000-8000-000000000006','骰運之神','寶可骰有效勝場十場','PLAKORO寶可骰','wins',10,array['24000000-0000-4000-8000-000000000006']::uuid[]),
 ('24100000-0000-4000-8000-000000000007','旋風戰神','戰鬥陀螺有效勝場十場','戰鬥陀螺','wins',10,array['24000000-0000-4000-8000-000000000007']::uuid[]),
 ('24100000-0000-4000-8000-000000000008','征戰四方','完成五場個人正式賽事','all','events',5,array['24000000-0000-4000-8000-000000000008']::uuid[])
on conflict(id) do nothing;
-- Explicit RPC grants, helpers and triggers remain private.
revoke all on function public.fh_season_calculate(uuid),public.fh_season_save(uuid,jsonb),public.fh_season_transition(uuid,text),public.fh_season_list(),public.fh_season_board(uuid),public.fh_achievement_validate(),public.fh_achievement_value(uuid,uuid),public.fh_reward_owned(uuid,uuid),public.fh_refresh_achievements(),public.fh_award_manage(uuid,uuid,text,text),public.fh_collection(),public.fh_equip_reward(text,uuid),public.fh_public_equipment(uuid) from public,anon,authenticated;
grant execute on function public.fh_season_list(),public.fh_season_board(uuid) to anon,authenticated;
grant execute on function public.fh_season_save(uuid,jsonb),public.fh_season_transition(uuid,text),public.fh_refresh_achievements(),public.fh_award_manage(uuid,uuid,text,text),public.fh_collection(),public.fh_equip_reward(text,uuid),public.fh_public_equipment(uuid) to authenticated;
commit;
