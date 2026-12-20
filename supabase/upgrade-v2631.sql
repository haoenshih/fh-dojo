-- V2.63.1: scoped temporary entrants and official individual tournament points.
begin;
alter table public.profiles add column if not exists event_bot_event_id uuid;
alter table public.profiles add column if not exists auth_user_id uuid generated always as (case when event_bot_event_id is null then id else null end) stored;
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='fh_profiles_auth_user_fk') then
  alter table public.profiles add constraint fh_profiles_auth_user_fk foreign key(auth_user_id) references auth.users(id) on delete cascade;
 end if;
end$$;
alter table public.profiles drop constraint if exists profiles_id_fkey;
create index if not exists fh_profiles_event_bot_idx on public.profiles(event_bot_event_id) where event_bot_event_id is not null;
alter table public.matches add column if not exists event_bot_match boolean not null default false;
alter table public.events add column if not exists event_points_v2 boolean not null default false;
alter table public.events add column if not exists event_rank_awards jsonb not null default '[]';
alter table public.events add column if not exists event_points_size int;
alter table public.events alter column event_points_v2 set default true;
-- Unstarted, unconfigured events can adopt the new rule; settled/running events remain unchanged.
update public.events set event_points_v2=true where status='open' and participant_mode='individual' and prize_pool=0;
create or replace function public.fh_event_bot_supported(e public.events) returns boolean language sql immutable set search_path='' as $$
 select e.participant_mode='individual' and e.event_points_v2 and e.prize_pool=0 and not e.score_confirmation and not(e.sport='PLAKORO寶可骰' and e.score_rule='bo1' and e.target_score=1)
$$;
create or replace function public.fh_event_bot_add(p_event uuid,p_name text) returns uuid language plpgsql security definer set search_path='' as $$
declare e public.events; pid uuid:=gen_random_uuid();begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'open' or not public.fh_event_bot_supported(e) then raise exception '此賽事不可新增補位機器人';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 40 then raise exception '名稱須為1至40字';end if;
 if (select count(*) from public.entries where event_id=e.id)>=e.capacity then raise exception '報名已滿';end if;
 delete from public.fh_event_draws where event_id=e.id;
 insert into public.profiles(id,display_name,event_bot_event_id) values(pid,btrim(p_name),e.id);
 insert into public.entries(event_id,player_id,checked_in) values(e.id,pid,true);
 return pid;
end$$;
create or replace function public.fh_event_bot_remove(p_event uuid,p_bot uuid) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'open' then raise exception '僅開賽前可移除機器人；開賽後可由裁判判棄權，完賽自動清除';end if;
 if not exists(select 1 from public.profiles where id=p_bot and event_bot_event_id=e.id) then raise exception '不是本賽事機器人';end if;
 delete from public.fh_event_draws where event_id=e.id;
 delete from public.entries where event_id=e.id and player_id=p_bot;
 delete from public.profiles where id=p_bot and event_bot_event_id=e.id;
end$$;
revoke all on function public.fh_event_bot_add(uuid,text),public.fh_event_bot_remove(uuid,uuid),public.fh_event_bot_supported(public.events) from public,anon,authenticated;
grant execute on function public.fh_event_bot_add(uuid,text),public.fh_event_bot_remove(uuid,uuid) to authenticated;
-- Prevent bots from being used as social, membership, reward or other-event accounts.
create or replace function public.fh_event_bot_scope() returns trigger language plpgsql security definer set search_path='' as $$
declare bot uuid; k text; j jsonb:=to_jsonb(new);begin
 foreach k in array TG_ARGV loop
  select p.event_bot_event_id into bot from public.profiles p where p.id=(j->>k)::uuid;
  if bot is not null and not (TG_TABLE_NAME in('entries','matches') and bot=(j->>'event_id')::uuid) then raise exception '補位機器人不得用於其他賽事或玩家功能';end if;
 end loop;
 if TG_TABLE_NAME='matches' then new.event_bot_match:=exists(select 1 from public.profiles where id in(new.a,new.b) and event_bot_event_id is not null);end if;
 return new;
end$$;
do $$declare x record;begin
 for x in select * from (values ('entries','''player_id'''),('matches','''a'',''b'''),('friends','''sender'',''receiver'''),('staff','''user_id'''),('memberships','''player_id'''),('team_requests','''player_id'''),('teams','''owner_id'''),('fh_dojo_memberships','''player_id'''),('fh_dojo_requests','''player_id'''),('fh_achievement_awards','''player_id'''),('event_team_members','''player_id''')) v(t,args) loop
 execute format('drop trigger if exists fh_bot_scope on public.%I',x.t);
 execute format('create trigger fh_bot_scope before insert or update on public.%I for each row execute function public.fh_event_bot_scope(%s)',x.t,x.args);
 end loop;
end$$;
-- Do not generate account notifications for bots, or match-result notices for their opponents.
create or replace function public.fh_notice_add(p_player uuid,p_kind text,p_title text,p_body text,p_event uuid,p_key text) returns void
language sql security definer set search_path='' as $$
 insert into public.fh_notifications(player_id,kind,title,body,event_id,dedup_key)
 select p_player,p_kind,left(p_title,100),left(p_body,2000),p_event,p_key
 where not exists(select 1 from public.profiles p where p.id=p_player and p.event_bot_event_id is not null)
 and not exists(select 1 from public.matches m join public.profiles p on p.id in(m.a,m.b) where p.event_bot_event_id is not null and m.event_id=p_event and p_key in('pair:'||m.id,'result:'||m.id))
 and not exists(select 1 from public.fh_station_calls c join public.matches m on m.id=c.match_id where c.event_id=p_event and p_key='call:'||c.call_id and m.event_bot_match)
 on conflict(player_id,dedup_key) do nothing
$$;
create or replace function public.fh_event_podium_points(n int,p int) returns int language sql immutable set search_path='' as $$
 select coalesce((case when n between 9 and 16 then array[10,7,3] when n between 17 and 32 then array[20,15,8] when n between 33 and 64 then array[30,25,15] when n between 65 and 128 then array[50,35,25] else array[0,0,0] end)[p],0)
$$;
-- Delete all bot-linked match rows before removing profiles; keep real-real matches intact.
create or replace function public.fh_event_bot_cleanup(p_event uuid) returns void language plpgsql security definer set search_path='' as $$
declare bids uuid[]; mids uuid[];begin
 select coalesce(array_agg(id),'{}') into bids from public.profiles where event_bot_event_id=p_event;
 if cardinality(bids)=0 then return;end if;
 select coalesce(array_agg(id),'{}') into mids from public.matches where event_id=p_event and (a=any(bids) or b=any(bids));
 delete from public.fh_notifications where event_id=p_event and (player_id=any(bids) or dedup_key in(select 'pair:'||unnest(mids) union all select 'result:'||unnest(mids)) or dedup_key in(select 'call:'||call_id from public.fh_station_calls where match_id=any(mids)));
 delete from public.fh_competition_reviews where source='formal' and game_id=any(mids);
 delete from public.fh_competition_audit where source='formal' and game_id=any(mids);
 delete from public.score_audit where match_id=any(mids);
 delete from public.matches where id=any(mids);
 delete from public.fh_event_draws where event_id=p_event;
 delete from public.entries where event_id=p_event and player_id=any(bids);
 delete from public.profiles where id=any(bids);
end$$;
create or replace function public.fh_event_points_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare n int; first_id uuid; second_id uuid; final_m public.matches; awards jsonb;begin
 if TG_OP='DELETE' then perform public.fh_event_bot_cleanup(old.id);return old;end if;
 if TG_OP='INSERT' then
  new.event_points_v2:=new.participant_mode='individual';
  if new.event_rank_awards<>'[]'::jsonb or new.event_points_size is not null then raise exception '不可直接設定正式獎分';end if;
 end if;
 if new.event_points_v2 and new.prize_pool<>0 then raise exception '新版賽事積分不可再啟用舊獎池';end if;
 if exists(select 1 from public.profiles where event_bot_event_id=new.id) and not public.fh_event_bot_supported(new) then raise exception '請先移除補位機器人，才能切換賽事模式';end if;
 if TG_OP='UPDATE' and old.status<>'finished' and new.status='finished' and new.event_points_v2 then
  select count(*) into n from public.entries where event_id=new.id and seed>0;
  new.event_points_size:=n;
  if new.format in('single','double') then
   select * into final_m from public.matches where event_id=new.id and status='done' and b is not null and group_name<>'季軍賽' order by round desc,position desc limit 1;
   first_id:=new.champion;
   if first_id is not null and final_m.winner=first_id then
    second_id:=case when final_m.a=first_id then final_m.b else final_m.a end;
    if new.format='single' and (select count(*) from public.matches m where m.event_id=new.id and m.round=final_m.round-1 and m.b is not null and m.winner in(m.a,m.b) and (case when m.a=m.winner then m.b else m.a end) not in(first_id,second_id))=2
     and not exists(select 1 from public.matches m where m.event_id=new.id and m.group_name='季軍賽' and m.status='done' and m.b is not null and m.winner in(m.a,m.b) and m.a in(select case when x.a=x.winner then x.b else x.a end from public.matches x where x.event_id=new.id and x.round=final_m.round-1 and x.b is not null) and m.b in(select case when x.a=x.winner then x.b else x.a end from public.matches x where x.event_id=new.id and x.round=final_m.round-1 and x.b is not null)) then raise exception '請完成季軍賽後再結算';end if;
    with losers as(select case when winner=a then b else a end id,round from public.matches where event_id=new.id and b is not null and status='done' and winner in(a,b)),
    bronze as(select distinct m.winner id from public.matches m where new.format='single' and m.event_id=new.id and m.group_name='季軍賽' and m.round=final_m.round and m.status='done' and m.b is not null and m.winner in(m.a,m.b)
     union all select distinct id from losers where new.format='double' and id not in(first_id,second_id) and round=(select max(round) from losers where id not in(first_id,second_id))),
    podium as(select first_id id,1 place union all select second_id,2 union all select id,3 from bronze)
    select coalesce(jsonb_agg(jsonb_build_object('player_id',p.id,'place',p.place,'points',public.fh_event_podium_points(n,p.place)) order by p.place,p.id),'[]') into awards
    from podium p join public.profiles f on f.id=p.id where f.event_bot_event_id is null;
   end if;
  else
   with st as(select x.player_id id,count(m.id) filter(where m.winner=x.player_id) wins,
    coalesce(sum((case when new.score_rule='custom' and new.score_direction='lower' then -1 else 1 end)*(case when m.a=x.player_id then m.score_a-m.score_b else m.score_b-m.score_a end)),0) diff,
    coalesce(sum((case when new.score_rule='custom' and new.score_direction='lower' then -1 else 1 end)*(case when m.a=x.player_id then m.score_a else m.score_b end)),0) scored
    from public.entries x left join public.matches m on m.event_id=x.event_id and m.b is not null and m.status='done' and x.player_id in(m.a,m.b) where x.event_id=new.id and x.seed>0 group by x.player_id),
    podium as(select id,row_number() over(order by wins desc,diff desc,scored desc,id)::int place from st)
    select coalesce(jsonb_agg(jsonb_build_object('player_id',p.id,'place',p.place,'points',public.fh_event_podium_points(n,p.place)) order by p.place),'[]'),
     (select id from podium where place=1) into awards,first_id from podium p join public.profiles f on f.id=p.id where p.place<=3 and f.event_bot_event_id is null;
   new.champion:=first_id;
  end if;
  new.event_rank_awards:=coalesce(awards,'[]');
  if exists(select 1 from public.profiles where id=new.champion and event_bot_event_id=new.id) then new.champion:=null;end if;
  perform public.fh_event_bot_cleanup(new.id);
 end if;
 return new;
end$$;
drop trigger if exists fh_zz_event_points on public.events;
create trigger fh_zz_event_points before insert or update or delete on public.events for each row execute function public.fh_event_points_guard();
revoke all on function public.fh_event_bot_cleanup(uuid),public.fh_event_bot_scope(),public.fh_event_points_guard(),public.fh_event_podium_points(int,int) from public,anon,authenticated;
-- Server-side historical/season filtering; casual duel rows are unchanged.
create or replace view public.fh_season_games as
 select m.id game_id,e.sport,m.finished_at game_at,m.a player_a,m.b player_b,m.winner,'formal'::text source
 from public.matches m join public.events e on e.id=m.event_id
 where not exists(select 1 from public.profiles p where p.id in(m.a,m.b) and p.event_bot_event_id is not null) and (not e.event_points_v2 or m.forfeit_by is null) and m.status='done' and m.b is not null and m.winner in(m.a,m.b) and m.finished_at is not null and e.participant_mode='individual' and e.sport in('戰鬥陀螺','PLAKORO寶可骰')
 union all
 select d.room_id,'PLAKORO寶可骰',d.started_at,d.player_a,d.player_b,d.winner,'casual'
 from public.duel_rating_matches d where not exists(select 1 from public.fh_event_duels x where x.room_id=d.room_id);
revoke all on public.fh_season_games from public,anon,authenticated;
create or replace view public.fh_event_individual_totals as
with games as(select e.sport,e.event_points_v2,m.*,p.id player_id, m.winner=p.id won,
  abs(m.score_a::bigint-m.score_b) d,
  (case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end)*(case when m.a=p.id then m.score_a::bigint-m.score_b else m.score_b::bigint-m.score_a end) diff,
  (case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end)*(case when m.a=p.id then m.score_a else m.score_b end) scored
 from public.matches m join public.events e on e.id=m.event_id cross join lateral(values(m.a),(m.b)) p(id)
 where e.participant_mode='individual' and m.status='done' and m.b is not null and m.winner in(m.a,m.b)
 and not exists(select 1 from public.profiles f where f.id in(m.a,m.b) and f.event_bot_event_id is not null) and (not e.event_points_v2 or m.forfeit_by is null)),
 per_event as(select event_id,sport,player_id,sum(diff) diff,sum(scored) scored,
 case when event_points_v2 then greatest(0,2*count(*) filter(where won)-1)+sum(case when d=0 then 0 when won then 2*d-1 else -2*d end) else 3*count(*) filter(where won) end points
 from games group by event_id,sport,player_id,event_points_v2),
 all_points as(select sport,player_id,points,diff,scored from per_event
 union all select e.sport,(a->>'player_id')::uuid,(a->>'points')::bigint,0,0 from public.events e cross join lateral jsonb_array_elements(e.event_rank_awards) a where e.status='finished' and e.event_points_v2 and (a->>'points')::bigint<>0
 union all select sport,player_id,points,0,0 from public.fh_prize_ledger)
select sport,player_id,sum(points)::bigint points,sum(diff)::bigint diff,sum(scored)::bigint scored from all_points group by sport,player_id;
revoke all on public.fh_event_individual_totals from public,anon,authenticated;
create or replace function public.fh_profile_sports(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 if not exists(select 1 from public.profiles where id=p_player and event_bot_event_id is null) then raise exception '找不到玩家';end if;
 return (with sports(sport) as(values('戰鬥陀螺'::text),('PLAKORO寶可骰'::text)),
 g as(select sport,game_at,game_id,case when winner=p_player then 'win' when winner is null then 'draw' else 'loss' end outcome from public.fh_season_games where p_player in(player_a,player_b) and game_at<=now()),
 groups as(select *,count(*) filter(where outcome<>'win') over(partition by sport order by game_at,game_id rows unbounded preceding) grp from g),
 streaks as(select *,count(*) filter(where outcome='win') over(partition by sport,grp order by game_at,game_id rows unbounded preceding) streak from groups),
 agg as(select sport,count(*) games,count(*) filter(where outcome='win') wins,count(*) filter(where outcome='loss') losses,count(*) filter(where outcome='draw') draws,max(streak) best_streak,(array_agg(streak order by game_at desc,game_id desc))[1] current_streak from streaks group by sport),
 blade as(select player_id id,rank() over(order by points desc,diff desc,scored desc,player_id) pos,points from public.fh_event_individual_totals where sport='戰鬥陀螺'),
 out as(select s.sport,coalesce(a.games,0) games,coalesce(a.wins,0) wins,coalesce(a.losses,0) losses,coalesce(a.draws,0) draws,coalesce(a.best_streak,0) best_streak,coalesce(a.current_streak,0) current_streak,
 (select count(*) from public.events e where e.sport=s.sport and e.participant_mode='individual' and e.status='finished' and e.champion=p_player) champions,
 (select min(r.rank) from public.fh_season_results r join public.fh_seasons h on h.id=r.season_id where h.sport=s.sport and h.status='ended' and r.player_id=p_player) best_season_rank,
 (select max(r.peak_points) from public.fh_season_results r join public.fh_seasons h on h.id=r.season_id where h.sport=s.sport and h.status='ended' and r.player_id=p_player) best_season_points,
 case when s.sport='戰鬥陀螺' then (select jsonb_build_object('points',b.points,'rank',b.pos) from blade b where b.id=p_player) else (select jsonb_build_object('points',q.points,'rank',q.rank,'tier',q.tier,'peak_points',greatest(q.points,1000,(select max(l.points) from public.duel_rating_ledger l where l.player_id=p_player)),'peak_tier',public.duel_rating_tier(greatest(q.points,1000,(select max(l.points) from public.duel_rating_ledger l where l.player_id=p_player)))) from public.duel_rating_board q where q.player_id=p_player) end rating,
 (select jsonb_build_object('points',q.points,'rank',q.pos) from (select t.player_id,t.points,rank() over(order by t.points desc,t.diff desc,t.scored desc,t.player_id) pos from public.fh_event_individual_totals t where t.sport=s.sport) q where q.player_id=p_player) event_rating
 from sports s left join agg a using(sport))
 select jsonb_object_agg(sport,to_jsonb(out)-'sport') from out);
end$$;


create or replace function public.fh_player_finish_stats(p_player uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('spin',count(*) filter(where f.kind='spin'),'over',count(*) filter(where f.kind='over'),'burst',count(*) filter(where f.kind='burst'),'xtreme',count(*) filter(where f.kind='xtreme'),'matches',count(distinct f.match_id))
 from public.fh_referee_verified_finish f join public.matches m on m.id=f.match_id where f.player_id=p_player and f.participant_mode='individual' and not m.event_bot_match
$$;
commit;
