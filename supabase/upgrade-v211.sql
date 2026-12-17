-- FH V2.11: mutually authorized store review, pause and reversible last action.
begin;
alter table public.duel_rooms add column if not exists review_store_id uuid references public.stores(id);
alter table public.duel_rooms add column if not exists review_requested_by uuid references public.profiles(id);
alter table public.duel_rooms add column if not exists review_accepted boolean not null default false;
alter table public.duel_battles add column if not exists referee_paused boolean not null default false;
create table if not exists public.duel_review_snapshots(
 room_id uuid not null references public.duel_battles(room_id) on delete cascade,
 action_revision integer not null, before_state jsonb not null,
 primary key(room_id,action_revision));
create table if not exists public.duel_review_audit(
 room_id uuid not null references public.duel_battles(room_id) on delete cascade,
 revision integer not null, actor_id uuid not null references public.profiles(id),
 store_id uuid not null references public.stores(id),
 action text not null check(action in ('pause','resume','undo')),
 reason text not null, target_revision integer, before_state jsonb not null, after_state jsonb not null,
 created_at timestamptz not null default now(), primary key(room_id,revision));
alter table public.duel_review_snapshots enable row level security;
alter table public.duel_review_audit enable row level security;
revoke all on public.duel_review_snapshots,public.duel_review_audit from public,anon,authenticated;
create or replace function public.duel_review_capture() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.revision=old.revision+1 then insert into public.duel_review_snapshots(room_id,action_revision,before_state) values(old.room_id,new.revision,to_jsonb(old)) on conflict do nothing;end if;
 return new;
end$$;
revoke all on function public.duel_review_capture() from public,anon,authenticated;
drop trigger if exists duel_review_capture on public.duel_battles;
create trigger duel_review_capture before update on public.duel_battles for each row execute function public.duel_review_capture();

create or replace function public.duel_review_consent(p_room uuid,p_store uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or auth.uid() not in(r.player_a,r.player_b) or r.player_b is null or r.status<>'started' or r.review_accepted then raise exception '無權設定裁判或房間未開賽／已確認';end if;
 if p_action='request' then
  if r.review_store_id is not null or not exists(select 1 from public.stores where id=p_store and active is true) then raise exception '已有申請或道館無效';end if;
  update public.duel_rooms set review_store_id=p_store,review_requested_by=auth.uid(),updated_at=now() where id=p_room;
 elsif p_action='accept' then
  if p_store is null or r.review_store_id is distinct from p_store or r.review_requested_by is null or r.review_requested_by=auth.uid() or not exists(select 1 from public.stores where id=p_store and active is true) then raise exception '須由另一方確認同一道館';end if;
  update public.duel_rooms set review_accepted=true,updated_at=now() where id=p_room;
 elsif p_action='cancel' then
  if p_store is null or r.review_store_id is distinct from p_store then raise exception '申請已變更';end if;
  update public.duel_rooms set review_store_id=null,review_requested_by=null,updated_at=now() where id=p_room;
 else raise exception '未知操作';end if;
end$$;

-- A referee can view only jointly authorized rooms in their current store scope, never their own match.
create or replace function public.duel_review_allowed(p_room uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.duel_rooms r where r.id=p_room and r.review_accepted and r.review_store_id is not null and auth.uid() not in(r.player_a,r.player_b) and public.can_score(r.review_store_id))
$$;
revoke all on function public.duel_review_allowed(uuid) from public,anon,authenticated;
create or replace function public.duel_review_rooms(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_store is null or not public.can_score(p_store) then raise exception '無此道館裁判權限';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select r.id,r.code,r.status,r.battle_phase,r.updated_at,b.referee_paused,(select display_name from public.profiles where id=r.player_a) name_a,(select display_name from public.profiles where id=r.player_b) name_b from public.duel_rooms r join public.duel_battles b on b.room_id=r.id where r.review_accepted and r.review_store_id=p_store and auth.uid() not in(r.player_a,r.player_b) order by r.updated_at desc limit 100)x);
end$$;

-- Lock the room before entering the existing engine, so pause cannot race an attack.
do $$begin
 if to_regprocedure('public.duel_battle_effect_act_v210(uuid,integer,text,text,boolean,integer,boolean,jsonb)') is null then alter function public.duel_battle_effect_act(uuid,integer,text,text,boolean,integer,boolean,jsonb) rename to duel_battle_effect_act_v210;end if;
 if to_regprocedure('public.duel_battle_act_v210(uuid,integer,text,text,boolean,integer)') is null then alter function public.duel_battle_act(uuid,integer,text,text,boolean,integer) rename to duel_battle_act_v210;end if;
 if to_regprocedure('public.duel_close_room_v210(uuid)') is null then alter function public.duel_close_room(uuid) rename to duel_close_room_v210;end if;
end$$;
revoke all on function public.duel_battle_effect_act_v210(uuid,integer,text,text,boolean,integer,boolean,jsonb),public.duel_battle_act_v210(uuid,integer,text,text,boolean,integer),public.duel_close_room_v210(uuid) from public,anon,authenticated;
create or replace function public.duel_review_player_guard(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b) for update;
 if not found then raise exception '無權操作房間';end if;
 if exists(select 1 from public.duel_battles where room_id=p_room and referee_paused) then raise exception '裁判已暫停，請等待恢復';end if;
end$$;
revoke all on function public.duel_review_player_guard(uuid) from public,anon,authenticated;
create or replace function public.duel_battle_effect_act(p_room uuid,p_expected_revision integer,p_action text,p_skill_id text default null,p_success boolean default null,p_slot integer default null,p_dice boolean default null,p_choices jsonb default '{}'::jsonb) returns integer
language plpgsql security definer set search_path='' as $$begin
 perform public.duel_review_player_guard(p_room);
 return public.duel_battle_effect_act_v210(p_room,p_expected_revision,p_action,p_skill_id,p_success,p_slot,p_dice,p_choices);
end$$;
create or replace function public.duel_battle_act(p_room uuid,p_expected_revision integer,p_action text,p_skill_id text default null,p_success boolean default null,p_slot integer default null) returns integer
language plpgsql security definer set search_path='' as $$begin
 perform public.duel_review_player_guard(p_room);
 return public.duel_battle_act_v210(p_room,p_expected_revision,p_action,p_skill_id,p_success,p_slot);
end$$;
create or replace function public.duel_close_room(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$begin
 perform public.duel_review_player_guard(p_room);
 perform public.duel_close_room_v210(p_room);
end$$;

-- Never overwrite or delete original actions. Undo restores the complete state immediately
-- before the last player action; revision only moves forward, and the room stays paused.
create or replace function public.duel_review_act(p_room uuid,p_expected_revision integer,p_action text,p_reason text) returns integer
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;b public.duel_battles%rowtype;nb public.duel_battles%rowtype;snap jsonb;target int;
begin
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or not public.duel_review_allowed(p_room) or r.status<>'started' then raise exception '無權裁判或房間已關閉';end if;
 select * into b from public.duel_battles where room_id=p_room for update;
 if not found or b.revision is distinct from p_expected_revision or b.phase not in('action','replace','finished','draw') then raise exception '戰況已更新或不可介入';end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception '請填寫 1 至 500 字修正原因';end if;
 if p_action='pause' then
  if b.referee_paused then raise exception '已暫停';end if;
  update public.duel_battles set referee_paused=true,revision=b.revision+1,updated_at=now() where room_id=p_room returning * into nb;
 elsif p_action='resume' then
  if not b.referee_paused then raise exception '尚未暫停';end if;
  update public.duel_battles set referee_paused=false,revision=b.revision+1,updated_at=now() where room_id=p_room returning * into nb;
 elsif p_action='undo' then
  if not b.referee_paused then raise exception '請先暫停';end if;
  select max(a.revision) into target from public.duel_battle_actions a where a.room_id=p_room and a.action in('attack','swap','forced_swap');
  if target is null or exists(select 1 from public.duel_review_audit a where a.room_id=p_room and a.action='undo' and a.target_revision=target) then raise exception '沒有可撤銷的新行動';end if;
  select before_state into snap from public.duel_review_snapshots where room_id=p_room and action_revision=target;
  if not found then raise exception '此動作發生於升級前，沒有完整還原快照';end if;
  update public.duel_battles set revision=b.revision+1,turn_number=(snap->>'turn_number')::int,current_player=(snap->>'current_player')::uuid,phase=snap->>'phase',winner=(snap->>'winner')::uuid,state_a=snap->'state_a',state_b=snap->'state_b',resume_player=(snap->>'resume_player')::uuid,referee_paused=true,updated_at=now() where room_id=p_room returning * into nb;
 else raise exception '未知裁判動作';end if;
 insert into public.duel_review_audit(room_id,revision,actor_id,store_id,action,reason,target_revision,before_state,after_state) values(p_room,nb.revision,auth.uid(),r.review_store_id,p_action,btrim(p_reason),target,to_jsonb(b),to_jsonb(nb));
 update public.duel_rooms set battle_revision=nb.revision,battle_phase=nb.phase,updated_at=now() where id=p_room;
 return nb.revision;
end$$;

create or replace function public.duel_room_state(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;rs jsonb;bt jsonb;actions jsonb;reviews jsonb;undoable boolean;last_action int;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room and (auth.uid() in(player_a,player_b) or public.duel_review_allowed(p_room));
 if not found then raise exception '無權讀取房間';end if;
 select coalesce(jsonb_agg(jsonb_build_object('player_id',s.player_id,'lineup_name',s.lineup_name,'starter',s.starter,'roster',s.roster,'locked_at',s.locked_at) order by s.player_id),'[]') into rs from public.duel_room_rosters s where s.room_id=r.id and (s.player_id=auth.uid() or (r.ready_a and r.ready_b));
 select to_jsonb(b) into bt from public.duel_battles b where b.room_id=p_room;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.revision desc),'[]') into actions from (select a.revision,a.player_id,a.turn_number,a.action,a.detail,a.created_at,exists(select 1 from public.duel_review_audit q where q.room_id=p_room and q.action='undo' and q.target_revision=a.revision) undone from public.duel_battle_actions a where a.room_id=p_room order by a.revision desc limit 30)x;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.revision desc),'[]') into reviews from (select a.revision,a.actor_id,(select display_name from public.profiles where id=a.actor_id) actor_name,a.action,a.reason,a.target_revision,a.created_at,a.before_state,a.after_state from public.duel_review_audit a where a.room_id=p_room order by a.revision desc limit 50)x;
 select max(a.revision) into last_action from public.duel_battle_actions a where a.room_id=p_room and a.action in('attack','swap','forced_swap');
 undoable:=exists(select 1 from public.duel_review_snapshots where room_id=p_room and action_revision=last_action) and not exists(select 1 from public.duel_review_audit where room_id=p_room and action='undo' and target_revision=last_action);
 return to_jsonb(r)||jsonb_build_object('name_a',(select display_name from public.profiles where id=r.player_a),'name_b',(select display_name from public.profiles where id=r.player_b),'review_store_name',(select name from public.stores where id=r.review_store_id),'rosters',rs,'battle',bt,'recent_actions',actions,'review_audit',reviews,'review_undoable',undoable);
end$$;
revoke all on function public.duel_review_consent(uuid,uuid,text),public.duel_review_rooms(uuid),public.duel_review_act(uuid,integer,text,text),public.duel_battle_effect_act(uuid,integer,text,text,boolean,integer,boolean,jsonb),public.duel_battle_act(uuid,integer,text,text,boolean,integer),public.duel_close_room(uuid),public.duel_room_state(uuid) from public,anon,authenticated;
grant execute on function public.duel_review_consent(uuid,uuid,text),public.duel_review_rooms(uuid),public.duel_review_act(uuid,integer,text,text),public.duel_battle_effect_act(uuid,integer,text,text,boolean,integer,boolean,jsonb),public.duel_battle_act(uuid,integer,text,text,boolean,integer),public.duel_close_room(uuid),public.duel_room_state(uuid) to authenticated;
commit;
