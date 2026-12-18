-- V2.61 / V2.62: private operational telemetry and revision-safe physical-event judging.
begin;
create table if not exists public.fh_ops_reports(
 actor uuid not null references public.profiles(id) on delete cascade,
 bucket timestamptz not null, portal text not null check(portal in('player','dojo','admin')),
 samples jsonb not null check(jsonb_typeof(samples)='array' and jsonb_array_length(samples) between 1 and 8),
 primary key(actor,bucket)
);
create index if not exists fh262_reports_at on public.fh_ops_reports(bucket desc);
alter table public.fh_ops_reports enable row level security;
revoke all on public.fh_ops_reports from public,anon,authenticated;
-- Only enumerations and bounded integer timings; never receive URL, headers, message text, names or tokens.
create or replace function public.fh_ops_report(p_portal text,p_samples jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();x jsonb;n int;ms int; clean jsonb:='[]';b timestamptz:=date_trunc('minute',now());begin
 if u is null or p_portal is null or p_portal not in('player','dojo','admin') or not exists(select 1 from public.profiles where id=u) then raise exception '無回報權限';end if;
 if p_portal='admin' and not public.is_owner() then raise exception '無回報權限';end if;
 if p_portal='dojo' and not (public.is_owner() or exists(select 1 from public.staff where user_id=u and role in('manager','referee'))) then raise exception '無回報權限';end if;
 if p_samples is null or jsonb_typeof(p_samples)<>'array' or jsonb_array_length(p_samples) not between 1 and 8 then raise exception '回報格式不合法';end if;
 for x in select value from jsonb_array_elements(p_samples) loop
  if jsonb_typeof(x)<>'object' or x->>'area' is null or x->>'area' not in('auth','query','rpc','storage','other','network') or x->>'kind' is null or x->>'kind' not in('slow','timeout','offline','client','server','network') or jsonb_typeof(x->'count') is distinct from 'number' or jsonb_typeof(x->'max_ms') is distinct from 'number' then raise exception '回報欄位不合法';end if;
  n:=(x->>'count')::int;ms:=(x->>'max_ms')::int;
  if n not between 1 and 120 or ms not between 0 and 120000 then raise exception '回報數值不合法';end if;
  clean:=clean||jsonb_build_array(jsonb_build_object('area',x->>'area','kind',x->>'kind','count',n,'max_ms',ms));
 end loop;
 -- One aggregate per signed-in user per minute. Serialize only telemetry writes, never score writes.
 if exists(select 1 from public.fh_ops_reports where actor=u and bucket=b) then return false;end if;
 perform pg_advisory_xact_lock(6262001);
 insert into public.fh_ops_reports values(u,b,p_portal,clean) on conflict do nothing;
 if not found then return false;end if;
 delete from public.fh_ops_reports where bucket<now()-interval '7 days';
 delete from public.fh_ops_reports r using(select actor,bucket from public.fh_ops_reports order by bucket desc,actor offset 4000) old where (r.actor,r.bucket)=(old.actor,old.bucket);
 return exists(select 1 from public.fh_ops_reports where actor=u and bucket=b);
end$$;
create or replace function public.fh_ops_dashboard() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare d jsonb;begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員';end if;
 select jsonb_build_object('checked_at',now(),'reports_24h',count(*) filter(where bucket>now()-interval '1 day'),
 'reports_7d',count(*),'recent',coalesce((select jsonb_agg(to_jsonb(x) order by x.bucket desc) from (select bucket,portal,samples from public.fh_ops_reports where bucket>now()-interval '7 days' order by bucket desc,actor limit 80)x),'[]'),
 'totals',coalesce((select jsonb_object_agg(kind,total) from (select x->>'kind' kind,sum((x->>'count')::int) total from public.fh_ops_reports r cross join lateral jsonb_array_elements(r.samples)x where r.bucket>now()-interval '1 day' group by 1)v),'{}'))
 into d from public.fh_ops_reports where bucket>now()-interval '7 days';
 return d;
end$$;
create or replace function public.fh_ops_probe() returns jsonb
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();n int;begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員';end if;
 select count(*) into n from (select id from public.events where status='running' limit 101)x;
 return jsonb_build_object('time',clock_timestamp(),'db_ms',greatest(0,round(extract(epoch from clock_timestamp()-t)*1000)),'running_sample',n);
end$$;
revoke all on function public.fh_ops_report(text,jsonb),public.fh_ops_dashboard(),public.fh_ops_probe() from public,anon,authenticated;
grant execute on function public.fh_ops_report(text,jsonb),public.fh_ops_dashboard(),public.fh_ops_probe() to authenticated;

alter table public.matches add column if not exists referee_revision bigint not null default 0;
alter table public.heats add column if not exists referee_revision bigint not null default 0;
create table if not exists public.fh_referee_incidents(
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
 match_id uuid references public.matches(id) on delete cascade, heat_id uuid references public.heats(id) on delete cascade,
 category text not null check(category in('score','equipment','absence','rules','other')),
 reason text not null check(length(btrim(reason)) between 1 and 500), held boolean not null,
 opened_by uuid not null references public.profiles(id), opened_at timestamptz not null default now(),
 closed_by uuid references public.profiles(id), closed_at timestamptz, resolution text,
 check((match_id is null)<>(heat_id is null)),check((closed_at is null and closed_by is null and resolution is null) or (closed_at is not null and closed_by is not null and length(btrim(resolution)) between 1 and 500))
);
create unique index if not exists fh262_incident_match on public.fh_referee_incidents(match_id) where closed_at is null and match_id is not null;
create unique index if not exists fh262_incident_heat on public.fh_referee_incidents(heat_id) where closed_at is null and heat_id is not null;
create index if not exists fh262_incident_event on public.fh_referee_incidents(event_id,opened_at desc);
alter table public.fh_referee_incidents enable row level security;
revoke all on public.fh_referee_incidents from public,anon,authenticated;

create table if not exists public.fh_referee_actions(
 request_id uuid primary key,event_id uuid not null references public.events(id) on delete cascade,
 match_id uuid references public.matches(id) on delete cascade,heat_id uuid references public.heats(id) on delete cascade,
 actor uuid not null references public.profiles(id), action text not null check(action in('live','final','forfeit')),
 expected bigint not null,revision bigint not null,payload jsonb not null, created_at timestamptz not null default now(),
 check((match_id is null)<>(heat_id is null))
);
create index if not exists fh262_ref_actions on public.fh_referee_actions(event_id,created_at desc);
alter table public.fh_referee_actions enable row level security;
revoke all on public.fh_referee_actions from public,anon,authenticated;

-- Every existing authoritative scoring route changes the revision, including old live_score and submit_heat.
-- Held incidents block score mutation at the row boundary; resolved reports do not mutate any score.
create or replace function public.fh_referee_match_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (new.score_a,new.score_b,new.status,new.winner,new.forfeit_by,new.a,new.b,new.station) is distinct from (old.score_a,old.score_b,old.status,old.winner,old.forfeit_by,old.a,old.b,old.station) then
  if exists(select 1 from public.fh_referee_incidents where match_id=old.id and held and closed_at is null) then raise exception '場次有未處理異常，請先由道館管理員解除暫停';end if;
  new.referee_revision:=old.referee_revision+1;
 else new.referee_revision:=old.referee_revision;end if;
 return new;
end$$;
drop trigger if exists fh262_match_guard on public.matches;
create trigger fh262_match_guard before update on public.matches for each row execute function public.fh_referee_match_guard();
create or replace function public.fh_referee_heat_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (new.status,new.station) is distinct from (old.status,old.station) then
  if exists(select 1 from public.fh_referee_incidents where heat_id=old.id and held and closed_at is null) then raise exception '場次有未處理異常，請先由道館管理員解除暫停';end if;
  new.referee_revision:=old.referee_revision+1;end if;
 return new;
end$$;
drop trigger if exists fh262_heat_guard on public.heats;
create trigger fh262_heat_guard before update on public.heats for each row execute function public.fh_referee_heat_guard();
create or replace function public.fh_referee_heat_score_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (new.score,new.place) is distinct from (old.score,old.place) then
  if exists(select 1 from public.fh_referee_incidents where heat_id=old.heat_id and held and closed_at is null) then raise exception '場次有未處理異常，請先由道館管理員解除暫停';end if;
  update public.heats set referee_revision=referee_revision+1 where id=old.heat_id;
 end if;return new;
end$$;
drop trigger if exists fh262_heat_entry_guard on public.heat_entries;
create trigger fh262_heat_entry_guard before update on public.heat_entries for each row execute function public.fh_referee_heat_score_guard();

create or replace function public.fh_referee_apply(p_kind text,p_row uuid,p_revision bigint,p_action text,p_payload jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.events;m public.matches;h public.heats;aid uuid:=auth.uid();eventid uuid;rev bigint;prior public.fh_referee_actions;mid uuid;hid uuid;begin
 if aid is null or p_kind is null or p_kind not in('match','heat') or p_row is null or p_revision is null or p_revision<0 or p_action is null or p_action not in('live','final','forfeit') or p_request is null or p_payload is null or octet_length(p_payload::text)>8000 then raise exception '操作格式不合法';end if;
 if p_kind='match' then select event_id into eventid from public.matches where id=p_row;mid:=p_row;
 else select event_id into eventid from public.heats where id=p_row;hid:=p_row;end if;
 select * into e from public.events where id=eventid for update;
 if not found or not public.can_score(e.store_id) then raise exception '無本館計分權限';end if;
 select * into prior from public.fh_referee_actions where request_id=p_request;
 if found then
  if (prior.actor,prior.event_id,prior.match_id,prior.heat_id,prior.expected,prior.action,prior.payload) is distinct from (aid,eventid,mid,hid,p_revision,p_action,p_payload) then raise exception '請求識別碼已使用';end if;
  return jsonb_build_object('revision',prior.revision,'replayed',true);
 end if;
 if e.status<>'running' then raise exception '賽事已結束或尚未開始';end if;
 if p_kind='match' then
  select * into m from public.matches where id=p_row for update;
  if not found or m.status<>'pending' or m.b is null or not public.fh_review_staff_ok(e,m) then raise exception '場次已更新或不能裁決自身比賽';end if;
  if m.referee_revision<>p_revision then raise exception '比分版本已更新，請重新讀取並確認';end if;
  if exists(select 1 from public.fh_referee_incidents where match_id=m.id and held and closed_at is null) then raise exception '場次異常暫停中';end if;
  if p_action='forfeit' then
   if jsonb_typeof(p_payload)<>'object' or p_payload->>'player' is null or p_payload->>'reason' is null or (p_payload-'player'-'reason')<>'{}'::jsonb then raise exception '棄權資料不合法';end if;
   perform public.fh_forfeit_match(m.id,(p_payload->>'player')::uuid,p_payload->>'reason');
  else
   if e.score_confirmation or (e.sport='PLAKORO寶可骰' and e.participant_mode='individual' and e.score_rule='bo1' and e.target_score=1) then raise exception '請沿用本場正式決鬥或賽果確認流程';end if;
   if jsonb_typeof(p_payload)<>'object' or jsonb_typeof(p_payload->'a') is distinct from 'number' or jsonb_typeof(p_payload->'b') is distinct from 'number' or (p_payload-'a'-'b')<>'{}'::jsonb then raise exception '比分格式不合法';end if;
   if p_action='live' then perform public.live_score(m.id,(p_payload->>'a')::int,(p_payload->>'b')::int);
   else perform public.submit_score(m.id,(p_payload->>'a')::int,(p_payload->>'b')::int);end if;
  end if;
  select referee_revision into rev from public.matches where id=m.id;
 else
  select * into h from public.heats where id=p_row for update;
  if not found or h.status<>'pending' or p_action='forfeit' or exists(select 1 from public.heat_entries where heat_id=p_row and player_id=aid) then raise exception '場次已更新或不能裁決自身比賽';end if;
  if h.referee_revision<>p_revision then raise exception '比分版本已更新，請重新讀取並確認';end if;
  if exists(select 1 from public.fh_referee_incidents where heat_id=h.id and held and closed_at is null) then raise exception '場次異常暫停中';end if;
  if jsonb_typeof(p_payload)<>'array' then raise exception '多人比分格式不合法';end if;
  if exists(select 1 from jsonb_array_elements(p_payload)x where jsonb_typeof(x)<>'object' or x->>'player_id' is null or jsonb_typeof(x->'score') is distinct from 'number' or (x-'player_id'-'score')<>'{}'::jsonb) then raise exception '多人比分欄位不合法';end if;
  perform public.submit_heat(h.id,p_payload,p_action='final');
  select referee_revision into rev from public.heats where id=h.id;
 end if;
 insert into public.fh_referee_actions values(p_request,e.id,mid,hid,aid,p_action,p_revision,rev,p_payload,now());
 return jsonb_build_object('revision',rev,'replayed',false);
end$$;

create or replace function public.fh_referee_report(p_kind text,p_row uuid,p_category text,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare e public.events;m public.matches;h public.heats;eventid uuid;mid uuid;hid uuid;hold boolean;newid uuid;why text:=btrim(coalesce(p_reason,''));begin
 if auth.uid() is null or p_kind is null or p_kind not in('match','heat') or p_category is null or p_category not in('score','equipment','absence','rules','other') or length(why) not between 1 and 500 then raise exception '請填寫異常類別及原因';end if;
 if p_kind='match' then select event_id into eventid from public.matches where id=p_row;mid:=p_row;else select event_id into eventid from public.heats where id=p_row;hid:=p_row;end if;
 select * into e from public.events where id=eventid for update;
 if not found or not public.can_score(e.store_id) or e.status not in('running','finished') then raise exception '無本館處理權限';end if;
 if p_kind='match' then
  select * into m from public.matches where id=p_row for update;
  if not found or m.b is null or not public.fh_review_staff_ok(e,m) then raise exception '不可處理此場次';end if;
  -- Active official PLAKORO rooms use the existing referee pause / replay mechanism; this is a report only.
  hold:=m.status='pending' and e.status='running' and not(e.sport='PLAKORO寶可骰' and e.participant_mode='individual' and e.score_rule='bo1' and e.target_score=1);
 else
  select * into h from public.heats where id=p_row for update;
  if not found or exists(select 1 from public.heat_entries where heat_id=p_row and player_id=auth.uid()) then raise exception '不可處理此場次';end if;
  hold:=h.status='pending' and e.status='running';
 end if;
 insert into public.fh_referee_incidents(event_id,match_id,heat_id,category,reason,held,opened_by) values(e.id,mid,hid,p_category,why,hold,auth.uid()) returning id into newid;
 return newid;
end$$;
create or replace function public.fh_referee_resolve(p_id uuid,p_resolution text) returns void
language plpgsql security definer set search_path='' as $$
declare i public.fh_referee_incidents;e public.events;m public.matches;why text:=btrim(coalesce(p_resolution,''));begin
 select * into i from public.fh_referee_incidents where id=p_id;
 if not found or length(why) not between 1 and 500 then raise exception '請填寫處理說明';end if;
 select * into e from public.events where id=i.event_id for update;
 if not found or auth.uid() is null or not public.can_manage(e.store_id) then raise exception '僅本館管理員可結案';end if;
 if i.match_id is not null then
  select * into m from public.matches where id=i.match_id;
  if not found or not public.fh_review_staff_ok(e,m) then raise exception '不可結案自身比賽的異常';end if;
 elsif exists(select 1 from public.heat_entries where heat_id=i.heat_id and player_id=auth.uid()) then raise exception '不可結案自身比賽的異常';end if;
 update public.fh_referee_incidents set closed_at=now(),closed_by=auth.uid(),resolution=why where id=p_id and closed_at is null;
 if not found then raise exception '此異常已結案';end if;
end$$;
-- Limit to one event and one page of recently finished rows; never expose private notes publicly.
create or replace function public.fh_referee_snapshot(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare e public.events;begin
 select * into e from public.events where id=p_event;
 if not found or auth.uid() is null or not public.can_score(e.store_id) then raise exception '無本館裁判權限';end if;
 return (with mm as(
  (select distinct on(station) * from public.matches where event_id=p_event and status='pending' order by station,round,position)
  union all (select * from public.matches where event_id=p_event and status='done' and b is not null order by round desc,position desc limit 30)
 ),hh as(
  (select distinct on(station) * from public.heats where event_id=p_event and status='pending' order by station,round,position)
  union all (select * from public.heats where event_id=p_event and status='done' order by round desc,position desc limit 30)
 ),ii as(
  select i.*,a.display_name opened_name,b.display_name closed_name from public.fh_referee_incidents i left join public.profiles a on a.id=i.opened_by left join public.profiles b on b.id=i.closed_by where i.event_id=p_event order by (i.closed_at is not null),i.opened_at desc limit 100
 ),aa as(
  select a.request_id,a.match_id,a.heat_id,a.action,a.expected,a.revision,a.created_at,a.payload,p.display_name actor_name from public.fh_referee_actions a left join public.profiles p on p.id=a.actor where a.event_id=p_event order by a.created_at desc,a.request_id limit 30
 )
 select jsonb_build_object('status',e.status,'checked_at',now(),'matches',coalesce((select jsonb_agg(to_jsonb(mm) order by mm.round,mm.position) from mm),'[]'),
 'heats',coalesce((select jsonb_agg(to_jsonb(hh) order by hh.round,hh.position) from hh),'[]'),
 'heat_entries',coalesce((select jsonb_agg(to_jsonb(x) order by x.player_id) from public.heat_entries x join hh on hh.id=x.heat_id),'[]'),
 'incidents',coalesce((select jsonb_agg(to_jsonb(ii) order by (ii.closed_at is not null),ii.opened_at desc) from ii),'[]'),
 'actions',coalesce((select jsonb_agg(to_jsonb(aa) order by aa.created_at desc,aa.request_id) from aa),'[]')));
end$$;
revoke all on function public.fh_referee_match_guard(),public.fh_referee_heat_guard(),public.fh_referee_heat_score_guard(),public.fh_referee_apply(text,uuid,bigint,text,jsonb,uuid),public.fh_referee_report(text,uuid,text,text),public.fh_referee_resolve(uuid,text),public.fh_referee_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.fh_referee_apply(text,uuid,bigint,text,jsonb,uuid),public.fh_referee_report(text,uuid,text,text),public.fh_referee_resolve(uuid,text),public.fh_referee_snapshot(uuid) to authenticated;
-- Old open browser tabs must not bypass the revision check. Existing security-definer
-- official / confirmation functions keep calling the internal authoritative score routines.
revoke execute on function public.live_score(uuid,int,int),public.submit_score(uuid,int,int),public.submit_heat(uuid,jsonb,boolean),public.fh_forfeit_match(uuid,uuid,text) from public,anon,authenticated;
commit;
