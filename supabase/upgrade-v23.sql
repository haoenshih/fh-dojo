-- FH V2.3: apply once after V2.2. No automatic charges or payment processor.
begin;
create table public.membership_plans(
 id uuid primary key default gen_random_uuid(),
 name text not null check(char_length(trim(name)) between 1 and 60),
 days integer not null check(days between 1 and 3660),
 price_ntd integer not null check(price_ntd between 1 and 1000000),
 active boolean not null default false,
 instructions text not null default '' check(char_length(instructions)<=500),
 created_at timestamptz not null default now()
);
create table public.membership_requests(
 id uuid primary key default gen_random_uuid(),
 player_id uuid not null references public.profiles(id) on delete cascade,
 plan_id uuid not null references public.membership_plans(id),
 plan_name text not null, plan_days integer not null, price_ntd integer not null, instructions text not null default '',
 status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz, reviewed_by uuid, review_note text,
 previous_until timestamptz, granted_until timestamptz
);
create unique index fh_one_pending_membership on public.membership_requests(player_id) where status='pending';
create index fh_member_requests_player on public.membership_requests(player_id,created_at desc);
create index fh_member_requests_status on public.membership_requests(status,created_at);
create table public.membership_audit(
 id bigint generated always as identity primary key,
 player_id uuid, actor_id uuid,
 old_until timestamptz,new_until timestamptz,
 at timestamptz not null default now()
);
create index fh_membership_audit_player on public.membership_audit(player_id,at desc,id desc);
alter table public.membership_plans enable row level security;
alter table public.membership_requests enable row level security;
alter table public.membership_audit enable row level security;
revoke all on public.membership_plans,public.membership_requests,public.membership_audit from anon,authenticated;
grant select on public.membership_plans to anon,authenticated;
grant insert(name,days,price_ntd,active,instructions),update(name,days,price_ntd,active,instructions) on public.membership_plans to authenticated;
grant select on public.membership_requests,public.membership_audit to authenticated;
create policy fh_plans_read on public.membership_plans for select using(active or public.is_owner());
create policy fh_plans_owner_insert on public.membership_plans for insert to authenticated with check(public.is_owner());
create policy fh_plans_owner_update on public.membership_plans for update to authenticated using(public.is_owner()) with check(public.is_owner());
create policy fh_requests_read on public.membership_requests for select to authenticated using(player_id=auth.uid() or public.is_owner());
create policy fh_membership_audit_read on public.membership_audit for select to authenticated using(player_id=auth.uid() or public.is_owner());
create function public.fh_membership_audit_trigger() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.premium_until is not null then insert into public.membership_audit(player_id,actor_id,new_until) values(new.player_id,auth.uid(),new.premium_until);end if;
  return new;
 elsif tg_op='DELETE' then
  insert into public.membership_audit(player_id,actor_id,old_until) values(old.player_id,auth.uid(),old.premium_until);return old;
 elsif old.premium_until is distinct from new.premium_until then
  insert into public.membership_audit(player_id,actor_id,old_until,new_until) values(new.player_id,auth.uid(),old.premium_until,new.premium_until);
 end if;return new;
end $$;
revoke execute on function public.fh_membership_audit_trigger() from public,anon,authenticated;
create trigger fh_membership_audit after insert or update or delete on public.memberships for each row execute function public.fh_membership_audit_trigger();

-- Keep V1/V2 manual administrative grants compatible; serialize updates per player.
create or replace function public.set_premium(p_player uuid,p_until timestamptz) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 perform 1 from public.profiles where id=p_player for update;
 if not found then raise exception '找不到會員';end if;
 if p_until is not null and not isfinite(p_until) then raise exception '無效到期時間';end if;
 insert into public.memberships(player_id,premium_until) values(p_player,p_until) on conflict(player_id) do update set premium_until=excluded.premium_until;
end $$;

create function public.request_membership(p_plan uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare plan public.membership_plans; req uuid;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 perform 1 from public.profiles where id=auth.uid() for update;
 if not found then raise exception '會員資料不存在';end if;
 select * into plan from public.membership_plans where id=p_plan and active for share;
 if not found then raise exception '方案未開放';end if;
 if exists(select 1 from public.membership_requests where player_id=auth.uid() and status='pending') then raise exception '已有待審核申請';end if;
 insert into public.membership_requests(player_id,plan_id,plan_name,plan_days,price_ntd,instructions) values(auth.uid(),plan.id,plan.name,plan.days,plan.price_ntd,plan.instructions) returning id into req;
 return req;
end $$;
create function public.cancel_membership_request(p_request uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請登入';end if;
 update public.membership_requests set status='cancelled',reviewed_at=now(),reviewed_by=auth.uid() where id=p_request and player_id=auth.uid() and status='pending';
 if not found then raise exception '申請不存在、非本人或已處理';end if;
end $$;
create function public.review_membership_request(p_request uuid,p_approve boolean,p_payment_confirmed boolean,p_note text default '') returns void language plpgsql security definer set search_path='' as $$
declare r public.membership_requests; previous timestamptz; granted timestamptz;
begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 if p_approve is null or char_length(coalesce(p_note,''))>300 then raise exception '審核資料不符';end if;
 if p_approve and p_payment_confirmed is distinct from true then raise exception '請先確認款項';end if;
 -- Lock player first, then pending row, matching request creation order.
 select * into r from public.membership_requests where id=p_request;
 if not found then raise exception '申請不存在';end if;
 perform 1 from public.profiles where id=r.player_id for update;
 if not found then raise exception '會員不存在';end if;
 select * into r from public.membership_requests where id=p_request for update;
 if not found or r.status<>'pending' then raise exception '申請已處理';end if;
 if p_approve then
  select premium_until into previous from public.memberships where player_id=r.player_id;
  granted=greatest(now(),coalesce(previous,now()))+make_interval(days=>r.plan_days);
  insert into public.memberships(player_id,premium_until) values(r.player_id,granted) on conflict(player_id) do update set premium_until=excluded.premium_until;
 end if;
 update public.membership_requests set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid(),review_note=left(coalesce(p_note,''),300),previous_until=previous,granted_until=granted where id=p_request;
end $$;
revoke execute on function public.request_membership(uuid),public.cancel_membership_request(uuid),public.review_membership_request(uuid,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.request_membership(uuid),public.cancel_membership_request(uuid),public.review_membership_request(uuid,boolean,boolean,text) to authenticated;
commit;
