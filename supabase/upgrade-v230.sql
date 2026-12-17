-- V2.30: event check-in credentials (private), stable bibs, station calls and audited forfeits.
begin;
alter table public.events add column if not exists next_bib integer not null default 1;
alter table public.entries add column if not exists bib_no integer;
with ranked as(select event_id,player_id,row_number() over(partition by event_id order by case when seed>0 then seed else 2147483647 end,player_id) as n from public.entries)
update public.entries e set bib_no=r.n from ranked r where e.event_id=r.event_id and e.player_id=r.player_id and e.bib_no is null;
update public.events e set next_bib=greatest(e.next_bib,coalesce((select max(x.bib_no)+1 from public.entries x where x.event_id=e.id),1));
alter table public.entries alter column bib_no set not null;
create unique index if not exists fh_entry_bib on public.entries(event_id,bib_no);
create or replace function public.fh_assign_bib() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.events set next_bib=next_bib+1 where id=new.event_id returning next_bib-1 into new.bib_no;
 if not found then raise exception '賽事不存在';end if;return new;
end$$;
drop trigger if exists fh_assign_bib on public.entries;
create trigger fh_assign_bib before insert on public.entries for each row execute function public.fh_assign_bib();
create table if not exists public.fh_checkin_tokens(
 event_id uuid not null,player_id uuid not null,token text not null unique,expires_at timestamptz not null,
 primary key(event_id,player_id),foreign key(event_id,player_id) references public.entries(event_id,player_id) on delete cascade
);
alter table public.fh_checkin_tokens enable row level security;
revoke all on public.fh_checkin_tokens from public,anon,authenticated;
create or replace function public.fh_issue_checkin(p_event uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.events; x public.entries; c text; expiry timestamptz;begin
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'open' or auth.uid() is null then raise exception '賽事未開放報到';end if;
 select * into x from public.entries where event_id=p_event and player_id=auth.uid();
 if not found or x.checked_in then raise exception '未報名或已報到';end if;
 c:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));expiry:=now()+interval '10 minutes';
 insert into public.fh_checkin_tokens(event_id,player_id,token,expires_at) values(p_event,auth.uid(),c,expiry)
 on conflict(event_id,player_id) do update set token=excluded.token,expires_at=excluded.expires_at;
 return jsonb_build_object('code',c,'expires_at',expiry,'bib',x.bib_no);
end$$;
create or replace function public.fh_redeem_checkin(p_event uuid,p_code text) returns integer language plpgsql security definer set search_path='' as $$
declare e public.events; t public.fh_checkin_tokens; n integer;begin
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'open' or not public.can_manage(e.store_id) then raise exception '無權限或賽事已開賽';end if;
 select * into t from public.fh_checkin_tokens where event_id=p_event and token=upper(btrim(p_code)) for update;
 if not found or t.expires_at<=now() then raise exception '報到碼無效、已使用或逾期';end if;
 update public.entries set checked_in=true where event_id=p_event and player_id=t.player_id and not checked_in returning bib_no into n;
 if not found then raise exception '選手已報到或不存在';end if;
 delete from public.fh_checkin_tokens where event_id=p_event and player_id=t.player_id;
 return n;
end$$;
-- Manual check-in or cancellation also invalidates outstanding tokens.
create or replace function public.fh_invalidate_checkin() returns trigger language plpgsql security definer set search_path='' as $$
begin if new.checked_in is distinct from old.checked_in then delete from public.fh_checkin_tokens where event_id=new.event_id and player_id=new.player_id;end if;return new;end$$;
drop trigger if exists fh_invalidate_checkin on public.entries;
create trigger fh_invalidate_checkin after update of checked_in on public.entries for each row execute function public.fh_invalidate_checkin();
create table if not exists public.fh_station_calls(
 event_id uuid not null references public.events(id) on delete cascade,
 station integer not null check(station between 1 and 16),
 match_id uuid references public.matches(id) on delete cascade,
 heat_id uuid references public.heats(id) on delete cascade,
 state text not null check(state in('called','playing')),
 call_id uuid not null default gen_random_uuid(),called_at timestamptz not null default now(),
 primary key(event_id,station),check((match_id is null)<>(heat_id is null))
);
alter table public.fh_station_calls enable row level security;
revoke all on public.fh_station_calls from public,anon,authenticated;
grant select on public.fh_station_calls to anon,authenticated;
drop policy if exists fh_calls_read on public.fh_station_calls;
create policy fh_calls_read on public.fh_station_calls for select to anon,authenticated using(true);
create or replace function public.fh_station_action(p_event uuid,p_station int,p_row uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare e public.events; first_id uuid; c public.fh_station_calls;begin
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'running' or not public.can_score(e.store_id) or p_station is null or p_station<1 or p_station>e.stations or p_action is null or p_action not in('call','playing','reset') then raise exception '無權限或場地狀態無效';end if;
 if e.participant_mode='multi' then select id into first_id from public.heats where event_id=p_event and station=p_station and status='pending' order by round,position limit 1;
 else select id into first_id from public.matches where event_id=p_event and station=p_station and status='pending' order by round,position limit 1;end if;
 if first_id is null or first_id is distinct from p_row then raise exception '場地首場已變更，請重新整理';end if;
 if p_action='reset' then delete from public.fh_station_calls where event_id=p_event and station=p_station;return;end if;
 if p_action='playing' then
  select * into c from public.fh_station_calls where event_id=p_event and station=p_station;
  if not found or coalesce(c.match_id,c.heat_id) is distinct from p_row or c.state<>'called' then raise exception '請先叫號';end if;
  update public.fh_station_calls set state='playing' where event_id=p_event and station=p_station;return;
 end if;
 insert into public.fh_station_calls(event_id,station,match_id,heat_id,state) values(p_event,p_station,case when e.participant_mode<>'multi' then p_row end,case when e.participant_mode='multi' then p_row end,'called')
 on conflict(event_id,station) do update set match_id=excluded.match_id,heat_id=excluded.heat_id,state='called',call_id=gen_random_uuid(),called_at=now();
end$$;
-- Only the result flag is public; the reason/operator are private audit data.
alter table public.matches add column if not exists forfeit_by uuid;
create table if not exists public.fh_forfeit_audit(
 match_id uuid primary key references public.matches(id) on delete cascade,player_id uuid not null,actor uuid not null,reason text not null check(length(btrim(reason)) between 1 and 500),at timestamptz not null default now()
);
alter table public.fh_forfeit_audit enable row level security;
revoke all on public.fh_forfeit_audit from public,anon,authenticated;
create or replace function public.fh_forfeit_match(p_match uuid,p_player uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare m public.matches; e public.events;begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;
 select * into m from public.matches where id=p_match for update;
 if not found or not public.can_score(e.store_id) or e.status<>'running' or m.status<>'pending' or m.b is null or p_player is null or p_player not in(m.a,m.b) or p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception '無權限、場次已結束或棄權資料無效';end if;
 if exists(select 1 from public.matches where event_id=m.event_id and station=m.station and status='pending' and (round,position)<(m.round,m.position)) then raise exception '只能處理目前場地首場';end if;
 if exists(select 1 from public.fh_event_duels where match_id=p_match and active) then raise exception '已有正式決鬥房間，請使用原裁判決鬥流程';end if;
 insert into public.fh_forfeit_audit(match_id,player_id,actor,reason) values(p_match,p_player,auth.uid(),btrim(p_reason));
 update public.matches set status='done',winner=case when p_player=m.a then m.b else m.a end,forfeit_by=p_player,finished_at=now() where id=p_match;
 insert into public.score_audit(match_id,operator,score_a,score_b) values(p_match,auth.uid(),m.score_a,m.score_b);
end$$;
-- Remove stale calls when a match/heat is completed; previous UI cannot move to the wrong row.
create or replace function public.fh_clear_completed_call() returns trigger language plpgsql security definer set search_path='' as $$
begin if new.status='done' then
 if TG_TABLE_NAME='matches' then delete from public.fh_station_calls where match_id=new.id;
 else delete from public.fh_station_calls where heat_id=new.id;end if;
 end if;return new;end$$;
drop trigger if exists fh_clear_match_call on public.matches;
create trigger fh_clear_match_call after update of status on public.matches for each row execute function public.fh_clear_completed_call();
drop trigger if exists fh_clear_heat_call on public.heats;
create trigger fh_clear_heat_call after update of status on public.heats for each row execute function public.fh_clear_completed_call();
revoke execute on function public.fh_assign_bib(),public.fh_invalidate_checkin(),public.fh_clear_completed_call(),public.fh_issue_checkin(uuid),public.fh_redeem_checkin(uuid,text),public.fh_station_action(uuid,int,uuid,text),public.fh_forfeit_match(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.fh_issue_checkin(uuid),public.fh_redeem_checkin(uuid,text),public.fh_station_action(uuid,int,uuid,text),public.fh_forfeit_match(uuid,uuid,text) to authenticated;
do $$begin if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='fh_station_calls') then alter publication supabase_realtime add table public.fh_station_calls;end if;end$$;
commit;
