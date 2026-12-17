-- V2.27.1: atomic scoped event deletion. Never remove accounts, teams or standalone rooms.
begin;
create table if not exists public.fh_event_deletion_audit(
 id bigint generated always as identity primary key,
 event_id uuid not null, store_id uuid not null, event_name text not null,
 actor_id uuid not null, reason text not null,
 entries_count integer not null, matches_count integer not null, heats_count integer not null, rooms_count integer not null,
 deleted_at timestamptz not null default now()
);
alter table public.fh_event_deletion_audit enable row level security;
revoke all on public.fh_event_deletion_audit from public,anon,authenticated;
grant select on public.fh_event_deletion_audit to authenticated;
drop policy if exists fh_event_deletion_audit_read on public.fh_event_deletion_audit;
create policy fh_event_deletion_audit_read on public.fh_event_deletion_audit for select to authenticated using(public.can_manage(store_id));
create or replace function public.fh_delete_event(p_event uuid,p_confirm text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.events%rowtype; mids uuid[]; rids uuid[]; en int; mn int; hn int; rn int; aid bigint;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 -- Fail early for callers without access; repeat under lock below.
 if not exists(select 1 from public.events x where x.id=p_event and public.can_manage(x.store_id)) then raise exception '無權限或賽事不存在';end if;
 -- Serialize with season closing and season review, so frozen results cannot race deletion.
 lock table public.fh_seasons in share row exclusive mode;
 perform 1 from public.fh_seasons order by id for update;
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) then raise exception '無權限或賽事不存在';end if;
 if p_confirm is distinct from e.name then raise exception '確認名稱與賽事名稱不符';end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception '請填寫刪除原因（1–500 字）';end if;
 select coalesce(array_agg(m.id),'{}'::uuid[]) into mids from public.matches m where m.event_id=e.id;
 select coalesce(array_agg(d.room_id),'{}'::uuid[]) into rids from public.fh_event_duels d where d.match_id=any(mids);
 -- Existing action routines lock room before battle. This includes every superseded room.
 perform 1 from public.duel_rooms where id=any(rids) order by id for update;
 -- Frozen season ledger cannot be silently changed, including legacy seasons without per-game snapshots.
 if exists(select 1 from public.fh_season_games g join public.fh_seasons s on s.sport=g.sport and g.game_at>=s.starts_at and g.game_at<s.ends_at where g.source='formal' and g.game_id=any(mids) and s.status='ended')
 or exists(select 1 from public.fh_competition_final_ledger f where (f.source='formal' and f.game_id=any(mids)) or (f.source='casual' and f.game_id=any(rids)))
 -- Prior duel rating pair cap may also change eligibility of another room on the same Taiwan day.
 or exists(select 1 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id join public.fh_seasons s on s.sport='PLAKORO寶可骰' and s.scope='both' and s.status='ended' and s.starts_at<((r.started_at at time zone 'Asia/Taipei')::date+1)::timestamp at time zone 'Asia/Taipei' and s.ends_at>((r.started_at at time zone 'Asia/Taipei')::date)::timestamp at time zone 'Asia/Taipei' where r.id=any(rids) and b.phase in('finished','draw'))
 then raise exception '此賽事與已結算賽季有關，為保護歷史排名，暫不可永久刪除';end if;
 select count(*) into en from public.entries where event_id=e.id;
 select count(*) into hn from public.heats where event_id=e.id;
 mn:=cardinality(mids);rn:=cardinality(rids);
 -- Remove match-level review records, score audit, official association and its rooms (including HP/actions/BAN/spectator links).
 delete from public.fh_competition_reviews where source='formal' and game_id=any(mids);
 delete from public.fh_competition_audit where source='formal' and game_id=any(mids);
 delete from public.fh_competition_reviews where source='casual' and game_id=any(rids);
 delete from public.fh_competition_audit where source='casual' and game_id=any(rids);
 delete from public.score_audit where match_id=any(mids);
 delete from public.fh_event_duels where match_id=any(mids);
 delete from public.duel_rooms where id=any(rids);
 -- FK cascades remove matches, entries, event team snapshots and heat scores.
 delete from public.events where id=p_event;
 insert into public.fh_event_deletion_audit(event_id,store_id,event_name,actor_id,reason,entries_count,matches_count,heats_count,rooms_count)
 values(e.id,e.store_id,e.name,auth.uid(),btrim(p_reason),en,mn,hn,rn) returning id into aid;
 return jsonb_build_object('audit_id',aid,'entries',en,'matches',mn,'heats',hn,'rooms',rn);
end$$;
revoke all on function public.fh_delete_event(uuid,text,text) from public,anon,authenticated;
grant execute on function public.fh_delete_event(uuid,text,text) to authenticated;
commit;
