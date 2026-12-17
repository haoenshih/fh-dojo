-- V2.21: read-only settlement for the current battle revision, not a rating rule change.
begin;
create or replace function public.fh_duel_settlement(p_room uuid,p_revision integer) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('rated',l.room_id is not null,
 'result',case when b.phase='draw' then 'draw' when b.winner=auth.uid() then 'win' else 'loss' end,
 'before_points',l.before_points,'points',l.points,'delta',l.delta,
 'from_tier',case when l.room_id is not null then public.duel_rating_tier(l.before_points) end,
 'to_tier',case when l.room_id is not null then public.duel_rating_tier(l.points) end)
 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id
 left join public.duel_rating_ledger l on l.room_id=r.id and l.player_id=auth.uid()
 where r.id=p_room and auth.uid() in(r.player_a,r.player_b) and b.revision=p_revision
 and b.phase in('finished','draw') and not b.referee_paused
$$;
revoke all on function public.fh_duel_settlement(uuid,integer) from public,anon,authenticated;
grant execute on function public.fh_duel_settlement(uuid,integer) to authenticated;
commit;
