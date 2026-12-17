-- V2.34.2: explicit permanent purge for archived dojos. Installation itself deletes nothing.
begin;
create table if not exists public.fh_dojo_purge_audit(
 id bigint generated always as identity primary key,
 store_id uuid not null, store_name text not null, region text,
 actor_id uuid not null, reason text not null, counts jsonb not null,
 deleted_at timestamptz not null default now()
);
alter table public.fh_dojo_purge_audit enable row level security;
revoke all on public.fh_dojo_purge_audit from public,anon,authenticated;
grant select on public.fh_dojo_purge_audit to authenticated;
drop policy if exists fh_dojo_purge_audit_owner on public.fh_dojo_purge_audit;
create policy fh_dojo_purge_audit_owner on public.fh_dojo_purge_audit for select to authenticated using(public.is_owner());

create or replace function public.fh_dojo_purge_preview(p_store uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d public.stores%rowtype; eids uuid[]; mids uuid[]; rids uuid[]; blocked text;
begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員可永久清除道館';end if;
 select * into d from public.stores where id=p_store;
 if not found or d.active is distinct from false then raise exception '道館不存在或尚未移除';end if;
 select coalesce(array_agg(id),'{}'::uuid[]) into eids from public.events where store_id=d.id;
 select coalesce(array_agg(id),'{}'::uuid[]) into mids from public.matches where event_id=any(eids);
 select coalesce(array_agg(room_id),'{}'::uuid[]) into rids from public.fh_event_duels where match_id=any(mids);
 if exists(select 1 from public.events where id=any(eids) and status in('open','running')) then
  blocked:='仍有未開始或進行中賽事';
 elsif exists(select 1 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id where r.review_store_id=d.id and r.review_accepted and r.status='started' and b.phase in('action','replace')) then
  blocked:='仍有進行中且由本館裁判的決鬥';
 elsif exists(select 1 from public.fh_season_games g join public.fh_seasons s on s.sport=g.sport and g.game_at>=s.starts_at and g.game_at<s.ends_at where g.source='formal' and g.game_id=any(mids) and s.status='ended')
 or exists(select 1 from public.fh_competition_final_ledger f where (f.source='formal' and f.game_id=any(mids)) or (f.source='casual' and f.game_id=any(rids)))
 or exists(select 1 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id join public.fh_seasons s on s.sport='PLAKORO寶可骰' and s.scope='both' and s.status='ended' and s.starts_at<((r.started_at at time zone 'Asia/Taipei')::date+1)::timestamp at time zone 'Asia/Taipei' and s.ends_at>((r.started_at at time zone 'Asia/Taipei')::date)::timestamp at time zone 'Asia/Taipei' where r.id=any(rids) and b.phase in('finished','draw')) then
  blocked:='含已結算賽季的成績，為保護歷史排名不可永久清除';
 end if;
 return jsonb_build_object('store_id',d.id,'name',d.name,'region',d.region,'blocked',blocked,
 'events',cardinality(eids),'matches',cardinality(mids),'official_rooms',cardinality(rids),
 'entries',(select count(*) from public.entries where event_id=any(eids)),
 'heats',(select count(*) from public.heats where event_id=any(eids)),
 'memberships',(select count(*) from public.fh_dojo_memberships where store_id=d.id),
 'requests',(select count(*) from public.fh_dojo_requests where store_id=d.id),
 'staff',(select count(*) from public.staff where store_id=d.id),
 'announcements',(select count(*) from public.fh_announcements where store_id=d.id),
 'review_rooms',(select count(*) from public.duel_rooms where review_store_id=d.id and not(id=any(rids))));
end$$;

create or replace function public.fh_purge_dojo(p_store uuid,p_confirm text,p_suffix text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d public.stores%rowtype; e record; counts jsonb; aid bigint;
begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員可永久清除道館';end if;
 -- Preserve the existing event deletion/season lock order.
 lock table public.fh_seasons in share row exclusive mode;
 perform 1 from public.fh_seasons order by id for update;
 select * into d from public.stores where id=p_store for update;
 if not found or d.active is distinct from false then raise exception '道館不存在或尚未移除';end if;
 if p_confirm is distinct from d.name or p_suffix is distinct from right(d.id::text,8) or p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
  raise exception '請輸入正確道館名稱、識別碼及原因';
 end if;
 perform 1 from public.events where store_id=d.id order by id for update;
 perform 1 from public.duel_rooms r where r.review_store_id=d.id or exists(
  select 1 from public.fh_event_duels x join public.matches m on m.id=x.match_id join public.events e2 on e2.id=m.event_id where x.room_id=r.id and e2.store_id=d.id
 ) order by r.id for update;
 counts:=public.fh_dojo_purge_preview(d.id);
 if counts->>'blocked' is not null then raise exception '%',counts->>'blocked';end if;
 -- Each formal event uses the existing protected deletion path; any failure rolls back the entire purge.
 for e in select id,name from public.events where store_id=d.id order by id loop
  perform public.fh_delete_event(e.id,e.name,btrim(p_reason));
 end loop;
 -- Keep independent rooms, HP, actions and results; remove only the archived dojo's referee link and audit.
 delete from public.duel_review_audit where store_id=d.id;
 update public.duel_rooms set review_store_id=null,review_requested_by=null,review_accepted=false where review_store_id=d.id;
 delete from public.fh_dojo_requests where store_id=d.id;
 delete from public.fh_dojo_memberships where store_id=d.id;
 -- FK cascades remove profiles, staff and announcements scoped to the dojo, not player accounts.
 delete from public.stores where id=d.id;
 insert into public.fh_dojo_purge_audit(store_id,store_name,region,actor_id,reason,counts)
 values(d.id,d.name,d.region,auth.uid(),btrim(p_reason),counts) returning id into aid;
 return counts||jsonb_build_object('audit_id',aid);
end$$;
revoke all on function public.fh_dojo_purge_preview(uuid),public.fh_purge_dojo(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.fh_dojo_purge_preview(uuid),public.fh_purge_dojo(uuid,text,text,text) to authenticated;
commit;
