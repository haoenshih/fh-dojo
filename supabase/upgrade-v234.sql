-- V2.34: opt-in device push, live call acknowledgements, next-call notices.
-- No existing records are removed. HTTP delivery is configured separately after deployment.
begin;
alter table public.fh_notifications drop constraint if exists fh_notifications_kind_check;
alter table public.fh_notifications add constraint fh_notifications_kind_check check(kind in('registration','checkin','reminder','start','call','next_call','result','advance','achievement','rank','champion','push_test'));
create table if not exists public.fh_push_config(
 id boolean primary key default true check(id),
 enabled boolean not null default true,
 precall boolean not null default true,
 kinds text[] not null default array['call','next_call']::text[]
 check(kinds <@ array['registration','checkin','reminder','start','call','next_call','result','advance','achievement','rank','champion']::text[])
);
insert into public.fh_push_config(id) values(true) on conflict do nothing;
create table if not exists public.fh_push_subscriptions(
 id uuid primary key default gen_random_uuid(),
 player_id uuid not null references public.profiles(id) on delete cascade,
 endpoint text not null unique check(length(endpoint) between 20 and 2048),
 p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{87}$'),
 auth_key text not null check(auth_key ~ '^[A-Za-z0-9_-]{22}$'),
 updated_at timestamptz not null default now()
);
create index if not exists fh_push_sub_player on public.fh_push_subscriptions(player_id);
create table if not exists public.fh_push_jobs(
 id uuid primary key default gen_random_uuid(),
 notice_id uuid not null unique references public.fh_notifications(id) on delete cascade,
 created_at timestamptz not null default now(),
 status text not null default 'queued' check(status in('queued','sending','sent','partial','failed','skipped')),
 sent_count int not null default 0 check(sent_count>=0),
 failed_count int not null default 0 check(failed_count>=0),
 updated_at timestamptz not null default now()
);
create index if not exists fh_push_job_time on public.fh_push_jobs(created_at desc);
create table if not exists public.fh_call_ack(
 notice_id uuid primary key references public.fh_notifications(id) on delete cascade,
 call_id uuid not null,
 player_id uuid not null references public.profiles(id) on delete cascade,
 event_id uuid not null references public.events(id) on delete cascade,
 acknowledged_at timestamptz not null default now()
);
create index if not exists fh_call_ack_call on public.fh_call_ack(call_id,player_id);
alter table public.fh_push_config enable row level security;
alter table public.fh_push_subscriptions enable row level security;
alter table public.fh_push_jobs enable row level security;
alter table public.fh_call_ack enable row level security;
revoke all on public.fh_push_config,public.fh_push_subscriptions,public.fh_push_jobs,public.fh_call_ack from public,anon,authenticated;
-- No raw device endpoints or push job rows may be read by players or staff.
create or replace function public.fh_push_endpoint_ok(p_endpoint text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(length(p_endpoint) between 20 and 2048 and p_endpoint ~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|([A-Za-z0-9-]+[.])*push[.]apple[.]com|([A-Za-z0-9-]+[.])*notify[.]windows[.]com|([A-Za-z0-9-]+[.])*push[.]microsoft[.]com)/[^[:space:]#]+$',false)
$$;
create or replace function public.fh_push_subscribe(p_endpoint text,p_p256dh text,p_auth text) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); result uuid; r public.fh_push_subscriptions;begin
 if u is null or not public.fh_push_endpoint_ok(p_endpoint) or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception '推播裝置資料無效';end if;
 perform 1 from public.profiles where id=u for update;if not found then raise exception '請先登入';end if;
 select * into r from public.fh_push_subscriptions where endpoint=p_endpoint for update;
 if found and (r.p256dh<>p_p256dh or r.auth_key<>p_auth) then raise exception '裝置訂閱已變更，請重新啟用';end if;
 if (select count(*) from public.fh_push_subscriptions where player_id=u and endpoint<>p_endpoint)>=5 then raise exception '最多啟用五部裝置，請先關閉其他裝置';end if;
 insert into public.fh_push_subscriptions(player_id,endpoint,p256dh,auth_key) values(u,p_endpoint,p_p256dh,p_auth)
 on conflict(endpoint) do update set player_id=excluded.player_id,updated_at=now()
 where public.fh_push_subscriptions.p256dh=excluded.p256dh and public.fh_push_subscriptions.auth_key=excluded.auth_key returning id into result;
 if result is null then raise exception '裝置訂閱已變更';end if;return result;
end$$;
create or replace function public.fh_push_unsubscribe(p_endpoint text) returns void language plpgsql security definer set search_path='' as $$
begin if auth.uid() is null then raise exception '請先登入';end if;delete from public.fh_push_subscriptions where player_id=auth.uid() and endpoint=p_endpoint;end$$;
create or replace function public.fh_push_my_devices() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin if auth.uid() is null then raise exception '請先登入';end if;return coalesce((select jsonb_agg(jsonb_build_object('id',id,'updated_at',updated_at) order by updated_at desc) from public.fh_push_subscriptions where player_id=auth.uid()),'[]');end$$;
create or replace function public.fh_push_remove_device(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin if auth.uid() is null then raise exception '請先登入';end if;delete from public.fh_push_subscriptions where id=p_id and player_id=auth.uid();end$$;
create or replace function public.fh_push_admin() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin if not public.is_owner() then raise exception '僅平台管理員';end if;
 return (select jsonb_build_object('enabled',c.enabled,'precall',c.precall,'kinds',c.kinds,'devices',(select count(*) from public.fh_push_subscriptions),
 'recent',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from public.fh_push_jobs where created_at>now()-interval '24 hours' group by status)x),'{}')) from public.fh_push_config c where id);
end$$;
create or replace function public.fh_push_admin_save(p_enabled boolean,p_precall boolean,p_kinds text[]) returns void language plpgsql security definer set search_path='' as $$
begin if not public.is_owner() then raise exception '僅平台管理員';end if;
 if p_enabled is null or p_precall is null or p_kinds is null or array_position(p_kinds,null) is not null or not (p_kinds <@ array['registration','checkin','reminder','start','call','next_call','result','advance','achievement','rank','champion']::text[]) then raise exception '通知設定無效';end if;
 update public.fh_push_config set enabled=p_enabled,precall=p_precall,kinds=p_kinds where id;
end$$;
create or replace function public.fh_push_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.fh_push_config where id and enabled and (new.kind=any(kinds) or new.kind='push_test'))
 and exists(select 1 from public.fh_push_subscriptions where player_id=new.player_id) then
  insert into public.fh_push_jobs(notice_id) values(new.id) on conflict(notice_id) do nothing;
 end if;return new;
end$$;
drop trigger if exists fh_push_enqueue_notice on public.fh_notifications;
create trigger fh_push_enqueue_notice after insert on public.fh_notifications for each row execute function public.fh_push_enqueue();
create or replace function public.fh_push_test() returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();begin
 if u is null then raise exception '請先登入';end if;
 perform 1 from public.profiles where id=u for update;
 if not exists(select 1 from public.fh_push_config where id and enabled) then raise exception '管理員已停用推播';end if;
 if not exists(select 1 from public.fh_push_subscriptions where player_id=u) then raise exception '請先啟用此裝置推播';end if;
 if exists(select 1 from public.fh_notifications where player_id=u and kind='push_test' and created_at>now()-interval '30 seconds') then raise exception '請間隔 30 秒再測試';end if;
 perform public.fh_notice_add(u,'push_test','FH 推播測試','手機推播連線測試成功時，你會收到這則訊息。',null,'push-test:'||gen_random_uuid());
end$$;
-- Next pending match on the same station, once per match, using the existing recipient helper.
create or replace function public.fh_pre_call() returns trigger language plpgsql security definer set search_path='' as $$
declare e public.events;r record;pid uuid;next_id uuid;detail text;begin
 if new.state<>'called' or (TG_OP='UPDATE' and new.call_id=old.call_id) or not exists(select 1 from public.fh_push_config where id and precall) then return new;end if;
 select * into e from public.events where id=new.event_id;
 detail:=e.name||' · 下一場輪到你，請前往第 '||new.station||' 號台附近準備。';
 if new.match_id is not null then
  select m.id,m.a,m.b into r from public.matches m where m.event_id=e.id and m.station=new.station and m.status='pending' and m.id<>new.match_id and m.b is not null order by m.round,m.position limit 1;
  if found then for pid in select unnest(array[r.a,r.b]) loop if pid is not null then perform public.fh_notice_entry(e.id,pid,'next_call','下一場準備',detail,'next-call:'||r.id);end if;end loop;end if;
 else
  select h.id into next_id from public.heats h where h.event_id=e.id and h.station=new.station and h.status='pending' and h.id<>new.heat_id order by h.round,h.position limit 1;
  if found then for pid in select player_id from public.heat_entries where heat_id=next_id loop perform public.fh_notice_entry(e.id,pid,'next_call','下一場準備',detail,'next-call:'||next_id);end loop;end if;
 end if;return new;
end$$;
drop trigger if exists fh_pre_call_trigger on public.fh_station_calls;
create trigger fh_pre_call_trigger after insert or update on public.fh_station_calls for each row execute function public.fh_pre_call();
-- Live alerts are limited to the current user's valid call or imminent next match.
create or replace function public.fh_my_live_alerts() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();begin
 if u is null then raise exception '請先登入';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by (q.kind='call') desc,q.created_at desc) from (
 select n.id,n.kind,n.title,n.body,n.event_id,n.created_at,
 coalesce(c.station,m.station,h.station) station
 from public.fh_notifications n join public.events e on e.id=n.event_id and e.status='running'
 left join public.fh_station_calls c on c.event_id=n.event_id and n.dedup_key='call:'||c.call_id and c.state='called'
 left join public.matches m on n.kind='next_call' and n.dedup_key='next-call:'||m.id and m.status='pending' and m.event_id=n.event_id
 left join public.heats h on n.kind='next_call' and n.dedup_key='next-call:'||h.id and h.status='pending' and h.event_id=n.event_id
 where n.player_id=u and ((n.kind='call' and c.call_id is not null and not exists(select 1 from public.fh_call_ack a where a.notice_id=n.id))
 or (n.kind='next_call' and n.read_at is null and n.created_at>now()-interval '15 minutes' and (m.id is not null or h.id is not null)
 and not exists(select 1 from public.fh_station_calls live where live.event_id=n.event_id and (live.match_id=m.id or live.heat_id=h.id))))
 order by (n.kind='call') desc,n.created_at desc limit 12)q),'[]');
end$$;
create or replace function public.fh_ack_live_alert(p_notice uuid) returns void language plpgsql security definer set search_path='' as $$
declare n public.fh_notifications;c public.fh_station_calls;begin
 select * into n from public.fh_notifications where id=p_notice and player_id=auth.uid() and kind in('call','next_call');
 if not found then raise exception '通知不存在或無權限';end if;
 if n.kind='call' then
  select * into c from public.fh_station_calls where event_id=n.event_id and n.dedup_key='call:'||call_id and state in('called','playing');
  if not found then raise exception '此叫號已結束';end if;
  insert into public.fh_call_ack(notice_id,call_id,player_id,event_id) values(n.id,c.call_id,n.player_id,n.event_id) on conflict(notice_id) do nothing;
 end if;
 update public.fh_notifications set read_at=coalesce(read_at,now()) where id=n.id;
end$$;
create or replace function public.fh_call_ack_status(p_event uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare e public.events;begin
 select * into e from public.events where id=p_event;
 if not found or auth.uid() is null or not public.can_score(e.store_id) then raise exception '無叫號確認權限';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('call_id',c.call_id,'station',c.station,'player_id',n.player_id,'name',p.display_name,'acknowledged_at',a.acknowledged_at) order by c.station,p.display_name)
 from public.fh_station_calls c join public.fh_notifications n on n.event_id=c.event_id and n.dedup_key='call:'||c.call_id and n.kind='call'
 join public.profiles p on p.id=n.player_id left join public.fh_call_ack a on a.notice_id=n.id where c.event_id=p_event),'[]');
end$$;
-- Claim only valid jobs created by the trigger. No caller-supplied destination or message.
create or replace function public.fh_push_claim(p_job uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.fh_push_jobs;n public.fh_notifications;devices jsonb;begin
 select * into j from public.fh_push_jobs where id=p_job for update;
 if not found or j.status<>'queued' then return null;end if;
 select * into n from public.fh_notifications where id=j.notice_id;
 if not found or j.created_at<now()-interval '5 minutes' or not exists(select 1 from public.fh_push_config where id and enabled and (n.kind=any(kinds) or n.kind='push_test'))
 or (n.kind='call' and not exists(select 1 from public.fh_station_calls c where c.event_id=n.event_id and n.dedup_key='call:'||c.call_id and c.state='called'))
 or (n.kind='next_call' and not (
 exists(select 1 from public.matches m join public.events e on e.id=m.event_id and e.status='running' where m.event_id=n.event_id and n.dedup_key='next-call:'||m.id and m.status='pending' and not exists(select 1 from public.fh_station_calls c where c.match_id=m.id))
 or exists(select 1 from public.heats h join public.events e on e.id=h.event_id and e.status='running' where h.event_id=n.event_id and n.dedup_key='next-call:'||h.id and h.status='pending' and not exists(select 1 from public.fh_station_calls c where c.heat_id=h.id))
 )) then
 update public.fh_push_jobs set status='skipped',updated_at=now() where id=j.id;return null;end if;
 select jsonb_agg(jsonb_build_object('id',id,'endpoint',endpoint,'p256dh',p256dh,'auth',auth_key)) into devices from public.fh_push_subscriptions where player_id=n.player_id;
 if devices is null then update public.fh_push_jobs set status='skipped',updated_at=now() where id=j.id;return null;end if;
 update public.fh_push_jobs set status='sending',updated_at=now() where id=j.id;
 return jsonb_build_object('id',n.id,'kind',n.kind,'title',n.title,'body',n.body,'event_id',n.event_id,'devices',devices);
end$$;
create or replace function public.fh_push_finish(p_job uuid,p_sent integer,p_failed integer,p_expired uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare j public.fh_push_jobs;u uuid;begin
 select * into j from public.fh_push_jobs where id=p_job for update;
 if not found or j.status<>'sending' then return;end if;
 if p_sent is null or p_failed is null or p_sent<0 or p_failed<0 or p_sent+p_failed>5 then raise exception '推播結果無效';end if;
 select player_id into u from public.fh_notifications where id=j.notice_id;
 delete from public.fh_push_subscriptions where player_id=u and id=any(coalesce(p_expired,array[]::uuid[]));
 update public.fh_push_jobs set status=case when p_failed=0 then 'sent' when p_sent=0 then 'failed' else 'partial' end,sent_count=p_sent,failed_count=p_failed,updated_at=now() where id=j.id;
end$$;
revoke execute on function public.fh_push_endpoint_ok(text),public.fh_push_subscribe(text,text,text),public.fh_push_unsubscribe(text),public.fh_push_my_devices(),public.fh_push_remove_device(uuid),public.fh_push_admin(),public.fh_push_admin_save(boolean,boolean,text[]),public.fh_push_enqueue(),public.fh_push_test(),public.fh_pre_call(),public.fh_my_live_alerts(),public.fh_ack_live_alert(uuid),public.fh_call_ack_status(uuid),public.fh_push_claim(uuid),public.fh_push_finish(uuid,integer,integer,uuid[]) from public,anon,authenticated;
grant execute on function public.fh_push_subscribe(text,text,text),public.fh_push_unsubscribe(text),public.fh_push_my_devices(),public.fh_push_remove_device(uuid),public.fh_push_admin(),public.fh_push_admin_save(boolean,boolean,text[]),public.fh_push_test(),public.fh_my_live_alerts(),public.fh_ack_live_alert(uuid),public.fh_call_ack_status(uuid) to authenticated;
-- The local BOT database lacks this managed Supabase role; production has it.
do $$begin if exists(select 1 from pg_roles where rolname='service_role') then
 execute 'grant execute on function public.fh_push_claim(uuid),public.fh_push_finish(uuid,integer,integer,uuid[]) to service_role';
end if;end$$;
commit;
