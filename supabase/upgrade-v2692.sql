-- V2.69.2: centralized revisioned scoring, no historical point rewrite.
begin;
create table if not exists public.fh_point_rule_versions(
 id bigint generated always as identity primary key, effective_at timestamptz not null default clock_timestamp(),
 actor uuid, rule jsonb not null
);
alter table public.fh_point_rule_versions enable row level security;
revoke all on public.fh_point_rule_versions from public,anon,authenticated;
create or replace function public.fh_point_defaults() returns jsonb language sql immutable set search_path='' as $$ select '{"win_first":1,"win_step":2,"margin_first":1,"margin_step":2,"loss_step":2,"podium":[[0,0,0],[10,7,3],[20,15,8],[30,25,15],[50,35,25]],"tiers":[0,25,50,100,200,400,800,1600],"duel_tiers":[0,1100,1200,1300,1450,1600,1800,2000],"team_tiers":[0,100,250,500,900,1500,2300,3500,5000],"duel_win":20,"duel_loss":20,"team_win":25,"team_loss":10,"team_win_xp":100,"team_loss_xp":40}'::jsonb $$;

insert into public.fh_point_rule_versions(effective_at,rule)
select '-infinity',public.fh_point_defaults() where not exists(select 1 from public.fh_point_rule_versions);
create or replace function public.fh_point_rule_at(p_at timestamptz default now()) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select rule from public.fh_point_rule_versions where effective_at<=p_at order by effective_at desc,id desc limit 1),public.fh_point_defaults()) $$;
create or replace function public.fh_point_settings() returns jsonb language sql stable security definer set search_path='' as $$
 select public.fh_point_rule_at(now()) $$;
create or replace function public.fh_point_admin() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 return jsonb_build_object('rule',public.fh_point_rule_at(clock_timestamp()),'versions',(select jsonb_agg(to_jsonb(v) order by id desc) from (select id,effective_at,actor,rule from public.fh_point_rule_versions order by id desc limit 20)v));
end $$;
create or replace function public.fh_point_save(p_rule jsonb,p_expected bigint) returns bigint language plpgsql security definer set search_path='' as $$
declare k text; n int; x jsonb; j int; last_t int:=-1; rid bigint;
begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 perform pg_advisory_xact_lock(69201);
 if (select max(id) from public.fh_point_rule_versions) is distinct from p_expected then raise exception '規則已由其他管理員更新，請重新載入';end if;
 if jsonb_typeof(p_rule) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_rule))<>(select count(*) from jsonb_object_keys(public.fh_point_defaults())) then raise exception '規則格式錯誤';end if;
 foreach k in array array['win_first','win_step','margin_first','margin_step','loss_step','duel_win','duel_loss','team_win','team_loss','team_win_xp','team_loss_xp'] loop
  if jsonb_typeof(p_rule->k) is distinct from 'number' or (p_rule->>k)!~'^[0-9]{1,5}$' or (p_rule->>k)::int>10000 then raise exception '積分數值無效：%',k;end if;
 end loop;
 if jsonb_typeof(p_rule->'podium') is distinct from 'array' or jsonb_array_length(p_rule->'podium')<>5 then raise exception '名次級距無效';end if;
 for x in select value from jsonb_array_elements(p_rule->'podium') loop
  if jsonb_typeof(x) is distinct from 'array' or jsonb_array_length(x)<>3 then raise exception '名次級距無效';end if;
  for j in 0..2 loop
   if jsonb_typeof(x->j) is distinct from 'number' or (x->>j)!~'^[0-9]{1,5}$' or (x->>j)::int>10000 then raise exception '名次獎分無效';end if;
  end loop;
  if (x->>0)::int<(x->>1)::int or (x->>1)::int<(x->>2)::int then raise exception '名次獎分須冠軍≥亞軍≥季軍';end if;
 end loop;
 foreach k in array array['tiers','duel_tiers','team_tiers'] loop
  last_t:=-1;
  if jsonb_typeof(p_rule->k) is distinct from 'array' or jsonb_array_length(p_rule->k)<>(case when k='team_tiers' then 9 else 8 end) then raise exception '段位門檻無效';end if;
  for j in 0..jsonb_array_length(p_rule->k)-1 loop
   x:=p_rule->k->j;
   if jsonb_typeof(x) is distinct from 'number' or (x#>>'{}')!~'^[0-9]{1,8}$' then raise exception '段位門檻無效';end if;
   n:=(x#>>'{}')::int;
   if (j=0 and n<>0) or n<=last_t then raise exception '青銅須為0，段位門檻須遞增';end if;last_t:=n;
  end loop;
 end loop;
 insert into public.fh_point_rule_versions(actor,rule) values(auth.uid(),p_rule) returning id into rid;return rid;
end $$;
alter table public.events add column if not exists event_point_rule jsonb;
alter table public.fh_team_battles add column if not exists point_rule jsonb;
create or replace function public.fh_point_snapshot() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_TABLE_NAME='events' then
  if TG_OP='INSERT' then new.event_point_rule:=case when new.status='running' then public.fh_point_rule_at(clock_timestamp()) else null end;
  elsif old.status='open' and new.status='running' then new.event_point_rule:=public.fh_point_rule_at(clock_timestamp());
  else new.event_point_rule:=old.event_point_rule;end if;
 else
  if TG_OP='INSERT' then new.point_rule:=case when new.status='running' then public.fh_point_rule_at(clock_timestamp()) else null end;
  elsif old.status<>'running' and new.status='running' then new.point_rule:=public.fh_point_rule_at(clock_timestamp());
  else new.point_rule:=old.point_rule;end if;
 end if;
 return new;
end $$;
drop trigger if exists fh_point_snapshot on public.events;
create trigger fh_point_snapshot before insert or update on public.events for each row execute function public.fh_point_snapshot();
drop trigger if exists fh_point_snapshot on public.fh_team_battles;
create trigger fh_point_snapshot before insert or update on public.fh_team_battles for each row execute function public.fh_point_snapshot();
create or replace function public.fh_event_rule_podium(n int,p int,r jsonb) returns int language sql immutable set search_path='' as $$
 select case when n between 1 and 128 and p between 1 and 3 then coalesce((coalesce(r,public.fh_point_defaults())->'podium'->(case when n<=8 then 0 when n<=16 then 1 when n<=32 then 2 when n<=64 then 3 else 4 end)->>(p-1))::int,0) else 0 end $$;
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
    select coalesce(jsonb_agg(jsonb_build_object('player_id',p.id,'place',p.place,'points',public.fh_event_rule_podium(n,p.place,new.event_point_rule)) order by p.place,p.id),'[]') into awards
    from podium p join public.profiles f on f.id=p.id where f.event_bot_event_id is null;
   end if;
  else
   with st as(select x.player_id id,count(m.id) filter(where m.winner=x.player_id) wins,
    coalesce(sum((case when new.score_rule='custom' and new.score_direction='lower' then -1 else 1 end)*(case when m.a=x.player_id then m.score_a-m.score_b else m.score_b-m.score_a end)),0) diff,
    coalesce(sum((case when new.score_rule='custom' and new.score_direction='lower' then -1 else 1 end)*(case when m.a=x.player_id then m.score_a else m.score_b end)),0) scored
    from public.entries x left join public.matches m on m.event_id=x.event_id and m.b is not null and m.status='done' and x.player_id in(m.a,m.b) where x.event_id=new.id and x.seed>0 group by x.player_id),
    podium as(select id,row_number() over(order by wins desc,diff desc,scored desc,id)::int place from st)
    select coalesce(jsonb_agg(jsonb_build_object('player_id',p.id,'place',p.place,'points',public.fh_event_rule_podium(n,p.place,new.event_point_rule)) order by p.place),'[]'),
     (select id from podium where place=1) into awards,first_id from podium p join public.profiles f on f.id=p.id where p.place<=3 and f.event_bot_event_id is null;
   new.champion:=first_id;
  end if;
  new.event_rank_awards:=coalesce(awards,'[]');
  if exists(select 1 from public.profiles where id=new.champion and event_bot_event_id=new.id) then new.champion:=null;end if;
  perform public.fh_event_bot_cleanup(new.id);
 end if;
 return new;
end$$;
create or replace view public.fh_event_individual_totals as
with games as(select e.sport,e.event_points_v2,coalesce(e.event_point_rule,public.fh_point_defaults()) point_rule,m.*,p.id player_id, m.winner=p.id won,
  abs(m.score_a::bigint-m.score_b) d,
  (case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end)*(case when m.a=p.id then m.score_a::bigint-m.score_b else m.score_b::bigint-m.score_a end) diff,
  (case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end)*(case when m.a=p.id then m.score_a else m.score_b end) scored
 from public.matches m join public.events e on e.id=m.event_id cross join lateral(values(m.a),(m.b)) p(id)
 where e.participant_mode='individual' and m.status='done' and m.b is not null and m.winner in(m.a,m.b)
 and not exists(select 1 from public.profiles f where f.id in(m.a,m.b) and f.event_bot_event_id is not null) and (not e.event_points_v2 or m.forfeit_by is null)),
 per_event as(select event_id,sport,player_id,sum(diff) diff,sum(scored) scored,
 case when event_points_v2 then case when count(*) filter(where won)>0 then (point_rule->>'win_first')::bigint+(count(*) filter(where won)-1)*(point_rule->>'win_step')::bigint else 0 end+sum(case when d=0 then 0 when won then (point_rule->>'margin_first')::bigint+(d-1)*(point_rule->>'margin_step')::bigint else -d*(point_rule->>'loss_step')::bigint end) else 3*count(*) filter(where won) end points
 from games group by event_id,sport,player_id,event_points_v2,point_rule),
 all_points as(select sport,player_id,points,diff,scored from per_event
 union all select e.sport,(a->>'player_id')::uuid,(a->>'points')::bigint,0,0 from public.events e cross join lateral jsonb_array_elements(e.event_rank_awards) a where e.status='finished' and e.event_points_v2 and (a->>'points')::bigint<>0
 union all select sport,player_id,points,0,0 from public.fh_prize_ledger)
select sport,player_id,sum(points)::bigint points,sum(diff)::bigint diff,sum(scored)::bigint scored from all_points group by sport,player_id;
revoke all on public.fh_event_individual_totals from public,anon,authenticated;
create or replace view public.fh_team_stats as
 with results as(select b.*,p.id team_id,b.winner=p.id won from public.fh_team_battles b cross join lateral(values(b.team_a),(b.team_b))p(id) where b.status='finished' and b.rated),
 totals as(select team_id,count(*) games,count(*) filter(where won) wins,count(*) filter(where not won) losses,
 sum(case when won then (coalesce(point_rule,public.fh_point_defaults())->>'team_win')::int else -(coalesce(point_rule,public.fh_point_defaults())->>'team_loss')::int end) points,sum(case when won then (coalesce(point_rule,public.fh_point_defaults())->>'team_win_xp')::int else (coalesce(point_rule,public.fh_point_defaults())->>'team_loss_xp')::int end) xp from results group by team_id)
 select t.id team_id,coalesce(x.games,0) games,coalesce(x.wins,0) wins,coalesce(x.losses,0) losses,coalesce(x.points,0) points,coalesce(x.xp,0) xp,
 least(50,1+floor(sqrt(coalesce(x.xp,0)/50.0)))::int level
 from public.teams t left join totals x on x.team_id=t.id;
revoke all on public.fh_team_stats from public,anon,authenticated;
create or replace view public.duel_rating_ledger as
with player_games as (
 select m.room_id,m.started_at,p.player_id,p.opponent,
 case when m.phase='draw' then 'draw' when m.winner=p.player_id then 'win' else 'loss' end result,
 case when m.phase='draw' then 0 when m.winner=p.player_id then (public.fh_point_rule_at(m.started_at)->>'duel_win')::int else -(public.fh_point_rule_at(m.started_at)->>'duel_loss')::int end raw_delta
 from public.duel_rating_matches m cross join lateral(values(m.player_a,m.player_b),(m.player_b,m.player_a)) p(player_id,opponent)
), running as (
 select *,1000+sum(raw_delta) over(partition by player_id order by started_at,room_id rows unbounded preceding) raw_points,
 row_number() over(partition by player_id order by started_at,room_id) game_no,
 count(*) filter(where result<>'win') over(partition by player_id order by started_at,room_id rows unbounded preceding) streak_group
 from player_games
), floored as (
 select *,raw_points-least(0,min(raw_points) over(partition by player_id order by started_at,room_id rows unbounded preceding)) points,
 sum(case when result='win' then 1 else 0 end) over(partition by player_id,streak_group order by started_at,room_id rows unbounded preceding) win_streak
 from running
), with_before as (
 select *,lag(points,1,1000::bigint) over(partition by player_id order by started_at,room_id) before_points from floored
)
select room_id,started_at,player_id,opponent,result,game_no,points,before_points,points-before_points delta,win_streak from with_before;
revoke all on public.duel_rating_ledger from public,anon,authenticated;

create or replace function public.duel_rating_tier(p_points bigint) returns text language sql stable security definer set search_path='' as $$
 select (array['bronze','silver','gold','platinum','diamond','master','grandmaster','legend'])[coalesce((select max(ord)::int from jsonb_array_elements_text(public.fh_point_rule_at(now())->'duel_tiers') with ordinality x(v,ord) where p_points>=v::bigint),1)] $$;
-- Public leaderboard appearance only. Never expose raw OAuth metadata or private inventory.
create or replace function public.fh_rank_appearance(p_players uuid[]) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(cardinality(p_players),0)>100 then raise exception '最多100名';end if;
 return coalesce((select jsonb_object_agg(p.id,jsonb_build_object('avatar',case when u.raw_user_meta_data->>'picture' ~ '^https://lh[0-9]+[.]googleusercontent[.]com/' then u.raw_user_meta_data->>'picture' else null end,'equipment',jsonb_strip_nulls(jsonb_build_object('avatar',q.eq->'avatar','frame',q.eq->'frame','title',q.eq->'title')))) from public.profiles p left join auth.users u on u.id=p.id cross join lateral(select public.fh_public_equipment(p.id) eq) q where p.id=any(p_players) and p.event_bot_event_id is null),'{}');
end $$;
revoke all on function public.fh_point_defaults(),public.fh_point_rule_at(timestamptz),public.fh_point_settings(),public.fh_point_admin(),public.fh_point_save(jsonb,bigint),public.fh_point_snapshot(),public.fh_event_rule_podium(int,int,jsonb),public.fh_rank_appearance(uuid[]) from public,anon,authenticated;
grant execute on function public.fh_point_settings(),public.fh_rank_appearance(uuid[]) to anon,authenticated;
grant execute on function public.fh_point_admin(),public.fh_point_save(jsonb,bigint) to authenticated;
commit;
