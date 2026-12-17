-- FH V2.2: run once after V2.0. Existing event, member, staff, and scoring rows remain intact.
begin;
-- Existing owner-only write policy is unchanged for compatibility with the V2.1 site.
-- Managers can read assignments only for stores they manage; referees only see their own.
create policy staff_manager_read on public.staff for select to authenticated
 using(store_id is not null and public.can_manage(store_id));

create table public.staff_audit(
 id bigint generated always as identity primary key,
 store_id uuid, player_id uuid, actor_id uuid,
 old_role text, new_role text,
 at timestamptz not null default now()
);
create index staff_audit_store_at on public.staff_audit(store_id,at desc,id desc);
alter table public.staff_audit enable row level security;
revoke all on public.staff_audit from anon,authenticated;
grant select on public.staff_audit to authenticated;
create policy staff_audit_managers_read on public.staff_audit for select to authenticated
 using(public.is_owner() or (store_id is not null and public.can_manage(store_id)));

-- Audit actual assignment mutations, including old UI owner writes and direct SQL administration.
create function public.fh_staff_audit_trigger() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   insert into public.staff_audit(store_id,player_id,actor_id,new_role) values(new.store_id,new.user_id,auth.uid(),new.role);
   return new;
 elsif tg_op='DELETE' then
   insert into public.staff_audit(store_id,player_id,actor_id,old_role) values(old.store_id,old.user_id,auth.uid(),old.role);
   return old;
 elsif new.store_id is distinct from old.store_id or new.user_id is distinct from old.user_id then
   insert into public.staff_audit(store_id,player_id,actor_id,old_role) values(old.store_id,old.user_id,auth.uid(),old.role);
   insert into public.staff_audit(store_id,player_id,actor_id,new_role) values(new.store_id,new.user_id,auth.uid(),new.role);
 elsif new.role is distinct from old.role then
   insert into public.staff_audit(store_id,player_id,actor_id,old_role,new_role) values(new.store_id,new.user_id,auth.uid(),old.role,new.role);
 end if;
 return new;
end $$;
revoke execute on function public.fh_staff_audit_trigger() from public,anon,authenticated;
create trigger fh_staff_audit after insert or update or delete on public.staff
 for each row execute function public.fh_staff_audit_trigger();

-- p_role NULL revokes an existing assignment; owner can manage manager/referee,
-- managers can only assign/revoke referees in their own stores. Never grant owner via this RPC.
create function public.set_store_staff(p_store uuid,p_player uuid,p_role text) returns void
 language plpgsql security definer set search_path='' as $$
declare is_admin boolean;
begin
 if auth.uid() is null or p_store is null or p_player is null then raise exception '請登入並選擇道館與玩家';end if;
 perform 1 from public.stores where id=p_store for update;
 if not found then raise exception '道館不存在';end if;
 is_admin:=public.is_owner();
 if not public.can_manage(p_store) then raise exception '無此道館管理權限';end if;
 if p_role is not null and p_role not in ('manager','referee') then raise exception '無效的角色';end if;
 if not is_admin and p_role is not null and p_role<>'referee' then raise exception '店家管理員僅可指派裁判';end if;
 if p_player=auth.uid() then raise exception '不得透過此功能修改自己的權限';end if;
 if p_role is not null and exists(select 1 from public.staff where user_id=p_player and role='owner') then raise exception '平台管理員不需指派道館角色';end if;
 if p_role is null then
   delete from public.staff where store_id=p_store and user_id=p_player and (is_admin or role='referee');
   if not found then raise exception '無此權限紀錄或無權撤銷';end if;
 else
   -- WHERE on conflict prevents a manager overwriting a concurrent existing manager assignment.
   insert into public.staff(user_id,store_id,role) values(p_player,p_store,p_role)
   on conflict(user_id,store_id) do update set role=excluded.role
   where is_admin or staff.role='referee';
   if not found then raise exception '不得變更店家管理員權限';end if;
 end if;
end $$;
revoke execute on function public.set_store_staff(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.set_store_staff(uuid,uuid,text) to authenticated;
commit;
