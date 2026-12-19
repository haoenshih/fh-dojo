-- FH V2.62.4–V2.62.7: dedicated referee desk, verified finish events, station scope, optional auto-call.
begin;
alter table public.events add column if not exists referee_auto_call boolean not null default false;
create table if not exists public.fh_referee_assignments(
 event_id uuid not null references public.events(id) on delete cascade,
 station integer not null check(station between 1 and 16),
 referee_id uuid not null references public.profiles(id) on delete cascade,
 assigned_by uuid not null references public.profiles(id),
 updated_at timestamptz not null default now(),
 primary key(event_id,station)
);
create index if not exists fh2627_assign_ref on public.fh_referee_assignments(event_id,referee_id);
alter table public.fh_referee_assignments enable row level security;
revoke all on public.fh_referee_assignments from public,anon,authenticated;

create or replace function public.fh_referee_station_ok(p_event uuid,p_station integer) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
 select 1 from public.events e where e.id=p_event and p_station between 1 and e.stations and public.can_score(e.store_id) and
 (public.can_manage(e.store_id) or not exists(select 1 from public.fh_referee_assignments a where a.event_id=e.id)
 or exists(select 1 from public.fh_referee_assignments a where a.event_id=e.id and a.station=p_station and a.referee_id=auth.uid())))
$$;
create or replace function public.fh_referee_assign(p_event uuid,p_station integer,p_referee uuid,p_expected uuid) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events; current_ref uuid;
begin
 select * into e from public.events where id=p_event for update;
 if not found or auth.uid() is null or not public.can_manage(e.store_id) or e.status not in('open','running') or p_station is null or p_station not between 1 and e.stations then raise exception '僅本館管理員可分配有效場地';end if;
 select referee_id into current_ref from public.fh_referee_assignments where event_id=e.id and station=p_station;
 if current_ref is distinct from p_expected then raise exception '場地分配已變更，請重新載入';end if;
 if p_referee is null then delete from public.fh_referee_assignments where event_id=e.id and station=p_station;return;end if;
 if not exists(select 1 from public.staff s where s.store_id=e.store_id and s.user_id=p_referee and s.role in('referee','manager')) then raise exception '只能分配本館已授權的裁判或管理員';end if;
 insert into public.fh_referee_assignments(event_id,station,referee_id,assigned_by) values(e.id,p_station,p_referee,auth.uid())
 on conflict(event_id,station) do update set referee_id=excluded.referee_id,assigned_by=excluded.assigned_by,updated_at=now();
end$$;
create or replace function public.fh_referee_auto_call(p_event uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events;
begin
 select * into e from public.events where id=p_event for update;
 if not found or auth.uid() is null or not public.can_manage(e.store_id) or e.status not in('open','running') or p_enabled is null then raise exception '僅本館管理員可設定自動叫號';end if;
 update public.events set referee_auto_call=p_enabled where id=e.id;
end$$;

-- Point actions extend the existing action audit; scores are still settled by the original RPC.
create table if not exists public.fh_referee_point_log(
 request_id uuid primary key references public.fh_referee_actions(request_id) on delete cascade,
 match_id uuid not null references public.matches(id) on delete cascade,
 actor uuid not null references public.profiles(id),
 kind text not null check(kind in('spin','over','burst','xtreme','plus','minus','undo','reset')),
 side text check(side in('a','b')),
 before_a int not null,before_b int not null,after_a int not null,after_b int not null,
 revision bigint not null,
 undo_of uuid unique references public.fh_referee_point_log(request_id) on delete cascade,
 created_at timestamptz not null default now(),
 unique(match_id,revision),
 check((kind in('undo','reset') and side is null) or (kind not in('undo','reset') and side is not null)),
 check((kind='undo')=(undo_of is not null))
);
create index if not exists fh2627_points_match on public.fh_referee_point_log(match_id,revision desc);
alter table public.fh_referee_point_log enable row level security;
revoke all on public.fh_referee_point_log from public,anon,authenticated;

create or replace function public.fh_review_staff_ok(e public.events,m public.matches) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.fh_referee_station_ok(e.id,m.station) and auth.uid() not in(m.a,m.b) and not exists(select 1 from public.event_team_members x where x.event_id=e.id and x.captain_id in(m.a,m.b) and x.player_id=auth.uid())
$$;

create or replace function public.fh_referee_apply(p_kind text,p_row uuid,p_revision bigint,p_action text,p_payload jsonb,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.events;m public.matches;h public.heats;aid uuid:=auth.uid();eventid uuid;rev bigint;prior public.fh_referee_actions;mid uuid;hid uuid;begin
 if aid is null or p_kind is null or p_kind not in('match','heat') or p_row is null or p_revision is null or p_revision<0 or p_action is null or p_action not in('live','final','forfeit') or p_request is null or p_payload is null or octet_length(p_payload::text)>8000 then raise exception '操作格式不合法';end if;
 if p_kind='match' then select event_id into eventid from public.matches where id=p_row;mid:=p_row;
 else select event_id into eventid from public.heats where id=p_row;hid:=p_row;end if;
 select * into e from public.events where id=eventid for update;
 if not found or not public.can_score(e.store_id) then raise exception '無本館計分權限';end if;
 if not public.fh_referee_station_ok(e.id,case when p_kind='match' then (select station from public.matches where id=p_row) else (select station from public.heats where id=p_row) end) then raise exception '未被分配此場地';end if;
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
   if (e.score_confirmation and (p_action<>'live' or exists(select 1 from public.fh_score_reviews r where r.match_id=m.id))) or (e.sport='PLAKORO寶可骰' and e.participant_mode='individual' and e.score_rule='bo1' and e.target_score=1) then raise exception '請沿用本場正式決鬥或賽果確認流程';end if;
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
  if not found or not public.fh_referee_station_ok(e.id,h.station) or exists(select 1 from public.heat_entries where heat_id=p_row and player_id=auth.uid()) then raise exception '不可處理此場次';end if;
  hold:=h.status='pending' and e.status='running';
 end if;
 insert into public.fh_referee_incidents(event_id,match_id,heat_id,category,reason,held,opened_by) values(e.id,mid,hid,p_category,why,hold,auth.uid()) returning id into newid;
 return newid;
end$$;

create or replace function public.fh_station_action(p_event uuid,p_station int,p_row uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare e public.events; first_id uuid; c public.fh_station_calls;begin
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'running' or not public.can_score(e.store_id) or p_station is null or p_station<1 or p_station>e.stations or p_action is null or p_action not in('call','playing','reset') then raise exception '無權限或場地狀態無效';end if;
 if not public.fh_referee_station_ok(e.id,p_station) then raise exception '未被分配此場地';end if;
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

create or replace function public.fh_event_duel_launch(p_match uuid,p_ban boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.matches%rowtype;e public.events%rowtype;r public.duel_rooms%rowtype;prior public.fh_event_duels%rowtype;rid uuid;k int;
begin
 select * into m from public.matches where id=p_match;
 if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;
 select * into m from public.matches where id=p_match for update;
 if not public.fh_review_staff_ok(e,m) then raise exception '僅本館非參賽裁判可建立房間';end if;
 if e.sport<>'PLAKORO寶可骰' or e.participant_mode<>'individual' or e.score_rule<>'bo1' or e.target_score<>1 or e.status<>'running' or m.status<>'pending' or m.b is null then raise exception '僅支援進行中的寶可骰個人 BO1 場次';end if;
 if exists(select 1 from public.matches where event_id=m.event_id and station=m.station and status='pending' and (round,position)<(m.round,m.position)) then raise exception '此場地仍有更早的比賽';end if;
 select * into prior from public.fh_event_duels where match_id=m.id and active;
 if found then
  select * into r from public.duel_rooms where id=prior.room_id for update;
  if not (r.status='closed' or (r.status<>'started' and r.expires_at<=now()) or (coalesce(r.battle_phase='draw',false) and not exists(select 1 from public.duel_battles where room_id=r.id and referee_paused))) then return r.id;end if;
  -- Keep previous room and audit history; only supersede the official link.
  update public.fh_event_duels set active=false where room_id=prior.room_id;
 end if;
 if p_ban is null then raise exception '請選擇房間模式';end if;
 if p_ban and (select count(distinct public.duel_ban_name(name)) from public.duel_characters where status='active')<5 then raise exception 'BAN 選需要至少五個不同名稱的開放角色';end if;
 for k in 1..5 loop
  insert into public.duel_rooms(code,player_a,player_b,ban_enabled,review_store_id,review_accepted)
  values(upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),m.a,m.b,p_ban,e.store_id,true)
  on conflict(code) do nothing returning id into rid;
  if rid is not null then exit;end if;
 end loop;
 if rid is null then raise exception '無法產生房間代碼，請重試';end if;
 insert into public.fh_event_duels(match_id,room_id,created_by) values(m.id,rid,auth.uid());
 return rid;
end$$;

create or replace function public.fh_event_duel_confirm(p_match uuid,p_revision integer) returns void
language plpgsql security definer set search_path='' as $$
declare m public.matches%rowtype;e public.events%rowtype;rid uuid;bt public.duel_battles%rowtype;
begin
 select * into m from public.matches where id=p_match;
 if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;
 select * into m from public.matches where id=p_match for update;
 if not public.fh_review_staff_ok(e,m) or e.status<>'running' or m.status<>'pending' then raise exception '無權確認或場次已結束';end if;
 select room_id into rid from public.fh_event_duels where match_id=m.id and active;
 if not found then raise exception '尚未建立正式房間';end if;
 perform 1 from public.duel_rooms where id=rid for update;
 select * into bt from public.duel_battles where room_id=rid for update;
 if not found or bt.phase<>'finished' or bt.winner is null or bt.referee_paused or bt.revision is distinct from p_revision then raise exception '未完賽、裁判暫停或版本已變更';end if;
 perform public.submit_score(m.id,case when bt.winner=m.a then 1 else 0 end,case when bt.winner=m.b then 1 else 0 end);
end$$;

create or replace function public.fh_event_duel_open_stations(p_event uuid,p_ban boolean) returns integer
language plpgsql security definer set search_path='' as $$
declare e public.events%rowtype;m record;n int:=0;
begin
 select * into e from public.events where id=p_event for update;
 if not found or auth.uid() is null or not public.can_score(e.store_id) or e.status<>'running' or e.sport<>'PLAKORO寶可骰' or e.participant_mode<>'individual' or e.score_rule<>'bo1' or e.target_score<>1 then raise exception '無權開放此寶可骰個人 BO1 賽事';end if;
 for m in select distinct on (station) id,a,b,station from public.matches where event_id=e.id and status='pending' order by station,round,position loop
  if m.b is not null and public.fh_referee_station_ok(e.id,m.station) and auth.uid() not in(m.a,m.b) and not exists(select 1 from public.fh_event_duels where match_id=m.id and active) then
   perform public.fh_event_duel_launch(m.id,p_ban);n:=n+1;
  end if;
 end loop;
 return n;
end$$;

create or replace function public.duel_review_allowed(p_room uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.duel_rooms r where r.id=p_room and r.review_accepted and r.review_store_id is not null and auth.uid() not in(r.player_a,r.player_b) and public.can_score(r.review_store_id) and not exists(select 1 from public.fh_event_duels d join public.matches m on m.id=d.match_id where d.room_id=r.id and not public.fh_referee_station_ok(m.event_id,m.station)))
$$;

create or replace function public.duel_review_rooms(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_store is null or not public.can_score(p_store) then raise exception '無此道館裁判權限';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select r.id,r.code,r.status,r.battle_phase,r.updated_at,b.referee_paused,(select display_name from public.profiles where id=r.player_a) name_a,(select display_name from public.profiles where id=r.player_b) name_b from public.duel_rooms r join public.duel_battles b on b.room_id=r.id where r.review_accepted and r.review_store_id=p_store and public.duel_review_allowed(r.id) order by r.updated_at desc limit 100)x);
end$$;


create or replace function public.fh_referee_point(p_match uuid,p_revision bigint,p_kind text,p_side text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;old public.fh_referee_point_log;last_row public.fh_referee_point_log;undo_row public.fh_referee_point_log;
 a int;b int;delta int;lim int;result jsonb;undo_id uuid;
begin
 if auth.uid() is null or p_match is null or p_revision is null or p_revision<0 or p_request is null or p_kind is null or p_kind not in('spin','over','burst','xtreme','plus','minus','undo','reset') or (p_kind in('undo','reset') and p_side is not null) or (p_kind not in('undo','reset') and (p_side is null or p_side not in('a','b'))) then raise exception '逐分操作格式錯誤';end if;
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;
 select * into m from public.matches where id=p_match for update;
 if not found or not public.fh_review_staff_ok(e,m) then raise exception '未被分配此場地或不能裁決自身比賽';end if;
 select * into old from public.fh_referee_point_log where request_id=p_request;
 if found then
  if (old.match_id,old.actor,old.kind,old.side,old.revision-1) is distinct from (p_match,auth.uid(),p_kind,p_side,p_revision) then raise exception '請求識別碼已使用';end if;
  return jsonb_build_object('revision',old.revision,'replayed',true);
 end if;
 if exists(select 1 from public.fh_referee_actions where request_id=p_request) then raise exception '請求識別碼已使用';end if;
 if e.status<>'running' or m.status<>'pending' or m.b is null or m.referee_revision<>p_revision then raise exception '比分版本已更新或場次已結束';end if;
 if e.participant_mode='multi' or (e.sport='PLAKORO寶可骰' and e.participant_mode='individual' and e.score_rule='bo1' and e.target_score=1) then raise exception '請使用原賽果或正式決鬥流程';end if;
 if p_kind in('spin','over','burst','xtreme') and (e.sport<>'戰鬥陀螺' or e.score_rule<>'points') then raise exception 'FINISH 只適用於戰鬥陀螺積分制';end if;
 a:=m.score_a;b:=m.score_b;
 if p_kind='undo' then
  select * into last_row from public.fh_referee_point_log where match_id=m.id order by revision desc limit 1;
  if not found or last_row.revision<>p_revision or (last_row.after_a,last_row.after_b) is distinct from (a,b) then raise exception '目前沒有可撤銷的逐分操作';end if;
  -- Can undo past an undo, but not a reset or a change made by another scoring path.
  select * into undo_row from public.fh_referee_point_log l where l.match_id=m.id and l.kind not in('undo','reset')
  and l.revision>coalesce((select max(z.revision) from public.fh_referee_point_log z where z.match_id=m.id and z.kind='reset'),-1)
  and not exists(select 1 from public.fh_referee_point_log u where u.undo_of=l.request_id)
  order by l.revision desc limit 1;
  if not found or (undo_row.after_a,undo_row.after_b) is distinct from (a,b) or (select count(*) from public.fh_referee_point_log where match_id=m.id and revision between undo_row.revision and p_revision)<>p_revision-undo_row.revision+1 then raise exception '目前沒有可撤銷的逐分操作';end if;
  a:=undo_row.before_a;b:=undo_row.before_b;undo_id:=undo_row.request_id;
 elsif p_kind='reset' then
  a:=0;b:=0;
 else
  delta:=case p_kind when 'over' then 2 when 'burst' then 2 when 'xtreme' then 3 when 'minus' then -1 else 1 end;
  if delta>0 and e.score_rule in('points','bo1','bo3','bo5') and greatest(a,b)>=e.target_score then raise exception '已達勝分，請確認賽果或更正比分';end if;
  if p_side='a' then a:=a+delta;else b:=b+delta;end if;
 end if;
 lim:=case when e.score_rule='points' then e.target_score+3 when e.score_rule in('bo1','bo3','bo5') then e.target_score else 1000000000 end;
 if a<0 or b<0 or a>lim or b>lim or (a,b)=(m.score_a,m.score_b) then raise exception '比分未變更或超出賽制限制';end if;
 result:=public.fh_referee_apply('match',m.id,p_revision,'live',jsonb_build_object('a',a,'b',b),p_request);
 if (result->>'revision')::bigint<>p_revision+1 then raise exception '比分版本異常';end if;
 insert into public.fh_referee_point_log(request_id,match_id,actor,kind,side,before_a,before_b,after_a,after_b,revision,undo_of)
 values(p_request,m.id,auth.uid(),p_kind,p_side,m.score_a,m.score_b,a,b,(result->>'revision')::bigint,undo_id);
 return result;
end$$;

create or replace function public.fh_referee_propose_current(p_match uuid,p_revision bigint) returns integer
language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;
begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;
 select * into m from public.matches where id=p_match for update;
 if not found or not public.fh_review_staff_ok(e,m) or not e.score_confirmation or m.referee_revision is distinct from p_revision or exists(select 1 from public.fh_referee_incidents i where i.match_id=m.id and i.held and i.closed_at is null) then raise exception '比分已變更、場次暫停或無權限';end if;
 return public.fh_review_propose(m.id,m.score_a,m.score_b,0,'');
end$$;
-- Only verified FINISH histories contribute to analysis. Old matches are unclassified.
-- A reset starts a new chain; unexplained revisions / manual non-undone deductions
-- make the match ineligible rather than guessing which FINISH was removed.
create or replace view public.fh_referee_verified_finish as
with boundaries as(
 select match_id,max(revision) filter(where kind='reset') reset_rev from public.fh_referee_point_log group by match_id
), chain as(
 select l.*,lag(l.revision) over(partition by l.match_id order by l.revision) prev_rev,
 lag(l.after_a) over(partition by l.match_id order by l.revision) prev_a,
 lag(l.after_b) over(partition by l.match_id order by l.revision) prev_b,
 z.reset_rev from public.fh_referee_point_log l join boundaries z on z.match_id=l.match_id where l.revision>=coalesce(z.reset_rev,0)
), valid as(
 select m.id from public.matches m join public.events e on e.id=m.event_id join chain l on l.match_id=m.id
 where e.sport='戰鬥陀螺' and e.score_rule='points' and m.status='done' and m.forfeit_by is null and m.b is not null
 group by m.id,m.referee_revision,m.score_a,m.score_b
 having max(l.revision)=m.referee_revision-1
 and bool_and(case when l.prev_rev is null then l.kind='reset' or (l.before_a=0 and l.before_b=0) else l.revision=l.prev_rev+1 and l.before_a=l.prev_a and l.before_b=l.prev_b end)
 and bool_and(case when l.revision=m.referee_revision-1 then l.after_a=m.score_a and l.after_b=m.score_b else true end)
 and not bool_or(l.kind='minus' and not exists(select 1 from public.fh_referee_point_log u where u.undo_of=l.request_id))
)
select l.match_id,m.event_id,case when l.side='a' then m.a else m.b end player_id,l.kind,e.participant_mode
from chain l join valid v on v.id=l.match_id join public.matches m on m.id=l.match_id join public.events e on e.id=m.event_id
where l.kind in('spin','over','burst','xtreme') and not exists(select 1 from public.fh_referee_point_log u where u.undo_of=l.request_id);
revoke all on public.fh_referee_verified_finish from public,anon,authenticated;

create or replace function public.fh_player_finish_stats(p_player uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('spin',count(*) filter(where kind='spin'),'over',count(*) filter(where kind='over'),'burst',count(*) filter(where kind='burst'),'xtreme',count(*) filter(where kind='xtreme'),'matches',count(distinct match_id))
 from public.fh_referee_verified_finish where player_id=p_player and participant_mode='individual'
$$;
create or replace function public.fh_referee_finish_stats(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare e public.events;begin
 select * into e from public.events where id=p_event;
 if not found or auth.uid() is null or not public.can_score(e.store_id) then raise exception '無本館裁判權限';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x) order by x.total desc,x.player_id),'[]') from
 (select player_id,count(*) total,count(*) filter(where kind='spin') spin,count(*) filter(where kind='over') "over",count(*) filter(where kind='burst') burst,count(*) filter(where kind='xtreme') xtreme,count(distinct match_id) matches from public.fh_referee_verified_finish where event_id=p_event group by player_id)x);
end$$;

-- Existing call table, notices, acknowledgement and push triggers remain authoritative.
-- On finalization advance only an already scheduled next match at the same station.
create or replace function public.fh_referee_auto_next() returns trigger
language plpgsql security definer set search_path='' as $$
declare e public.events;next_id uuid;
begin
 if old.status<>'pending' or new.status<>'done' then return new;end if;
 select * into e from public.events where id=new.event_id;
 if not found or not e.referee_auto_call or e.status<>'running' then return new;end if;
 if TG_TABLE_NAME='matches' then
  select id into next_id from public.matches where event_id=e.id and station=new.station and status='pending' and b is not null order by round,position limit 1;
  if next_id is null or exists(select 1 from public.fh_referee_incidents where match_id=next_id and held and closed_at is null) then return new;end if;
  insert into public.fh_station_calls(event_id,station,match_id,state) values(e.id,new.station,next_id,'called') on conflict(event_id,station) do nothing;
 else
  select id into next_id from public.heats where event_id=e.id and station=new.station and status='pending' order by round,position limit 1;
  if next_id is null or exists(select 1 from public.fh_referee_incidents where heat_id=next_id and held and closed_at is null) then return new;end if;
  insert into public.fh_station_calls(event_id,station,heat_id,state) values(e.id,new.station,next_id,'called') on conflict(event_id,station) do nothing;
 end if;
 return new;
end$$;
-- Alphabetically after the existing fh_clear_match/heat_call trigger.
drop trigger if exists fh_z2627_auto_next on public.matches;
create trigger fh_z2627_auto_next after update of status on public.matches for each row execute function public.fh_referee_auto_next();
drop trigger if exists fh_z2627_auto_next on public.heats;
create trigger fh_z2627_auto_next after update of status on public.heats for each row execute function public.fh_referee_auto_next();

create or replace function public.fh_referee_snapshot(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare e public.events;begin
 select * into e from public.events where id=p_event;
 if not found or auth.uid() is null or not public.can_score(e.store_id) then raise exception '無本館裁判權限';end if;
 return (with mm as(
  (select distinct on(station) * from public.matches where event_id=p_event and public.fh_referee_station_ok(p_event,station) and status='pending' order by station,round,position)
  union all (select * from public.matches where event_id=p_event and public.fh_referee_station_ok(p_event,station) and status='done' and b is not null order by round desc,position desc limit 30)
 ),hh as(
  (select distinct on(station) * from public.heats where event_id=p_event and public.fh_referee_station_ok(p_event,station) and status='pending' order by station,round,position)
  union all (select * from public.heats where event_id=p_event and public.fh_referee_station_ok(p_event,station) and status='done' order by round desc,position desc limit 30)
 ),ii as(
  select i.*,a.display_name opened_name,b.display_name closed_name from public.fh_referee_incidents i left join public.profiles a on a.id=i.opened_by left join public.profiles b on b.id=i.closed_by where i.event_id=p_event and (exists(select 1 from public.matches m where m.id=i.match_id and public.fh_referee_station_ok(p_event,m.station)) or exists(select 1 from public.heats h where h.id=i.heat_id and public.fh_referee_station_ok(p_event,h.station))) order by (i.closed_at is not null),i.opened_at desc limit 100
 ),aa as(
  select a.request_id,a.match_id,a.heat_id,a.action,a.expected,a.revision,a.created_at,a.payload,p.display_name actor_name from public.fh_referee_actions a left join public.profiles p on p.id=a.actor where a.event_id=p_event and (exists(select 1 from public.matches m where m.id=a.match_id and public.fh_referee_station_ok(p_event,m.station)) or exists(select 1 from public.heats h where h.id=a.heat_id and public.fh_referee_station_ok(p_event,h.station))) order by a.created_at desc,a.request_id limit 30
 )
 select jsonb_build_object('status',e.status,'auto_call',e.referee_auto_call,
 'allowed_stations',coalesce((select jsonb_agg(n order by n) from generate_series(1,e.stations)n where public.fh_referee_station_ok(p_event,n)),'[]'),
 'assignments',coalesce((select jsonb_agg(jsonb_build_object('station',a.station,'referee_id',a.referee_id,'name',p.display_name) order by a.station) from public.fh_referee_assignments a join public.profiles p on p.id=a.referee_id where a.event_id=p_event),'[]'),
 'candidates',case when public.can_manage(e.store_id) then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by p.display_name,p.id) from public.profiles p where exists(select 1 from public.staff t where t.store_id=e.store_id and t.user_id=p.id and t.role in('referee','manager'))),'[]') else '[]'::jsonb end,
 'review_pending',coalesce((select jsonb_agg(r.match_id) from public.fh_score_reviews r join mm on mm.id=r.match_id where r.state<>'finalized'),'[]'),
 'point_logs',coalesce((select jsonb_agg(to_jsonb(l) order by l.revision desc) from mm cross join lateral (select p.* from public.fh_referee_point_log p where p.match_id=mm.id order by p.revision desc limit 24)l where mm.status='pending' or mm.id in(select distinct on(station) id from mm where status='done' order by station,round desc,position desc)),'[]'),
 'checked_at',now(),'matches',coalesce((select jsonb_agg(to_jsonb(mm) order by mm.round,mm.position) from mm),'[]'),
 'heats',coalesce((select jsonb_agg(to_jsonb(hh) order by hh.round,hh.position) from hh),'[]'),
 'heat_entries',coalesce((select jsonb_agg(to_jsonb(x) order by x.player_id) from public.heat_entries x join hh on hh.id=x.heat_id),'[]'),
 'incidents',coalesce((select jsonb_agg(to_jsonb(ii) order by (ii.closed_at is not null),ii.opened_at desc) from ii),'[]'),
 'actions',coalesce((select jsonb_agg(to_jsonb(aa) order by aa.created_at desc,aa.request_id) from aa),'[]')));
end$$;


revoke all on function public.fh_referee_station_ok(uuid,integer),public.fh_referee_assign(uuid,integer,uuid,uuid),public.fh_referee_auto_call(uuid,boolean),public.fh_referee_point(uuid,bigint,text,text,uuid),public.fh_referee_auto_next(),public.fh_referee_propose_current(uuid,bigint),public.fh_player_finish_stats(uuid),public.fh_referee_finish_stats(uuid) from public,anon,authenticated;
grant execute on function public.fh_referee_assign(uuid,integer,uuid,uuid),public.fh_referee_auto_call(uuid,boolean),public.fh_referee_point(uuid,bigint,text,text,uuid),public.fh_referee_propose_current(uuid,bigint),public.fh_referee_finish_stats(uuid),public.fh_player_finish_stats(uuid) to authenticated;
-- All previously exposed RPC privileges are retained by CREATE OR REPLACE.
commit;
