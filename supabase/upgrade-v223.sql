-- FH V2.23: official physical tournament BO1 match-to-duel integration.
-- No online matchmaking. Existing standalone rooms and events remain unchanged.
begin;
create table if not exists public.fh_event_duels(
 match_id uuid not null references public.matches(id) on delete restrict,
 room_id uuid primary key references public.duel_rooms(id) on delete restrict,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 created_by uuid not null references public.profiles(id)
);
create unique index if not exists fh_event_duels_active on public.fh_event_duels(match_id) where active;
alter table public.fh_event_duels enable row level security;
revoke all on public.fh_event_duels from public,anon,authenticated;
create or replace function public.fh_event_duel_launch(p_match uuid,p_ban boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare m public.matches%rowtype;e public.events%rowtype;r public.duel_rooms%rowtype;prior public.fh_event_duels%rowtype;rid uuid;k int;
begin
 select * into m from public.matches where id=p_match;
 if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;
 select * into m from public.matches where id=p_match for update;
 if auth.uid() is null or not public.can_score(e.store_id) or auth.uid() in(m.a,m.b) then raise exception '僅本館非參賽裁判可建立房間';end if;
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
-- Open one available match per station in one transaction. Never recreate an
-- existing official assignment; a referee explicitly handles closed/drawn retries.
create or replace function public.fh_event_duel_open_stations(p_event uuid,p_ban boolean) returns integer
language plpgsql security definer set search_path='' as $$
declare e public.events%rowtype;m record;n int:=0;
begin
 select * into e from public.events where id=p_event for update;
 if not found or auth.uid() is null or not public.can_score(e.store_id) or e.status<>'running' or e.sport<>'PLAKORO寶可骰' or e.participant_mode<>'individual' or e.score_rule<>'bo1' or e.target_score<>1 then raise exception '無權開放此寶可骰個人 BO1 賽事';end if;
 for m in select distinct on (station) id,a,b,station from public.matches where event_id=e.id and status='pending' order by station,round,position loop
  if m.b is not null and auth.uid() not in(m.a,m.b) and not exists(select 1 from public.fh_event_duels where match_id=m.id and active) then
   perform public.fh_event_duel_launch(m.id,p_ban);n:=n+1;
  end if;
 end loop;
 return n;
end$$;
-- Minimal state only; never expose private rosters, skills or actions here.
create or replace function public.fh_event_duel_status(p_match uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare m public.matches%rowtype;e public.events%rowtype;
begin
 select * into m from public.matches where id=p_match;
 if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id;
 if auth.uid() is null or not (public.can_score(e.store_id) or auth.uid() in(m.a,m.b)) then raise exception '無權查看本場房間';end if;
 return (select jsonb_build_object('room_id',r.id,'status',r.status,'phase',b.phase,'revision',b.revision,'winner',b.winner,'paused',coalesce(b.referee_paused,false),'expired',r.status<>'started' and r.expires_at<=now(),'ban',r.ban_enabled,'match_status',m.status) from public.fh_event_duels d join public.duel_rooms r on r.id=d.room_id left join public.duel_battles b on b.room_id=r.id where d.match_id=m.id and d.active);
end$$;
create or replace function public.fh_my_event_duels() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.starts_at,x.round,x.position),'[]'::jsonb) from
 (select d.room_id,m.id match_id,e.name event_name,e.starts_at,m.round,m.position,m.station,
 coalesce(p.display_name,'選手') opponent,r.status,r.ban_enabled,b.phase,coalesce(b.referee_paused,false) paused,
 (r.status<>'started' and r.expires_at<=now()) expired
 from public.fh_event_duels d join public.matches m on m.id=d.match_id join public.events e on e.id=m.event_id
 join public.duel_rooms r on r.id=d.room_id left join public.duel_battles b on b.room_id=r.id
 left join public.profiles p on p.id=case when m.a=auth.uid() then m.b else m.a end
 where d.active and m.status='pending' and e.status='running' and auth.uid() in(m.a,m.b)
 order by e.starts_at,m.round,m.position limit 100)x
$$;
-- Official result: use existing trusted scoreboard validation and audit. Freeze final
-- battle after score acceptance so a later undo cannot corrupt an advanced bracket.
create or replace function public.fh_event_duel_score_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare rid uuid;bt public.duel_battles%rowtype;
begin
 if new.status=old.status and new.score_a=old.score_a and new.score_b=old.score_b and new.winner is not distinct from old.winner then return new;end if;
 select room_id into rid from public.fh_event_duels where match_id=old.id and active;
 if not found then return new;end if;
 perform 1 from public.duel_rooms where id=rid for update;
 select * into bt from public.duel_battles where room_id=rid for update;
 if auth.uid() in(old.a,old.b) or old.status<>'pending' or new.status<>'done' or bt.phase is distinct from 'finished' or bt.referee_paused or bt.winner is null or new.winner is distinct from bt.winner or new.score_a<>(case when bt.winner=old.a then 1 else 0 end) or new.score_b<>(case when bt.winner=old.b then 1 else 0 end) then
  raise exception '正式房間只能依未暫停的決鬥勝負確認比分';
 end if;
 return new;
end$$;
drop trigger if exists fh_event_duel_score_guard on public.matches;
create trigger fh_event_duel_score_guard before update on public.matches for each row execute function public.fh_event_duel_score_guard();
create or replace function public.fh_event_duel_freeze() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.fh_event_duels d join public.matches m on m.id=d.match_id where d.room_id=old.room_id and (not d.active or m.status='done')) then raise exception '正式場次已確認或已重賽，戰鬥紀錄不可修改';end if;
 return new;
end$$;
drop trigger if exists fh_event_duel_freeze on public.duel_battles;
create trigger fh_event_duel_freeze before update on public.duel_battles for each row execute function public.fh_event_duel_freeze();
create or replace function public.fh_event_duel_confirm(p_match uuid,p_revision integer) returns void
language plpgsql security definer set search_path='' as $$
declare m public.matches%rowtype;e public.events%rowtype;rid uuid;bt public.duel_battles%rowtype;
begin
 select * into m from public.matches where id=p_match;
 if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;
 select * into m from public.matches where id=p_match for update;
 if auth.uid() is null or not public.can_score(e.store_id) or auth.uid() in(m.a,m.b) or e.status<>'running' or m.status<>'pending' then raise exception '無權確認或場次已結束';end if;
 select room_id into rid from public.fh_event_duels where match_id=m.id and active;
 if not found then raise exception '尚未建立正式房間';end if;
 perform 1 from public.duel_rooms where id=rid for update;
 select * into bt from public.duel_battles where room_id=rid for update;
 if not found or bt.phase<>'finished' or bt.winner is null or bt.referee_paused or bt.revision is distinct from p_revision then raise exception '未完賽、裁判暫停或版本已變更';end if;
 perform public.submit_score(m.id,case when bt.winner=m.a then 1 else 0 end,case when bt.winner=m.b then 1 else 0 end);
end$$;
revoke all on function public.fh_event_duel_launch(uuid,boolean),public.fh_event_duel_open_stations(uuid,boolean),public.fh_event_duel_status(uuid),public.fh_my_event_duels(),public.fh_event_duel_confirm(uuid,integer),public.fh_event_duel_score_guard(),public.fh_event_duel_freeze() from public,anon,authenticated;
grant execute on function public.fh_event_duel_launch(uuid,boolean),public.fh_event_duel_open_stations(uuid,boolean),public.fh_event_duel_status(uuid),public.fh_my_event_duels(),public.fh_event_duel_confirm(uuid,integer) to authenticated;
commit;
