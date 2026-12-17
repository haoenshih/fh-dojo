-- V2.16: deterministic duel-only rating ledger, automatically recomputed from accepted combat results.
begin;
create table if not exists public.duel_rating_config(
 singleton boolean primary key default true check(singleton),
 starts_at timestamptz not null default now()
);
insert into public.duel_rating_config(singleton) values(true) on conflict do nothing;
alter table public.duel_rating_config enable row level security;
revoke all on public.duel_rating_config from public,anon,authenticated;
-- No public grants to the source ledger; only the sanitized RPC below.
create or replace view public.duel_rating_matches as
with eligible as (
 select r.id room_id,r.started_at,r.player_a,r.player_b,b.winner,b.phase,
 row_number() over(partition by least(r.player_a,r.player_b),greatest(r.player_a,r.player_b),(r.started_at at time zone 'Asia/Taipei')::date
 order by r.started_at,r.id) pair_number
 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id
 cross join public.duel_rating_config cfg
 where r.started_at>=cfg.starts_at and b.phase in ('finished','draw') and not b.referee_paused
 and r.player_b is not null and (b.phase='draw' or b.winner in(r.player_a,r.player_b))
 and exists(select 1 from public.duel_battle_actions a where a.room_id=r.id and a.player_id=r.player_a and a.action='attack'
  and not exists(select 1 from public.duel_review_audit u where u.room_id=r.id and u.action='undo' and u.target_revision=a.revision))
 and exists(select 1 from public.duel_battle_actions a where a.room_id=r.id and a.player_id=r.player_b and a.action='attack'
  and not exists(select 1 from public.duel_review_audit u where u.room_id=r.id and u.action='undo' and u.target_revision=a.revision))
)
select room_id,started_at,player_a,player_b,winner,phase from eligible where pair_number<=3;
revoke all on public.duel_rating_matches from public,anon,authenticated;

create or replace function public.duel_rating_tier(p_points bigint) returns text
language sql immutable set search_path='' as $$
 select case when p_points>=2000 then 'legend' when p_points>=1800 then 'grandmaster' when p_points>=1600 then 'master'
 when p_points>=1450 then 'diamond' when p_points>=1300 then 'platinum' when p_points>=1200 then 'gold'
 when p_points>=1100 then 'silver' else 'bronze' end
$$;

-- Stable ordering uses start time then room id, including same timestamp ties.
-- Running minimum implements a true per-match zero floor without stored counters.
create or replace view public.duel_rating_ledger as
with player_games as (
 select m.room_id,m.started_at,p.player_id,p.opponent,
 case when m.phase='draw' then 'draw' when m.winner=p.player_id then 'win' else 'loss' end result,
 case when m.phase='draw' then 0 when m.winner=p.player_id then 20 else -20 end raw_delta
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
create or replace view public.duel_rating_board as
with totals as (
 select player_id,count(*) games,count(*) filter(where result='win') wins,count(*) filter(where result='loss') losses,
 count(*) filter(where result='draw') draws,max(win_streak) best_streak
 from public.duel_rating_ledger group by player_id
), final as (
 select distinct on(player_id) player_id,points,win_streak from public.duel_rating_ledger order by player_id,game_no desc
), ranked as (
 select t.*,f.points,f.win_streak current_streak,public.duel_rating_tier(f.points) tier,
 rank() over(order by f.points desc,t.wins desc,t.losses asc) rank
 from totals t join final f using(player_id)
)
select * from ranked;
revoke all on public.duel_rating_board from public,anon,authenticated;

create or replace function public.duel_ratings(p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare payload jsonb;who uuid:=auth.uid();
begin
 if p_offset is null or p_offset<0 or p_offset>10000 or p_offset%50<>0 then raise exception '無效頁碼';end if;
 select jsonb_build_object(
 'starts_at',(select starts_at from public.duel_rating_config),
 'total',(select count(*) from public.duel_rating_board),
 'leaderboard',coalesce((select jsonb_agg(x.item order by x.pos) from (
   select row_number() over(order by q.rank,q.player_id) pos,
   (to_jsonb(q)-'player_id')||jsonb_build_object('name',coalesce(p.display_name,'玩家'),'is_me',coalesce(q.player_id=who,false)) item
   from public.duel_rating_board q join public.profiles p on p.id=q.player_id order by q.rank,q.player_id offset p_offset limit 50
 )x),'[]'),
 'mine',case when who is null then null else coalesce((select to_jsonb(q)-'player_id' from public.duel_rating_board q where q.player_id=who),
   jsonb_build_object('rank',null,'points',1000,'tier','bronze','games',0,'wins',0,'losses',0,'draws',0,'current_streak',0,'best_streak',0)) end,
 'history',case when who is null then '[]'::jsonb else coalesce((select jsonb_agg(x.item order by x.game_no desc) from (
 select l.game_no,jsonb_build_object('started_at',l.started_at,'opponent',coalesce(p.display_name,'玩家'),'result',l.result,
 'before_points',l.before_points,'points',l.points,'delta',l.delta,'from_tier',public.duel_rating_tier(l.before_points),'to_tier',public.duel_rating_tier(l.points)) item
 from public.duel_rating_ledger l join public.profiles p on p.id=l.opponent where l.player_id=who order by l.game_no desc limit 30)x),'[]') end
 ) into payload;
 return payload;
end$$;
revoke all on function public.duel_rating_tier(bigint),public.duel_ratings(integer) from public,anon,authenticated;
grant execute on function public.duel_ratings(integer) to anon,authenticated;
commit;
