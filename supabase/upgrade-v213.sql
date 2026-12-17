-- V2.13: simultaneous hidden bans, then lock a legal three-character roster.
-- Existing rooms and legacy create_room() retain their original no-ban rule.
begin;
alter table public.duel_rooms add column if not exists ban_enabled boolean not null default false;
alter table public.duel_rooms add column if not exists ban_ready_a boolean not null default false;
alter table public.duel_rooms add column if not exists ban_ready_b boolean not null default false;
alter table public.duel_rooms drop constraint if exists duel_rooms_ban_gate;
alter table public.duel_rooms add constraint duel_rooms_ban_gate check(not ban_enabled or ((not ready_a and not ready_b and status not in ('ready','started')) or (ban_ready_a and ban_ready_b)));
create table if not exists public.duel_room_bans(
 room_id uuid not null references public.duel_rooms(id) on delete cascade,
 player_id uuid not null references public.profiles(id),
 character_id uuid not null, character_revision integer not null,
 character_name text not null, normalized_name text not null, character_code text not null,
 locked_at timestamptz not null default now(),primary key(room_id,player_id)
);
alter table public.duel_room_bans enable row level security;
revoke all on public.duel_room_bans from public,anon,authenticated;
create or replace function public.duel_ban_name(p_name text) returns text
language sql immutable strict set search_path='' as $$select lower(regexp_replace(normalize(p_name,NFKC),'[[:space:]]+','','g'))$$;
revoke all on function public.duel_ban_name(text) from public,anon,authenticated;
create or replace function public.duel_create_room_mode(p_ban_enabled boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid;n int;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 if p_ban_enabled is null then raise exception '請選擇房間模式';end if;
 if p_ban_enabled then
  select count(distinct public.duel_ban_name(name)) into n from public.duel_characters where status='active';
  if n<5 then raise exception 'BAN 選需要至少五個不同名稱的開放角色，請先新增角色或選擇一般決鬥';end if;
 end if;
 rid:=public.duel_create_room();
 update public.duel_rooms set ban_enabled=p_ban_enabled,updated_at=now() where id=rid;
 return rid;
end$$;

create or replace function public.duel_submit_ban(p_room uuid,p_character uuid,p_revision integer) returns void
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;ch public.duel_characters%rowtype;k text;n int;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or r.player_b is null or auth.uid() not in(r.player_a,r.player_b) then raise exception '無權選擇禁用角色';end if;
 if not r.ban_enabled or r.status<>'lobby' or r.expires_at<=now() or r.ready_a or r.ready_b then raise exception '非 BAN 階段或房間已逾期';end if;
 if (r.player_a=auth.uid() and r.ban_ready_a) or (r.player_b=auth.uid() and r.ban_ready_b) then raise exception '你的 BAN 選已鎖定';end if;
 select * into ch from public.duel_characters where id=p_character and status='active' for share;
 if not found or ch.revision is distinct from p_revision then raise exception '角色已更新或不開放使用，請重新讀取圖鑑';end if;
 k:=public.duel_ban_name(ch.name);
 -- Reject if the currently active pool cannot yield a legal three-name roster after this ban.
 select count(distinct public.duel_ban_name(c.name)) into n from public.duel_characters c where c.status='active'
  and public.duel_ban_name(c.name)<>k
  and not exists(select 1 from public.duel_room_bans b where b.room_id=p_room and (b.character_id=c.id or b.normalized_name=public.duel_ban_name(c.name)));
 if n<3 then raise exception '目前可選角色不足三個名稱，請關閉房間或更新圖鑑';end if;
 insert into public.duel_room_bans(room_id,player_id,character_id,character_revision,character_name,normalized_name,character_code)
 values(r.id,auth.uid(),ch.id,ch.revision,ch.name,k,ch.code);
 update public.duel_rooms set ban_ready_a=r.ban_ready_a or auth.uid()=r.player_a,ban_ready_b=r.ban_ready_b or auth.uid()=r.player_b,updated_at=now() where id=r.id;
end$$;

-- Keep the prior validated roster-freezing implementation private. All clients,
-- including old clients, now go through the same BAN gate.
do $$begin
 if to_regprocedure('public.duel_lock_roster_v212(uuid,uuid,integer)') is null then alter function public.duel_lock_roster(uuid,uuid,integer) rename to duel_lock_roster_v212;end if;
 if to_regprocedure('public.duel_room_state_v212(uuid)') is null then alter function public.duel_room_state(uuid) rename to duel_room_state_v212;end if;
end$$;
revoke all on function public.duel_lock_roster_v212(uuid,uuid,integer),public.duel_room_state_v212(uuid) from public,anon,authenticated;
create or replace function public.duel_lock_roster(p_room uuid,p_lineup uuid,p_revision integer) returns void
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;
begin
 select * into r from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b) for update;
 if not found then raise exception '無權操作房間';end if;
 if r.ban_enabled and not(r.ban_ready_a and r.ban_ready_b) then raise exception '雙方尚未完成 BAN 選';end if;
 perform public.duel_lock_roster_v212(p_room,p_lineup,p_revision);
 -- Validate the actual frozen roster (same transaction, same catalog row locks).
 -- Failure rolls back both the snapshot and ready/status modifications.
 if r.ban_enabled and exists(
  select 1 from public.duel_room_rosters s cross join lateral jsonb_array_elements(s.roster) c
  join public.duel_room_bans b on b.room_id=p_room and (b.character_id=(c->>'character_id')::uuid or b.normalized_name=public.duel_ban_name(c->>'name'))
  where s.room_id=p_room and s.player_id=auth.uid()
 ) then raise exception '編隊包含本場禁用角色或同名版本';end if;
end$$;

-- Temporary room draft: reuse the V2.7 validation trigger and V2.8 freeze path.
-- The transient saved lineup is removed in the same transaction, or everything rolls back.
create or replace function public.duel_lock_draft(p_room uuid,p_slots jsonb,p_starter integer) returns void
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;l public.duel_lineups%rowtype;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b) for update;
 if not found or r.player_b is null or r.status<>'lobby' or r.expires_at<=now() then raise exception '房間無效或已逾期';end if;
 if r.ban_enabled and not(r.ban_ready_a and r.ban_ready_b) then raise exception '雙方尚未完成 BAN 選';end if;
 if (r.player_a=auth.uid() and r.ready_a) or (r.player_b=auth.uid() and r.ready_b) then raise exception '你的編隊已鎖定';end if;
 insert into public.duel_lineups(player_id,name,slots,starter) values(auth.uid(),'本場編隊 '||gen_random_uuid()::text,p_slots,p_starter) returning * into l;
 perform public.duel_lock_roster(p_room,l.id,l.revision);
 update public.duel_room_rosters set lineup_name='本場編隊' where room_id=p_room and player_id=auth.uid();
 delete from public.duel_lineups where id=l.id and player_id=auth.uid();
end$$;

-- The previous state RPC is the authorization gate (participants / approved referee).
-- Before both commit, neither raw table reads nor state responses expose the other choice.
create or replace function public.duel_room_state(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v jsonb;choices jsonb;
begin
 v:=public.duel_room_state_v212(p_room);
 select coalesce(jsonb_agg(jsonb_build_object('player_id',b.player_id,'character_id',b.character_id,'character_revision',b.character_revision,'character_name',b.character_name,'character_code',b.character_code,'locked_at',b.locked_at) order by b.player_id),'[]') into choices
 from public.duel_room_bans b where b.room_id=p_room and (b.player_id=auth.uid() or ((v->>'ban_ready_a')::boolean and (v->>'ban_ready_b')::boolean));
 return v||jsonb_build_object('ban_choices',choices);
end$$;
revoke all on function public.duel_create_room_mode(boolean),public.duel_submit_ban(uuid,uuid,integer),public.duel_lock_roster(uuid,uuid,integer),public.duel_lock_draft(uuid,jsonb,integer),public.duel_room_state(uuid) from public,anon,authenticated;
grant execute on function public.duel_create_room_mode(boolean),public.duel_submit_ban(uuid,uuid,integer),public.duel_lock_roster(uuid,uuid,integer),public.duel_lock_draft(uuid,jsonb,integer),public.duel_room_state(uuid) to authenticated;
commit;
