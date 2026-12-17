-- V2.27.2: remove dojo from active operation without deleting history; quick open event deletion.
begin;
create table if not exists public.fh_dojo_status_audit(
 id bigint generated always as identity primary key,store_id uuid not null,store_name text not null,
 actor_id uuid not null,active boolean not null,reason text not null,changed_at timestamptz not null default now()
);
alter table public.fh_dojo_status_audit enable row level security;
revoke all on public.fh_dojo_status_audit from public,anon,authenticated;
grant select on public.fh_dojo_status_audit to authenticated;
drop policy if exists fh_dojo_status_audit_owner on public.fh_dojo_status_audit;
create policy fh_dojo_status_audit_owner on public.fh_dojo_status_audit for select to authenticated using(public.is_owner());
-- Direct client edits must not bypass the status RPC.
revoke update on public.stores from authenticated;
grant update(name,region,address) on public.stores to authenticated;
drop policy if exists stores_create on public.stores;
create policy stores_create on public.stores for insert to authenticated with check(public.is_owner() and active is true);
-- Preserve the display name of historical finished events for all players.
drop policy if exists stores_read on public.stores;
create policy stores_read on public.stores for select using(active is true or public.can_score(id) or exists(select 1 from public.events e where e.store_id=stores.id and e.status='finished'));
-- For inactive stores the platform owner can still inspect history; staff cannot operate them.
create or replace function public.can_manage(s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.is_owner() or (exists(select 1 from public.stores where id=s and active is true) and exists(select 1 from public.staff where user_id=auth.uid() and store_id=s and role='manager'))
$$;
create or replace function public.can_score(s uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.can_manage(s) or (exists(select 1 from public.stores where id=s and active is true) and exists(select 1 from public.staff where user_id=auth.uid() and store_id=s and role='referee'))
$$;
-- Serialize new events with archival via a lock on the store row.
create or replace function public.fh_require_active_event_store() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status in ('open','running') then
  perform 1 from public.stores where id=new.store_id and active is true for share;
  if not found then raise exception '道館已移除，無法建立或開始賽事';end if;
 end if;
 return new;
end$$;
drop trigger if exists fh_require_active_event_store on public.events;
create trigger fh_require_active_event_store before insert or update of store_id,status on public.events for each row execute function public.fh_require_active_event_store();
-- No new review assignments or consent to an archived dojo. Historical review rooms stay intact.
create or replace function public.fh_require_active_review_store() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.review_store_id is not null then
  if tg_op='INSERT' or new.review_store_id is distinct from old.review_store_id or (new.review_accepted and not old.review_accepted) then
   perform 1 from public.stores where id=new.review_store_id and active is true for share;
   if not found then raise exception '道館已移除，無法指派裁判';end if;
  end if;
 end if;
 return new;
end$$;
drop trigger if exists fh_require_active_review_store on public.duel_rooms;
create trigger fh_require_active_review_store before insert or update of review_store_id,review_accepted on public.duel_rooms for each row execute function public.fh_require_active_review_store();
create or replace function public.fh_set_dojo_active(p_store uuid,p_active boolean,p_confirm text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare d public.stores%rowtype;
begin
 if not public.is_owner() then raise exception '僅平台管理員可移除或恢復道館';end if;
 select * into d from public.stores where id=p_store for update;
 if not found then raise exception '道館不存在';end if;
 if p_active is null or p_confirm is distinct from d.name or p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception '請輸入正確道館名稱與原因';end if;
 if d.active is not distinct from p_active then return;end if;
 if not p_active then
  if exists(select 1 from public.events e where e.store_id=d.id and e.status in('open','running')) then raise exception '仍有未開始或進行中賽事，請先移除未開始賽事或完成進行中賽事';end if;
  if exists(select 1 from public.duel_rooms r left join public.duel_battles b on b.room_id=r.id where r.review_store_id=d.id and r.review_accepted and r.status='started' and b.phase in('action','replace')) then raise exception '仍有進行中且由本館裁判的決鬥，請先完成或關閉';end if;
 end if;
 update public.stores set active=p_active where id=d.id;
 insert into public.fh_dojo_status_audit(store_id,store_name,actor_id,active,reason) values(d.id,d.name,auth.uid(),p_active,btrim(p_reason));
end$$;
create or replace function public.fh_delete_open_event(p_event uuid,p_confirm text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.events%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.events x where x.id=p_event and public.can_manage(x.store_id)) then raise exception '無權限或賽事不存在';end if;
 -- Same lock order as fh_delete_event, preventing a concurrent start from bypassing open-only check.
 lock table public.fh_seasons in share row exclusive mode;
 perform 1 from public.fh_seasons order by id for update;
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) then raise exception '無權限或賽事不存在';end if;
 if e.status<>'open' then raise exception '此賽事已開始，請重新整理';end if;
 return public.fh_delete_event(p_event,p_confirm,p_reason);
end$$;
revoke all on function public.fh_require_active_event_store(),public.fh_require_active_review_store(),public.fh_set_dojo_active(uuid,boolean,text,text),public.fh_delete_open_event(uuid,text,text) from public,anon,authenticated;
grant execute on function public.fh_set_dojo_active(uuid,boolean,text,text),public.fh_delete_open_event(uuid,text,text) to authenticated;
commit;
