-- V2.14: read-only derived aggregates, no counters to drift after referee corrections.
begin;
create index if not exists duel_stats_room_started on public.duel_rooms(started_at desc);
create index if not exists duel_stats_final on public.duel_battles(room_id) where phase in ('finished','draw') and not referee_paused;
create index if not exists duel_stats_undo on public.duel_review_audit(room_id,target_revision) where action='undo';

-- Public aggregate only. Personal scope is always auth.uid(), never a caller-supplied player ID.
-- Period uses started_at; include only finished/draw, not paused, abandoned, or in-progress.
-- Roles, identities, room IDs, team slots and raw action records are never returned.
create or replace function public.duel_stats(p_days integer default 30,p_personal boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if p_days is null or p_days not in(0,30,90) or p_personal is null then raise exception '統計期間或範圍無效';end if;
 if p_personal and auth.uid() is null then raise exception '個人統計需要登入';end if;
 with
 eligible as materialized (
  select r.id,r.started_at,r.ban_enabled,b.phase,b.winner
  from public.duel_rooms r join public.duel_battles b on b.room_id=r.id
  where b.phase in('finished','draw') and not b.referee_paused and r.started_at is not null
  and (p_days=0 or r.started_at>=now()-p_days*interval '1 day')
  and (not p_personal or auth.uid() in(r.player_a,r.player_b))
 ),
 rosters as materialized (
  select e.id room_id,e.started_at,e.winner,e.phase,s.player_id,s.starter,s.roster
  from eligible e join public.duel_room_rosters s on s.room_id=e.id
  where not p_personal or s.player_id=auth.uid()
 ),
 valid_actions as materialized (
  select a.room_id,a.player_id,a.action,a.detail,a.created_at,a.revision
  from public.duel_battle_actions a join rosters r on r.room_id=a.room_id and r.player_id=a.player_id
  where a.action in('attack','swap','forced_swap')
  and not exists(select 1 from public.duel_review_audit x where x.room_id=a.room_id and x.action='undo' and x.target_revision=a.revision)
 ),
 picks as materialized (
  select r.room_id,r.player_id,r.started_at,r.winner,r.phase,r.starter,(q.ord-1)::int slot,
    q.c->>'character_id' character_id,q.c->>'name' name,public.duel_ban_name(q.c->>'name') name_key,
    q.c->>'code' code,q.c->'skills' skills
  from rosters r cross join lateral jsonb_array_elements(r.roster) with ordinality q(c,ord)
 ),
 appearances as materialized (
  select room_id,player_id,starter slot from rosters
  union
  select room_id,player_id,(detail->>'slot')::int from valid_actions
  where action in('swap','forced_swap') and detail->>'slot' in('0','1','2')
 ),
 char_counts as (
  select p.name_key,(array_agg(p.name order by p.started_at desc,p.room_id desc,p.character_id))[1] name,
   count(*) selected,count(a.slot) appeared,
   count(*) filter(where a.slot is not null and p.winner=p.player_id) wins,
   count(*) filter(where a.slot is not null and p.phase='finished' and p.winner<>p.player_id) losses,
   count(*) filter(where a.slot is not null and p.phase='draw') draws
  from picks p left join appearances a on a.room_id=p.room_id and a.player_id=p.player_id and a.slot=p.slot
  group by p.name_key
 ),
 ban_counts as (
  select b.normalized_name name_key,(array_agg(b.character_name order by b.locked_at desc,b.character_id))[1] name,
   count(distinct b.room_id) bans
  from public.duel_room_bans b join eligible e on e.id=b.room_id
  where e.ban_enabled and (not p_personal or b.player_id=auth.uid())
  group by b.normalized_name
 ),
 characters as (
  select coalesce(c.name_key,b.name_key) name_key,coalesce(c.name,b.name) name,
   coalesce(c.selected,0) selected,coalesce(c.appeared,0) appeared,coalesce(c.wins,0) wins,
   coalesce(c.losses,0) losses,coalesce(c.draws,0) draws,coalesce(b.bans,0) bans
  from char_counts c full join ban_counts b using(name_key)
 ),
 -- Use the frozen character/skill data, not the editable current catalog.
 skill_actions as (
  select p.character_id,p.name character_name,p.code character_code,s.k->>'id' skill_id,s.k->>'name' skill_name,
   a.created_at,a.room_id,a.revision,a.detail
  from valid_actions a join picks p on p.room_id=a.room_id and p.player_id=a.player_id and p.name=a.detail->>'character'
  cross join lateral jsonb_array_elements(p.skills) s(k)
  where a.action='attack' and s.k->>'id'=a.detail->>'skill_id'
   and jsonb_typeof(a.detail->'success')='boolean'
 ),
 skills as (
  select character_id,skill_id,(array_agg(character_name order by created_at desc,room_id desc,revision desc))[1] character_name,
   (array_agg(character_code order by created_at desc,room_id desc,revision desc))[1] character_code,
   (array_agg(skill_name order by created_at desc,room_id desc,revision desc))[1] skill_name,
   count(*) attempts,count(*) filter(where detail->>'success'='true') successes,
   count(*) filter(where detail->>'success'='true' and jsonb_typeof(detail->'dice')='boolean') dice_attempts,
   count(*) filter(where detail->>'success'='true' and detail->>'dice'='true') dice_successes
  from skill_actions group by character_id,skill_id
 ),
 teams_per_player as (
  select room_id,player_id,started_at,winner,phase,array_agg(name_key order by name_key) names_key,
   array_agg(name order by name_key) names
  from picks group by room_id,player_id,started_at,winner,phase
 ),
 combos as (
  select names_key,(array_agg(to_jsonb(names) order by started_at desc,room_id desc,player_id))[1] names,
    count(*) selections,count(*) filter(where winner=player_id) wins,
    count(*) filter(where phase='finished' and winner<>player_id) losses,count(*) filter(where phase='draw') draws
  from teams_per_player group by names_key
 ),
 char_rows as (select * from characters order by appeared desc,selected desc,bans desc,name_key limit 500),
 skill_rows as (select * from skills order by attempts desc,character_id,skill_id limit 500),
 combo_rows as (select * from combos order by selections desc,names_key limit 200)
 select jsonb_build_object(
  'days',p_days,'personal',p_personal,'generated_at',now(),
  'summary',jsonb_build_object('rooms',(select count(*) from eligible),'ban_rooms',(select count(*) from eligible where ban_enabled),
    'player_matches',(select count(*) from rosters),'wins',(select count(*) from rosters where winner=player_id),
    'losses',(select count(*) from rosters where phase='finished' and winner<>player_id),'draws',(select count(*) from rosters where phase='draw'),
    'attacks',(select coalesce(sum(attempts),0) from skills),'successes',(select coalesce(sum(successes),0) from skills),
    'dice_attempts',(select coalesce(sum(dice_attempts),0) from skills),'dice_successes',(select coalesce(sum(dice_successes),0) from skills)),
  'characters',coalesce((select jsonb_agg(to_jsonb(x) order by appeared desc,selected desc,bans desc,name_key) from char_rows x),'[]'),
  'skills',coalesce((select jsonb_agg(to_jsonb(x) order by attempts desc,character_id,skill_id) from skill_rows x),'[]'),
  'combos',coalesce((select jsonb_agg(to_jsonb(x) order by selections desc,names_key) from combo_rows x),'[]'),
  'totals',jsonb_build_object('characters',(select count(*) from characters),'skills',(select count(*) from skills),'combos',(select count(*) from combos))
 ) into result;
 return result;
end$$;
revoke all on function public.duel_stats(integer,boolean) from public,anon,authenticated;
grant execute on function public.duel_stats(integer,boolean) to anon,authenticated;
commit;
