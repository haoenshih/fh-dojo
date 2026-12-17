-- V2.25: additive personal customization, independent sport statistics and historical podiums.
begin;
alter table public.fh_rewards drop constraint if exists fh_rewards_kind_check;
alter table public.fh_rewards add constraint fh_rewards_kind_check check(kind in('badge','avatar','frame','title','background'));
alter table public.fh_equipped_rewards drop constraint if exists fh_equipped_rewards_kind_check;
alter table public.fh_equipped_rewards add constraint fh_equipped_rewards_kind_check check(kind in('badge','avatar','frame','title','background'));
alter table public.fh_rewards add column if not exists effect text not null default 'auto' check(effect in('auto','none','spark','ice','fire','lightning','gold','rainbow'));
alter table public.fh_rewards add column if not exists palette text not null default 'auto' check(palette in('auto','ocean','ember','violet','gold','mint','rose'));
grant update(effect,palette) on public.fh_rewards to authenticated;
alter table public.fh_seasons add column if not exists show_hall boolean not null default true;
grant update(show_hall) on public.fh_seasons to authenticated;
drop policy if exists fh_owner_hall_update on public.fh_seasons;
create policy fh_owner_hall_update on public.fh_seasons for update to authenticated using(public.is_owner()) with check(public.is_owner());
-- Existing achievements are not replayed as new on upgrade. New awards stay unseen until dismissed.
alter table public.fh_achievement_awards add column if not exists seen boolean not null default true;
alter table public.fh_achievement_awards alter column seen set default false;
create table if not exists public.fh_featured_badges(
 player_id uuid primary key references public.profiles(id),reward_ids uuid[] not null default '{}' check(cardinality(reward_ids)<=4)
);
alter table public.fh_featured_badges enable row level security;
revoke all on public.fh_featured_badges from public,anon,authenticated;
create or replace function public.fh_set_featured(p_rewards uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid();
begin
 if who is null or p_rewards is null or cardinality(p_rewards)>4 or cardinality(p_rewards)<>(select count(distinct x) from unnest(p_rewards)x) then raise exception '最多選擇四個不同徽章';end if;
 if exists(select 1 from unnest(p_rewards) x where not exists(select 1 from public.fh_rewards r where r.id=x and r.kind='badge' and public.fh_reward_owned(who,r.id))) then raise exception '只能展示已解鎖徽章';end if;
 insert into public.fh_featured_badges(player_id,reward_ids) values(who,p_rewards) on conflict(player_id) do update set reward_ids=excluded.reward_ids;
end$$;
create or replace function public.fh_equip_reward(p_kind text,p_reward uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_kind is null or p_kind not in('badge','avatar','frame','title','background') then raise exception '無效裝備類型';end if;
 if p_reward is null then delete from public.fh_equipped_rewards where player_id=auth.uid() and kind=p_kind;return;end if;
 if not exists(select 1 from public.fh_rewards where id=p_reward and kind=p_kind) or not public.fh_reward_owned(auth.uid(),p_reward) then raise exception '尚未解鎖此獎勵';end if;
 insert into public.fh_equipped_rewards(player_id,kind,reward_id) values(auth.uid(),p_kind,p_reward) on conflict(player_id,kind) do update set reward_id=excluded.reward_id;
end$$;
create or replace function public.fh_public_equipment(p_player uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_object_agg(q.kind,to_jsonb(r)) from public.fh_equipped_rewards q join public.fh_rewards r on r.id=q.reward_id where q.player_id=p_player and public.fh_reward_owned(p_player,q.reward_id)),'{}') ||
 case when exists(select 1 from public.fh_featured_badges f where f.player_id=p_player) then jsonb_build_object('featured',coalesce((select jsonb_agg(to_jsonb(r) order by x.ord) from public.fh_featured_badges f cross join lateral unnest(f.reward_ids) with ordinality x(id,ord) join public.fh_rewards r on r.id=x.id where f.player_id=p_player and r.kind='badge' and public.fh_reward_owned(p_player,r.id)),'[]')) else '{}'::jsonb end
$$;
create or replace function public.fh_unseen_unlocks() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 perform public.fh_refresh_achievements();
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.earned_at,x.id) from(
 select a.id,a.name,a.description,w.earned_at,(select coalesce(jsonb_agg(to_jsonb(r) order by case r.rarity when 'limited' then 5 when 'legend' then 4 when 'epic' then 3 when 'rare' then 2 else 1 end desc,r.id),'[]') from public.fh_rewards r where r.id=any(w.reward_ids)) rewards
 from public.fh_achievement_awards w join public.fh_achievements a on a.id=w.achievement_id where w.player_id=auth.uid() and not w.seen and not w.revoked order by w.earned_at,a.id limit 20)x),'[]');
end$$;
create or replace function public.fh_ack_unlock(p_achievement uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 update public.fh_achievement_awards set seen=true where player_id=auth.uid() and achievement_id=p_achievement and not revoked;
end$$;
-- Competitive statistics derive only from valid games; formal linked rooms count once.
-- Win rate excludes draws, consistent with the existing rating page.
create or replace function public.fh_profile_sports(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 if not exists(select 1 from public.profiles where id=p_player) then raise exception '找不到玩家';end if;
 return (with sports(sport) as(values('戰鬥陀螺'::text),('PLAKORO寶可骰'::text)),
 g as(select sport,game_at,game_id,case when winner=p_player then 'win' when winner is null then 'draw' else 'loss' end outcome from public.fh_season_games where p_player in(player_a,player_b) and game_at<=now()),
 groups as(select *,count(*) filter(where outcome<>'win') over(partition by sport order by game_at,game_id rows unbounded preceding) grp from g),
 streaks as(select *,count(*) filter(where outcome='win') over(partition by sport,grp order by game_at,game_id rows unbounded preceding) streak from groups),
 agg as(select sport,count(*) games,count(*) filter(where outcome='win') wins,count(*) filter(where outcome='loss') losses,count(*) filter(where outcome='draw') draws,max(streak) best_streak,(array_agg(streak order by game_at desc,game_id desc))[1] current_streak from streaks group by sport),
 blade as(select p.id,rank() over(order by p.points desc,p.diff desc,p.scored desc,p.id) pos,p.points from(
 select pp.id,count(*) filter(where m.winner=pp.id)*3 points,sum(case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end * (case when m.a=pp.id then m.score_a-m.score_b else m.score_b-m.score_a end)) diff,
 sum(case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end * (case when m.a=pp.id then m.score_a else m.score_b end)) scored
 from public.matches m join public.events e on e.id=m.event_id cross join lateral(values(m.a),(m.b))pp(id) where e.sport='戰鬥陀螺' and e.participant_mode='individual' and m.status='done' and m.b is not null and m.winner in(m.a,m.b) group by pp.id)p),
 out as(select s.sport,coalesce(a.games,0) games,coalesce(a.wins,0) wins,coalesce(a.losses,0) losses,coalesce(a.draws,0) draws,coalesce(a.best_streak,0) best_streak,coalesce(a.current_streak,0) current_streak,
 (select count(*) from public.events e where e.sport=s.sport and e.participant_mode='individual' and e.status='finished' and e.champion=p_player) champions,
 (select min(r.rank) from public.fh_season_results r join public.fh_seasons h on h.id=r.season_id where h.sport=s.sport and h.status='ended' and r.player_id=p_player) best_season_rank,
 (select max(r.peak_points) from public.fh_season_results r join public.fh_seasons h on h.id=r.season_id where h.sport=s.sport and h.status='ended' and r.player_id=p_player) best_season_points,
 case when s.sport='戰鬥陀螺' then (select jsonb_build_object('points',b.points,'rank',b.pos) from blade b where b.id=p_player) else (select jsonb_build_object('points',q.points,'rank',q.rank,'tier',q.tier,'peak_points',greatest(1000,(select max(l.points) from public.duel_rating_ledger l where l.player_id=p_player)),'peak_tier',public.duel_rating_tier(greatest(1000,(select max(l.points) from public.duel_rating_ledger l where l.player_id=p_player)))) from public.duel_rating_board q where q.player_id=p_player) end rating
 from sports s left join agg a using(sport))
 select jsonb_object_agg(sport,to_jsonb(out)-'sport') from out);
end$$;
create or replace function public.fh_hall(p_season uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.fh_seasons where id=p_season and status='ended' and show_hall) then raise exception '名人堂尚未公開';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('rank',r.rank,'player_id',r.player_id,'name',p.display_name,'points',r.points,'wins',r.wins,'losses',r.losses,'draws',r.draws) order by r.rank,r.player_id) from public.fh_season_results r join public.profiles p on p.id=r.player_id where r.season_id=p_season and r.rank<=3),'[]');
end$$;
-- Titles are intentionally public only when equipped and still owned.
create or replace function public.fh_title_for(p_player uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(r) from public.fh_equipped_rewards q join public.fh_rewards r on r.id=q.reward_id where q.player_id=p_player and q.kind='title' and public.fh_reward_owned(p_player,r.id)
$$;
create or replace function public.fh_public_titles(p_players uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_players is null or cardinality(p_players)>100 then raise exception '最多查詢一百位玩家';end if;
 return coalesce((select jsonb_object_agg(id,t) from (select distinct x id,public.fh_title_for(x) t from unnest(p_players)x where x is not null)q where t is not null),'{}');
end$$;
revoke all on function public.fh_title_for(uuid),public.fh_public_titles(uuid[]) from public,anon,authenticated;
grant execute on function public.fh_public_titles(uuid[]) to anon,authenticated;
create or replace function public.fh_duel_rank_movement(p_limit integer default 10) returns jsonb
language sql stable security definer set search_path='' as $$
 with latest as (select room_id from public.duel_rating_matches order by started_at desc,room_id desc limit 1),
 prior_games as (select l.* from public.duel_rating_ledger l where l.room_id not in(select room_id from latest)),
 totals as (select player_id,count(*) filter(where result='win') wins,count(*) filter(where result='loss') losses from prior_games group by player_id),
 final as (select distinct on(player_id) player_id,points from prior_games order by player_id,game_no desc),
 prior as (select t.player_id,rank() over(order by f.points desc,t.wins desc,t.losses asc) pos from totals t join final f using(player_id)),
 rows as (select q.rank,q.points,p.display_name name,public.fh_title_for(q.player_id) title,q.tier,pr.pos previous_rank,case when pr.pos is null then null else pr.pos-q.rank end movement,q.player_id
 from public.duel_rating_board q join public.profiles p on p.id=q.player_id left join prior pr on pr.player_id=q.player_id order by q.rank,q.player_id limit greatest(1,least(coalesce(p_limit,10),100)))
 select coalesce(jsonb_agg(to_jsonb(rows)-'player_id' order by rank,player_id),'[]'::jsonb) from rows
$$;
revoke all on function public.fh_duel_rank_movement(integer) from public,anon,authenticated;
grant execute on function public.fh_duel_rank_movement(integer) to anon,authenticated;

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
   (to_jsonb(q)-'player_id')||jsonb_build_object('name',coalesce(p.display_name,'玩家'),'title',public.fh_title_for(q.player_id),'is_me',coalesce(q.player_id=who,false)) item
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
-- Starter profile customization rewards, no existing reward overwritten.
insert into public.fh_rewards(id,name,kind,rarity,emblem,effect,palette) values
 ('25000000-0000-4000-8000-000000000001','極寒冰晶','frame','rare','star','ice','ocean'),
 ('25000000-0000-4000-8000-000000000002','烈焰之環','frame','epic','flame','fire','ember'),
 ('25000000-0000-4000-8000-000000000003','雷霆領域','frame','legend','shield','lightning','violet'),
 ('25000000-0000-4000-8000-000000000004','星海競技場','background','rare','star','spark','ocean'),
 ('25000000-0000-4000-8000-000000000005','熾焰競技場','background','epic','flame','fire','ember'),
 ('25000000-0000-4000-8000-000000000006','不敗傳說','title','legend','crown','gold','gold')
on conflict(id) do nothing;
insert into public.fh_achievements(id,name,description,sport,metric,target,reward_ids) values
 ('25100000-0000-4000-8000-000000000001','旋風啟程','戰鬥陀螺完成首場有效對戰','戰鬥陀螺','games',1,array['25000000-0000-4000-8000-000000000001','25000000-0000-4000-8000-000000000004']::uuid[]),
 ('25100000-0000-4000-8000-000000000002','骰星啟程','寶可骰完成首場有效對戰','PLAKORO寶可骰','games',1,array['25000000-0000-4000-8000-000000000002','25000000-0000-4000-8000-000000000005']::uuid[]),
 ('25100000-0000-4000-8000-000000000003','旋風不敗','戰鬥陀螺連勝二十場','戰鬥陀螺','streak',20,array['25000000-0000-4000-8000-000000000003','25000000-0000-4000-8000-000000000006']::uuid[]),
 ('25100000-0000-4000-8000-000000000004','骰星不敗','寶可骰連勝二十場','PLAKORO寶可骰','streak',20,array['25000000-0000-4000-8000-000000000003','25000000-0000-4000-8000-000000000006']::uuid[])
on conflict(id) do nothing;
revoke all on function public.fh_set_featured(uuid[]),public.fh_unseen_unlocks(),public.fh_ack_unlock(uuid),public.fh_profile_sports(uuid),public.fh_hall(uuid) from public,anon,authenticated;
grant execute on function public.fh_set_featured(uuid[]),public.fh_unseen_unlocks(),public.fh_ack_unlock(uuid),public.fh_profile_sports(uuid) to authenticated;
grant execute on function public.fh_hall(uuid) to anon,authenticated;
commit;
