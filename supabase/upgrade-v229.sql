-- V2.29: published single-elimination draw, versioned and immutable after start.
begin;
create table if not exists public.fh_event_draws (
 event_id uuid primary key references public.events(id) on delete cascade,
 slots uuid[] not null check(cardinality(slots) between 2 and 256),
 seeds uuid[] not null default '{}',
 revision integer not null check(revision>0),
 published_at timestamptz not null default now()
);
alter table public.fh_event_draws enable row level security;
revoke all on public.fh_event_draws from public,anon,authenticated;
grant select on public.fh_event_draws to anon,authenticated;
drop policy if exists fh_draw_read on public.fh_event_draws;
create policy fh_draw_read on public.fh_event_draws for select to anon,authenticated using(true);
-- Internal validation, invoked while holding the event row lock.
create or replace function public.fh_validate_draw(p_event uuid,p_slots uuid[],p_seeds uuid[]) returns void
language plpgsql security definer set search_path='' as $$
declare n int;begin
 select count(*) into n from public.entries where event_id=p_event and checked_in;
 if n<2 or n>256 or p_slots is null or cardinality(p_slots)<>n or array_position(p_slots,null) is not null
 or (select count(distinct x) from unnest(p_slots) x)<>n
 or exists(select 1 from unnest(p_slots) x where not exists(select 1 from public.entries e where e.event_id=p_event and e.checked_in and e.player_id=x))
 then raise exception '報到名單已變更或籤位重複，請重新抽籤';end if;
 if p_seeds is null or array_position(p_seeds,null) is not null or cardinality(p_seeds)>n
 or (select count(distinct x) from unnest(p_seeds) x)<>cardinality(p_seeds) or not p_seeds<@p_slots
 then raise exception '種子選手名單無效';end if;
end$$;
create or replace function public.fh_publish_draw(p_event uuid,p_slots uuid[],p_seeds uuid[],p_expected int) returns integer
language plpgsql security definer set search_path='' as $$
declare e public.events; v int;begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'open' or e.format<>'single' or e.participant_mode='multi' then raise exception '無權限或僅支援未開賽的單淘汰';end if;
 perform public.fh_validate_draw(p_event,p_slots,p_seeds);
 select revision into v from public.fh_event_draws where event_id=p_event;
 if p_expected is distinct from coalesce(v,0) then raise exception '籤表版本已更新，請重新讀取';end if;
 v:=coalesce(v,0)+1;
 insert into public.fh_event_draws(event_id,slots,seeds,revision,published_at) values(p_event,p_slots,p_seeds,v,clock_timestamp())
 on conflict(event_id) do update set slots=excluded.slots,seeds=excluded.seeds,revision=excluded.revision,published_at=excluded.published_at;
 return v;
end$$;
create or replace function public.fh_start_draw(p_event uuid,p_expected int) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events; d public.fh_event_draws; p jsonb;begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'open' or e.format<>'single' or e.participant_mode='multi' then raise exception '無權限或已開賽';end if;
 select * into d from public.fh_event_draws where event_id=p_event;
 if not found or d.revision is distinct from p_expected then raise exception '請先公開最新籤表';end if;
 perform public.fh_validate_draw(p_event,d.slots,d.seeds);
 if exists(select 1 from public.matches where event_id=p_event) then raise exception '賽事已有對戰';end if;
 update public.entries set seed=0 where event_id=p_event;
 update public.entries x set seed=s.n from unnest(d.slots) with ordinality as s(id,n) where x.event_id=p_event and x.player_id=s.id;
 update public.events set status='running' where id=p_event;
 select jsonb_agg(jsonb_build_object('a',d.slots[i],'b',d.slots[i+1],'group','淘汰賽') order by i) into p from generate_series(1,cardinality(d.slots),2) i;
 perform public.add_round(p_event,1,p);
end$$;
-- Prevent older clients from silently starting a published draw with different seeds.
create or replace function public.fh_draw_start_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare d public.fh_event_draws;begin
 if old.status='open' and new.status='running' then
   select * into d from public.fh_event_draws where event_id=new.id;
   if found then
     perform public.fh_validate_draw(new.id,d.slots,d.seeds);
     if (select array_agg(player_id order by seed) from public.entries where event_id=new.id and seed>0) is distinct from d.slots
     then raise exception '公開籤表已存在，請從抽籤管理確認開賽';end if;
   end if;
 end if;return new;
end$$;
drop trigger if exists fh_draw_start_guard on public.events;
create trigger fh_draw_start_guard before update of status on public.events for each row execute function public.fh_draw_start_guard();
revoke execute on function public.fh_draw_start_guard() from public,anon,authenticated;
revoke execute on function public.fh_validate_draw(uuid,uuid[],uuid[]),public.fh_publish_draw(uuid,uuid[],uuid[],int),public.fh_start_draw(uuid,int) from public,anon,authenticated;
grant execute on function public.fh_publish_draw(uuid,uuid[],uuid[],int),public.fh_start_draw(uuid,int) to authenticated;
do $$begin if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='fh_event_draws') then alter publication supabase_realtime add table public.fh_event_draws;end if;end$$;
commit;
