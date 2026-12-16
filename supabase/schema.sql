-- FH道館賽：請在新的 Supabase 專案 SQL Editor 執行一次。
begin;
create table public.profiles(id uuid primary key references auth.users on delete cascade, display_name text not null check(char_length(display_name) between 1 and 40), created_at timestamptz default now());
create table public.memberships(player_id uuid primary key references public.profiles on delete cascade,premium_until timestamptz);
create table public.stores(id uuid primary key default gen_random_uuid(), name text not null, region text not null, address text default '', active boolean default true);
create table public.staff(user_id uuid references public.profiles on delete cascade, store_id uuid references public.stores on delete cascade, role text not null check(role in ('owner','manager','referee')), id uuid primary key default gen_random_uuid(), check((role='owner')=(store_id is null)), unique(user_id,store_id));
create unique index one_owner_assignment on public.staff(user_id) where store_id is null;
create table public.events(id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores,name text not null,description text default '',starts_at timestamptz not null,format text not null check(format in ('single','double','round_robin','swiss')),capacity int not null check(capacity between 2 and 256),fee int not null default 0 check(fee>=0),stations int not null default 1 check(stations between 1 and 16),target_score int not null default 4 check(target_score between 1 and 99),swiss_rounds int not null default 4 check(swiss_rounds between 1 and 20),group_count int not null default 2 check(group_count between 1 and 32),premium_only boolean default false,revival_enabled boolean default false,status text not null default 'open' check(status in ('open','running','finished')),champion uuid references public.profiles, created_at timestamptz default now());
create table public.entries(event_id uuid references public.events on delete cascade,player_id uuid references public.profiles,checked_in boolean default false,seed int not null default 0,tickets int not null default 0 check(tickets>=0),revived_after_round int not null default 0,primary key(event_id,player_id));
create table public.matches(id uuid primary key default gen_random_uuid(),event_id uuid not null references public.events on delete cascade,round int not null check(round>0),position int not null,station int not null,group_name text not null default '',a uuid not null references public.profiles,b uuid references public.profiles,score_a int not null default 0 check(score_a>=0),score_b int not null default 0 check(score_b>=0),winner uuid references public.profiles,status text not null default 'pending' check(status in ('pending','done')),finished_at timestamptz,unique(event_id,round,position),check(a<>b),check(winner is null or winner=a or winner=b));
create table public.teams(id uuid primary key default gen_random_uuid(),name text not null unique check(char_length(name) between 1 and 40),owner_id uuid not null references public.profiles,description text default '');
create table public.team_requests(team_id uuid references public.teams on delete cascade,player_id uuid references public.profiles on delete cascade,status text not null default 'pending' check(status in ('pending','accepted','rejected')),primary key(team_id,player_id));
create table public.friends(sender uuid references public.profiles on delete cascade,receiver uuid references public.profiles on delete cascade,status text not null default 'pending' check(status in ('pending','accepted')),primary key(sender,receiver),check(sender<>receiver));
create unique index friend_pair on public.friends(least(sender,receiver),greatest(sender,receiver));
create table public.score_audit(id bigint generated always as identity primary key,match_id uuid references public.matches,operator uuid references public.profiles,score_a int,score_b int,at timestamptz default now());
create function public.create_profile() returns trigger language plpgsql security definer set search_path='' as $$ begin insert into public.profiles(id,display_name) values(new.id,left(coalesce(nullif(new.raw_user_meta_data->>'name',''),'玩家 '||left(new.id::text,6)),40));return new;end $$;
create trigger fh_new_user after insert on auth.users for each row execute function public.create_profile();
insert into public.profiles(id,display_name) select id,left(coalesce(nullif(raw_user_meta_data->>'name',''),'玩家 '||left(id::text,6)),40) from auth.users on conflict do nothing;
create function public.is_owner() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.staff where user_id=auth.uid() and role='owner')$$;
create function public.can_manage(s uuid) returns boolean language sql stable security definer set search_path='' as $$select public.is_owner() or exists(select 1 from public.staff where user_id=auth.uid() and store_id=s and role='manager')$$;
create function public.can_score(s uuid) returns boolean language sql stable security definer set search_path='' as $$select public.can_manage(s) or exists(select 1 from public.staff where user_id=auth.uid() and store_id=s and role='referee')$$;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
create policy memberships_read on public.memberships for select to authenticated using(player_id=auth.uid() or public.is_owner());
alter table public.stores enable row level security;
alter table public.staff enable row level security;
alter table public.events enable row level security;
alter table public.entries enable row level security;
alter table public.matches enable row level security;
alter table public.teams enable row level security;
alter table public.team_requests enable row level security;
alter table public.friends enable row level security;
alter table public.score_audit enable row level security;
create policy profiles_read on public.profiles for select using(true);
create policy profiles_edit on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy stores_read on public.stores for select using(active or public.can_score(id));
create policy stores_create on public.stores for insert to authenticated with check(public.is_owner());
create policy stores_edit on public.stores for update to authenticated using(public.can_manage(id)) with check(public.can_manage(id));
create policy staff_read on public.staff for select to authenticated using(user_id=auth.uid() or public.is_owner());
create policy staff_manage on public.staff for all to authenticated using(public.is_owner()) with check(public.is_owner());
create policy events_read on public.events for select using(true);
create policy events_create on public.events for insert to authenticated with check(public.can_manage(store_id) and status='open' and champion is null);
create policy entries_read on public.entries for select using(true);
create policy matches_read on public.matches for select using(true);
create policy teams_read on public.teams for select using(true);
create policy teams_create on public.teams for insert to authenticated with check(owner_id=auth.uid());
create policy teams_edit on public.teams for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy team_req_read on public.team_requests for select using(status='accepted' or player_id=auth.uid() or exists(select 1 from public.teams t where t.id=team_id and t.owner_id=auth.uid()));
create policy team_req_create on public.team_requests for insert to authenticated with check(player_id=auth.uid() and status='pending');
create policy team_req_edit on public.team_requests for update to authenticated using(exists(select 1 from public.teams t where t.id=team_id and t.owner_id=auth.uid())) with check(exists(select 1 from public.teams t where t.id=team_id and t.owner_id=auth.uid()));
create policy friends_read on public.friends for select to authenticated using(auth.uid() in (sender,receiver));
create policy friends_create on public.friends for insert to authenticated with check(sender=auth.uid() and status='pending');
create policy friends_accept on public.friends for update to authenticated using(receiver=auth.uid()) with check(receiver=auth.uid() and status='accepted');
create policy friends_delete on public.friends for delete to authenticated using(auth.uid() in(sender,receiver));
create policy audit_read on public.score_audit for select to authenticated using(exists(select 1 from public.matches m join public.events e on e.id=m.event_id where m.id=match_id and public.can_manage(e.store_id)));
-- Column-level grants prevent clients changing protected fields.
revoke all on public.memberships,public.profiles,public.stores,public.staff,public.events,public.entries,public.matches,public.teams,public.team_requests,public.friends,public.score_audit from anon,authenticated;
grant select on public.profiles,public.stores,public.events,public.entries,public.matches,public.teams,public.team_requests to anon,authenticated;
grant select on public.memberships,public.staff,public.friends,public.score_audit to authenticated;
grant update(display_name) on public.profiles to authenticated;
grant insert,update on public.stores to authenticated;
grant insert,delete,update on public.staff to authenticated;
grant insert on public.events to authenticated;
grant insert on public.teams,public.team_requests,public.friends to authenticated;
grant update(name,description) on public.teams to authenticated;
grant update(status) on public.team_requests,public.friends to authenticated;
grant delete on public.friends to authenticated;
create function public.register(p_event uuid) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;
begin
 if auth.uid() is null then raise exception '請登入';end if;
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'open' then raise exception '報名已截止';end if;
 if e.premium_only and not exists(select 1 from public.memberships where player_id=auth.uid() and premium_until>now()) then raise exception '此賽事限有效付費會員';end if;
 if (select count(*) from public.entries where event_id=p_event)>=e.capacity then raise exception '已額滿';end if;
 insert into public.entries(event_id,player_id) values(p_event,auth.uid());
end $$;
create function public.cancel_signup(p_event uuid) returns void language plpgsql security definer set search_path='' as $$begin perform 1 from public.events where id=p_event and status='open' for update;if not found then raise exception '已截止';end if;delete from public.entries where event_id=p_event and player_id=auth.uid();end$$;
create function public.checkin(p_event uuid,p_player uuid,p_checked boolean) returns void language plpgsql security definer set search_path='' as $$declare e public.events;begin select * into e from public.events where id=p_event for update;if not found or not public.can_manage(e.store_id) or e.status<>'open' then raise exception '無權限或已開賽';end if;update public.entries set checked_in=p_checked where event_id=p_event and player_id=p_player;end$$;
create function public.start_event(p_event uuid) returns void language plpgsql security definer set search_path='' as $$declare e public.events;begin select * into e from public.events where id=p_event for update;if not found or not public.can_manage(e.store_id) or e.status<>'open' then raise exception '無權限或狀態不符';end if;if (select count(*) from public.entries where event_id=p_event and checked_in)<2 then raise exception '至少兩位選手已報到';end if;if e.format='round_robin' and e.group_count>(select count(*)/2 from public.entries where event_id=p_event and checked_in) then raise exception '分組過多，每組至少需要兩人；請重新建立適當組數的賽事';end if;with s as(select player_id,row_number() over(order by random()) as n from public.entries where event_id=p_event and checked_in) update public.entries x set seed=s.n from s where x.player_id=s.player_id and x.event_id=p_event;update public.events set status='running' where id=p_event;end$$;
create function public.add_round(p_event uuid,p_round int,p_pairs jsonb) returns void language plpgsql security definer set search_path='' as $$
declare e public.events; x jsonb; a_id uuid; b_id uuid; used uuid[]:='{}'; pos int:=0;
begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'running' then raise exception '無權限或狀態不符';end if;
 if exists(select 1 from public.matches where event_id=p_event and status='pending') or p_round<>(select coalesce(max(round),0)+1 from public.matches where event_id=p_event) then raise exception '輪次已變更，請重新整理';end if;
 if jsonb_array_length(p_pairs)<1 or jsonb_array_length(p_pairs)>e.capacity then raise exception '無效配對';end if;
 for x in select * from jsonb_array_elements(p_pairs) loop
  a_id=(x->>'a')::uuid;b_id=(x->>'b')::uuid;
  if a_id is null or a_id=any(used) or b_id=any(used) or a_id=b_id or not exists(select 1 from public.entries where event_id=p_event and player_id=a_id and seed>0) or (b_id is not null and not exists(select 1 from public.entries where event_id=p_event and player_id=b_id and seed>0)) then raise exception '選手重複或不存在';end if;
  used=array_append(used,a_id);if b_id is not null then used=array_append(used,b_id);end if;
  pos=pos+1;
  insert into public.matches(event_id,round,position,station,group_name,a,b,winner,status,finished_at) values(p_event,p_round,pos,1+(pos-1)%e.stations,coalesce(x->>'group',''),a_id,b_id,case when b_id is null then a_id end,case when b_id is null then 'done' else 'pending' end,case when b_id is null then now() end);
 end loop;
end$$;
create function public.submit_score(p_match uuid,p_a int,p_b int) returns void language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;
begin
 select * into m from public.matches where id=p_match; if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;select * into m from public.matches where id=p_match for update;
 if not public.can_score(e.store_id) or e.status<>'running' or m.status<>'pending' or m.b is null then raise exception '無權限或比賽已完成';end if;
 if p_a is null or p_b is null or p_a<0 or p_b<0 or p_a=p_b or greatest(p_a,p_b)<e.target_score or least(p_a,p_b)>=e.target_score or greatest(p_a,p_b)>e.target_score+3 then raise exception '比分不符合勝分規則';end if;
 if exists(select 1 from public.matches where event_id=m.event_id and station=m.station and status='pending' and (round,position)<(m.round,m.position)) then raise exception '此場地仍有更早的比賽';end if;
 update public.matches set score_a=p_a,score_b=p_b,winner=case when p_a>p_b then m.a else m.b end,status='done',finished_at=now() where id=p_match;
 insert into public.score_audit(match_id,operator,score_a,score_b) values(p_match,auth.uid(),p_a,p_b);
end$$;
create function public.live_score(p_match uuid,p_a int,p_b int) returns void language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;
begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;select * into m from public.matches where id=p_match for update;
 if not public.can_score(e.store_id) or e.status<>'running' or m.status<>'pending' or m.b is null then raise exception '無權限或比賽已完成';end if;
 if p_a is null or p_b is null or p_a<0 or p_b<0 or p_a>e.target_score+3 or p_b>e.target_score+3 then raise exception '分數不合法';end if;
 if exists(select 1 from public.matches where event_id=m.event_id and station=m.station and status='pending' and (round,position)<(m.round,m.position)) then raise exception '此場地仍有更早的比賽';end if;
 update public.matches set score_a=p_a,score_b=p_b where id=p_match;
end$$;
create function public.edit_event(p_event uuid,p_name text,p_description text,p_starts timestamptz,p_fee int) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;
begin select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'open' then raise exception '無權限或已開賽';end if;
 if length(trim(p_name))=0 or p_fee<0 then raise exception '欄位不合法';end if;
 update public.events set name=p_name,description=p_description,starts_at=p_starts,fee=p_fee where id=p_event;
end$$;
create function public.finish_event(p_event uuid,p_champion uuid) returns void language plpgsql security definer set search_path='' as $$declare e public.events;begin select * into e from public.events where id=p_event for update;if not found or not public.can_manage(e.store_id) or e.status<>'running' or not exists(select 1 from public.matches where event_id=p_event) or exists(select 1 from public.matches where event_id=p_event and status='pending') then raise exception '無權限或還有未完成對戰';end if;if p_champion is not null and not exists(select 1 from public.entries where event_id=p_event and player_id=p_champion and seed>0) then raise exception '選手不存在';end if;update public.events set status='finished',champion=p_champion where id=p_event;end$$;
create function public.grant_ticket(p_event uuid,p_player uuid) returns void language plpgsql security definer set search_path='' as $$declare e public.events;begin select * into e from public.events where id=p_event for update;if not found or not public.can_manage(e.store_id) or e.status='finished' or not e.revival_enabled or e.format<>'single' then raise exception '不支援復活或無權限';end if;update public.entries set tickets=tickets+1 where event_id=p_event and player_id=p_player and tickets=0 and revived_after_round=0;end$$;
create function public.revive(p_event uuid,p_player uuid) returns void language plpgsql security definer set search_path='' as $$declare e public.events;r int;begin select * into e from public.events where id=p_event for update;if not found or not public.can_manage(e.store_id) or e.status<>'running' or e.format<>'single' or not e.revival_enabled then raise exception '不支援復活';end if;if exists(select 1 from public.matches where event_id=p_event and status='pending') then raise exception '請待本輪結束';end if;select max(round) into r from public.matches where event_id=p_event;if r is null or not exists(select 1 from public.matches where event_id=p_event and round=r and b is not null and p_player in(a,b) and winner<>p_player) then raise exception '只限本輪落敗選手';end if;update public.entries set tickets=tickets-1,revived_after_round=r where event_id=p_event and player_id=p_player and tickets>0 and revived_after_round=0;if not found then raise exception '無可用復活券';end if;end$$;
create function public.set_premium(p_player uuid,p_until timestamptz) returns void language plpgsql security definer set search_path='' as $$begin if not public.is_owner() then raise exception '僅總管理員';end if;insert into public.memberships(player_id,premium_until) values(p_player,p_until) on conflict(player_id) do update set premium_until=excluded.premium_until;end$$;
-- Explicit function permission: every write RPC checks auth and/or role internally.
revoke execute on function public.create_profile(),public.is_owner(),public.can_manage(uuid),public.can_score(uuid),public.register(uuid),public.cancel_signup(uuid),public.checkin(uuid,uuid,boolean),public.start_event(uuid),public.add_round(uuid,int,jsonb),public.submit_score(uuid,int,int),public.live_score(uuid,int,int),public.edit_event(uuid,text,text,timestamptz,int),public.finish_event(uuid,uuid),public.grant_ticket(uuid,uuid),public.revive(uuid,uuid),public.set_premium(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.is_owner(),public.can_manage(uuid),public.can_score(uuid) to anon,authenticated;
grant execute on function public.register(uuid),public.cancel_signup(uuid),public.checkin(uuid,uuid,boolean),public.start_event(uuid),public.add_round(uuid,int,jsonb),public.submit_score(uuid,int,int),public.live_score(uuid,int,int),public.edit_event(uuid,text,text,timestamptz,int),public.finish_event(uuid,uuid),public.grant_ticket(uuid,uuid),public.revive(uuid,uuid),public.set_premium(uuid,timestamptz) to authenticated;
alter publication supabase_realtime add table public.events,public.entries,public.matches;
commit;
