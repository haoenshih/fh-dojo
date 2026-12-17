-- V2.31: private inbox, scoped announcements, actual event/result signals.
begin;
create table if not exists public.fh_notifications(
 id uuid primary key default gen_random_uuid(),player_id uuid not null references public.profiles(id) on delete cascade,
 kind text not null check(kind in('registration','checkin','reminder','start','call','result','advance','achievement','rank','champion')),
 title text not null check(length(title) between 1 and 100),body text not null check(length(body)<=2000),
 event_id uuid references public.events(id) on delete cascade,
 dedup_key text not null,created_at timestamptz not null default now(),read_at timestamptz,
 unique(player_id,dedup_key)
);
create index if not exists fh_notifications_player_time on public.fh_notifications(player_id,created_at desc,id);
create index if not exists fh_notifications_unread on public.fh_notifications(player_id) where read_at is null;
alter table public.fh_notifications enable row level security;
revoke all on public.fh_notifications from public,anon,authenticated;
grant select on public.fh_notifications to authenticated;
drop policy if exists fh_notifications_own on public.fh_notifications;
create policy fh_notifications_own on public.fh_notifications for select to authenticated using(player_id=auth.uid());

create table if not exists public.fh_announcements(
 id uuid primary key default gen_random_uuid(),
 scope text not null check(scope in('all','dojo','event')),
 store_id uuid references public.stores(id) on delete cascade,event_id uuid references public.events(id) on delete cascade,
 title text not null check(length(btrim(title)) between 1 and 100),body text not null check(length(btrim(body)) between 1 and 2000),
 author_id uuid references public.profiles(id) on delete set null,created_at timestamptz not null default now(),withdrawn_at timestamptz,
 check((scope='all' and store_id is null and event_id is null) or (scope='dojo' and store_id is not null and event_id is null) or (scope='event' and store_id is not null and event_id is not null))
);
create index if not exists fh_announce_active on public.fh_announcements(created_at desc) where withdrawn_at is null;
create table if not exists public.fh_announcement_reads(
 announcement_id uuid references public.fh_announcements(id) on delete cascade,player_id uuid references public.profiles(id) on delete cascade,read_at timestamptz not null default now(),primary key(announcement_id,player_id)
);
create table if not exists public.fh_notice_sync(
 player_id uuid primary key references public.profiles(id) on delete cascade,tier text,last_checked timestamptz
);
alter table public.fh_announcements enable row level security;
alter table public.fh_announcement_reads enable row level security;
alter table public.fh_notice_sync enable row level security;
revoke all on public.fh_announcements,public.fh_announcement_reads,public.fh_notice_sync from public,anon,authenticated;
-- Only internal helpers can send messages; no client-controlled recipients.
create or replace function public.fh_notice_add(p_player uuid,p_kind text,p_title text,p_body text,p_event uuid,p_key text) returns void
language sql security definer set search_path='' as $$
 insert into public.fh_notifications(player_id,kind,title,body,event_id,dedup_key)
 values(p_player,p_kind,left(p_title,100),left(p_body,2000),p_event,p_key) on conflict(player_id,dedup_key) do nothing
$$;
create or replace function public.fh_notice_entry(p_event uuid,p_captain uuid,p_kind text,p_title text,p_body text,p_key text) returns void
language sql security definer set search_path='' as $$
 select public.fh_notice_add(x,p_kind,p_title,p_body,p_event,p_key)
 from (select p_captain x union select player_id from public.event_team_members where event_id=p_event and captain_id=p_captain) q where x is not null
$$;
create or replace function public.fh_audience(p_a public.fh_announcements,p_player uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select p_player is not null and p_a.withdrawn_at is null and
 (p_a.scope='all' or (p_a.scope='dojo' and exists(select 1 from public.fh_dojo_memberships m where m.store_id=p_a.store_id and m.player_id=p_player and m.ended_at is null))
 or (p_a.scope='event' and (exists(select 1 from public.entries e where e.event_id=p_a.event_id and e.player_id=p_player)
 or exists(select 1 from public.event_team_members m where m.event_id=p_a.event_id and m.player_id=p_player))))
$$;
create or replace function public.fh_announcement_publish(p_scope text,p_store uuid,p_event uuid,p_title text,p_body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare sid uuid;aid uuid;begin
 if auth.uid() is null or p_title is null or length(btrim(p_title)) not between 1 and 100 or p_body is null or length(btrim(p_body)) not between 1 and 2000 then raise exception '標題或公告內容無效';end if;
 if p_scope='all' then
  if not public.is_owner() or p_store is not null or p_event is not null then raise exception '僅平台管理員可發布全平台公告';end if;
 elsif p_scope='dojo' then
  sid:=p_store;if p_event is not null then raise exception '道館公告不指定賽事';end if;
 elsif p_scope='event' then
  select store_id into sid from public.events where id=p_event;if not found or (p_store is not null and p_store<>sid) then raise exception '賽事或道館不符';end if;
 else raise exception '未知公告對象';end if;
 if p_scope<>'all' and (sid is null or not public.can_manage(sid) or not exists(select 1 from public.stores where id=sid and active)) then raise exception '無權限或道館已封存';end if;
 insert into public.fh_announcements(scope,store_id,event_id,title,body,author_id) values(p_scope,sid,p_event,btrim(p_title),btrim(p_body),auth.uid()) returning id into aid;
 return aid;
end$$;
create or replace function public.fh_announcement_list(p_store uuid,p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or (p_store is null and not public.is_owner()) or (p_store is not null and not public.can_manage(p_store)) then raise exception '無公告管理權限';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception '無效頁碼';end if;
 return jsonb_build_object('total',(select count(*) from public.fh_announcements a where p_store is null or a.store_id=p_store),'rows',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc) from (select a.id,a.scope,a.store_id,a.event_id,a.title,a.body,a.created_at,a.withdrawn_at,s.name store_name,e.name event_name from public.fh_announcements a left join public.stores s on s.id=a.store_id left join public.events e on e.id=a.event_id where p_store is null or a.store_id=p_store order by a.created_at desc,a.id desc limit 30 offset p_offset)x),'[]'));
end$$;
create or replace function public.fh_announcement_withdraw(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a public.fh_announcements;begin
 select * into a from public.fh_announcements where id=p_id for update;
 if not found or auth.uid() is null or not (public.is_owner() or (a.scope<>'all' and public.can_manage(a.store_id))) then raise exception '無權限或公告不存在';end if;
 update public.fh_announcements set withdrawn_at=now() where id=p_id and withdrawn_at is null;
end$$;

create or replace function public.fh_inbox(p_offset int default 0,p_unread boolean default false,p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();begin
 if u is null then raise exception '請先登入';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 or p_limit is null or p_limit not between 1 and 30 then raise exception '無效頁碼';end if;
 return (with merged as (
  select n.id,'notice'::text source,n.kind,n.title,n.body,n.event_id,n.created_at,n.read_at,null::text scope
  from public.fh_notifications n where n.player_id=u
  union all
  select a.id,'announcement','announcement',a.title,a.body,a.event_id,a.created_at,r.read_at,a.scope
  from public.fh_announcements a left join public.fh_announcement_reads r on r.announcement_id=a.id and r.player_id=u where public.fh_audience(a,u)
 ),page as(select * from merged where not coalesce(p_unread,false) or read_at is null order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('unread',(select count(*) from merged where read_at is null),'total',(select count(*) from merged where not coalesce(p_unread,false) or read_at is null),'rows',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]')));
end$$;
create or replace function public.fh_notice_read(p_source text,p_id uuid,p_all boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();begin
 if u is null then raise exception '請先登入';end if;
 if p_all is true then
  update public.fh_notifications set read_at=now() where player_id=u and read_at is null;
  insert into public.fh_announcement_reads(announcement_id,player_id)
   select a.id,u from public.fh_announcements a where public.fh_audience(a,u) on conflict do nothing;
 elsif p_source='notice' then
  update public.fh_notifications set read_at=coalesce(read_at,now()) where id=p_id and player_id=u;
  if not found then raise exception '通知不存在或無權限';end if;
 elsif p_source='announcement' then
  insert into public.fh_announcement_reads(announcement_id,player_id)
  select a.id,u from public.fh_announcements a where a.id=p_id and public.fh_audience(a,u) on conflict do nothing;
  if not exists(select 1 from public.fh_announcements a where a.id=p_id and public.fh_audience(a,u)) then raise exception '公告不存在或無權限';end if;
 else raise exception '未知通知類型';end if;
end$$;
-- Pre-start reminder can be sent explicitly by the event manager, once per participant.
create or replace function public.fh_event_reminder(p_event uuid) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events; x record;begin
 select * into e from public.events where id=p_event for update;
 if not found or auth.uid() is null or not public.can_manage(e.store_id) or e.status<>'open' then raise exception '無權限或賽事已開賽';end if;
 for x in select player_id from public.entries where event_id=e.id loop
  perform public.fh_notice_entry(e.id,x.player_id,'reminder','賽事開賽提醒',e.name||' · 預定 '||to_char(e.starts_at at time zone 'Asia/Taipei','MM/DD HH24:MI')||'，請確認報到。','reminder:'||e.id);
 end loop;
end$$;
-- Registration, check-in, new pairings, real results, actual announcements from station call.
create or replace function public.fh_event_notice_trigger() returns trigger language plpgsql security definer set search_path='' as $$
declare e public.events; x record; st text; detail text; bib int; pid uuid;begin
 if TG_TABLE_NAME='entries' then
  select * into e from public.events where id=new.event_id;
  if TG_OP='INSERT' then
   perform public.fh_notice_add(new.player_id,'registration','報名成功',e.name||' · 參賽編號 #'||lpad(new.bib_no::text,greatest(3,length(new.bib_no::text)),'0'),e.id,'register:'||e.id||':'||new.bib_no);
  elsif new.checked_in and not coalesce(old.checked_in,false) then
   perform public.fh_notice_entry(e.id,new.player_id,'checkin','報到成功',e.name||' · 請留意開賽及叫號通知。','checkin:'||e.id||':'||new.bib_no);
  end if;
 elsif TG_TABLE_NAME='event_team_members' then
  select * into e from public.events where id=new.event_id;
  if new.player_id<>new.captain_id then
   select bib_no into bib from public.entries where event_id=new.event_id and player_id=new.captain_id;
   perform public.fh_notice_add(new.player_id,'registration','戰隊報名成功',e.name||' · 隊伍編號 #'||lpad(bib::text,greatest(3,length(bib::text)),'0'),e.id,'register:'||e.id||':'||bib);
  end if;
 elsif TG_TABLE_NAME='events' then
  if old.status='open' and new.status='running' then
   for x in select player_id from public.entries where event_id=new.id and checked_in loop
    perform public.fh_notice_entry(new.id,x.player_id,'start','賽事開始',new.name||' 已開賽，請查看即時賽況。','start:'||new.id);
   end loop;
  elsif old.status<>'finished' and new.status='finished' and new.champion is not null then
   perform public.fh_notice_entry(new.id,new.champion,'champion','恭喜獲得冠軍！',new.name||' · 賽事結果已確認。','champion:'||new.id);
  end if;
 elsif TG_TABLE_NAME='matches' then
  select * into e from public.events where id=new.event_id;
  if TG_OP='INSERT' and new.status='pending' then
   for pid in select unnest(array[new.a,new.b]) loop
    if pid is not null then perform public.fh_notice_entry(e.id,pid,'advance','賽程已排定',e.name||' · 第 '||new.round||' 輪，第 '||new.station||' 號台。','pair:'||new.id);end if;
   end loop;
  elsif new.status='done' and (TG_OP='INSERT' or old.status is distinct from new.status) then
   for pid in select unnest(array[new.a,new.b]) loop
    if pid is null then continue;end if;
    st:=case when new.b is null then '輪空晉級' when new.forfeit_by is not null and pid=new.forfeit_by then '本場棄權' when new.winner=pid then '本場獲勝' else '本場落敗' end;
    detail:=e.name||' · 第 '||new.round||' 輪。'||case when new.forfeit_by is not null then '棄權判定已確認。' when new.b is null then '本輪輪空。' else '比分 '||new.score_a||' : '||new.score_b||'。' end;
    if new.b is not null and new.winner=pid and e.format='single' then detail:=detail||'取得晉級資格，請留意後續安排。';end if;
    perform public.fh_notice_entry(e.id,pid,'result',st,detail,'result:'||new.id);
   end loop;
  end if;
 elsif TG_TABLE_NAME='heat_entries' then
  select h.event_id,h.station,h.round into x from public.heats h where h.id=new.heat_id;
  select * into e from public.events where id=x.event_id;
  perform public.fh_notice_entry(e.id,new.player_id,'advance','分組賽程已排定',e.name||' · 第 '||x.round||' 輪，第 '||x.station||' 號台。','heatpair:'||new.heat_id);
 elsif TG_TABLE_NAME='heats' then
  if new.status='done' and old.status is distinct from new.status then
   select * into e from public.events where id=new.event_id;
   for x in select player_id,place from public.heat_entries where heat_id=new.id loop
    perform public.fh_notice_entry(e.id,x.player_id,'result',case when x.place<=new.advance_count then '分組晉級' else '分組賽結果' end,e.name||' · 第 '||new.round||' 輪，第 '||coalesce(x.place::text,'—')||' 名。','heatresult:'||new.id);
   end loop;
  end if;
 elsif TG_TABLE_NAME='fh_station_calls' then
  if new.state='called' and (TG_OP='INSERT' or new.call_id is distinct from old.call_id) then
   select * into e from public.events where id=new.event_id;
   detail:=e.name||' · 請前往第 '||new.station||' 號台準備對戰。';
   if new.match_id is not null then
    for x in select unnest(array[m.a,m.b]) player_id from public.matches m where m.id=new.match_id loop
     if x.player_id is not null then perform public.fh_notice_entry(e.id,x.player_id,'call','現場叫號',detail,'call:'||new.call_id);end if;
    end loop;
   else
    for x in select player_id from public.heat_entries where heat_id=new.heat_id loop perform public.fh_notice_entry(e.id,x.player_id,'call','現場叫號',detail,'call:'||new.call_id);end loop;
   end if;
  end if;
 end if;
 return new;
end$$;
-- Actual unlocked awards only; no speculative achievement messages.
create or replace function public.fh_award_notice_trigger() returns trigger language plpgsql security definer set search_path='' as $$
declare nm text;begin
 if not new.revoked and (TG_OP='INSERT' or old.revoked) then
  select name into nm from public.fh_achievements where id=new.achievement_id;
  perform public.fh_notice_add(new.player_id,'achievement','成就解鎖',coalesce(nm,'新成就')||' · 可在個人頁查看獎勵。',null,'award:'||new.achievement_id||':'||txid_current());
 end if;return new;
end$$;
-- Derived rating tiers are observed, not predicted. Initial sync establishes a baseline.
create or replace function public.fh_sync_my_notices() returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); prev public.fh_notice_sync;tier_now text; tiers text[]:=array['bronze','silver','gold','platinum','diamond','master','grandmaster','legend']; labels text[]:=array['青銅','白銀','黃金','白金','鑽石','大師','宗師','傳說'];x record;begin
 if u is null then raise exception '請先登入';end if;
 insert into public.fh_notice_sync(player_id) values(u) on conflict do nothing;
 select * into prev from public.fh_notice_sync where player_id=u for update;
 if prev.last_checked is not null and prev.last_checked>now()-interval '5 minutes' then return;end if;
 select tier into tier_now from public.duel_rating_board where player_id=u;tier_now:=coalesce(tier_now,'bronze');
 if prev.tier is not null and array_position(tiers,tier_now)>array_position(tiers,prev.tier) then
  perform public.fh_notice_add(u,'rank','決鬥段位提升','恭喜晉升至'||labels[array_position(tiers,tier_now)]||'！',null,'rank:'||tier_now||':'||txid_current());
 end if;
 update public.fh_notice_sync set tier=tier_now,last_checked=now() where player_id=u;
 perform public.fh_refresh_achievements();
 for x in select e.id,e.name,e.starts_at from public.events e where e.status='open' and e.starts_at between now() and now()+interval '30 minutes'
 and (exists(select 1 from public.entries q where q.event_id=e.id and q.player_id=u) or exists(select 1 from public.event_team_members m where m.event_id=e.id and m.player_id=u))
 loop perform public.fh_notice_add(u,'reminder','賽事開賽提醒',x.name||' · 預定 '||to_char(x.starts_at at time zone 'Asia/Taipei','MM/DD HH24:MI')||'，請確認報到。',x.id,'reminder:'||x.id);end loop;
end$$;
drop trigger if exists fh_notice_entries on public.entries;
create trigger fh_notice_entries after insert or update of checked_in on public.entries for each row execute function public.fh_event_notice_trigger();
drop trigger if exists fh_notice_team on public.event_team_members;
create trigger fh_notice_team after insert on public.event_team_members for each row execute function public.fh_event_notice_trigger();
drop trigger if exists fh_notice_events on public.events;
create trigger fh_notice_events after update of status on public.events for each row execute function public.fh_event_notice_trigger();
drop trigger if exists fh_notice_matches on public.matches;
create trigger fh_notice_matches after insert or update of status on public.matches for each row execute function public.fh_event_notice_trigger();
drop trigger if exists fh_notice_heat_entries on public.heat_entries;
create trigger fh_notice_heat_entries after insert on public.heat_entries for each row execute function public.fh_event_notice_trigger();
drop trigger if exists fh_notice_heats on public.heats;
create trigger fh_notice_heats after update of status on public.heats for each row execute function public.fh_event_notice_trigger();
drop trigger if exists fh_notice_calls on public.fh_station_calls;
create trigger fh_notice_calls after insert or update on public.fh_station_calls for each row execute function public.fh_event_notice_trigger();
drop trigger if exists fh_notice_awards on public.fh_achievement_awards;
create trigger fh_notice_awards after insert or update of revoked on public.fh_achievement_awards for each row execute function public.fh_award_notice_trigger();
revoke execute on function public.fh_notice_add(uuid,text,text,text,uuid,text),public.fh_notice_entry(uuid,uuid,text,text,text,text),public.fh_audience(public.fh_announcements,uuid),public.fh_event_notice_trigger(),public.fh_award_notice_trigger(),public.fh_announcement_publish(text,uuid,uuid,text,text),public.fh_announcement_list(uuid,int),public.fh_announcement_withdraw(uuid),public.fh_inbox(int,boolean,int),public.fh_notice_read(text,uuid,boolean),public.fh_event_reminder(uuid),public.fh_sync_my_notices() from public,anon,authenticated;
grant execute on function public.fh_announcement_publish(text,uuid,uuid,text,text),public.fh_announcement_list(uuid,int),public.fh_announcement_withdraw(uuid),public.fh_inbox(int,boolean,int),public.fh_notice_read(text,uuid,boolean),public.fh_event_reminder(uuid),public.fh_sync_my_notices() to authenticated;
do $$begin if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='fh_notifications') then alter publication supabase_realtime add table public.fh_notifications;end if;end$$;
commit;
