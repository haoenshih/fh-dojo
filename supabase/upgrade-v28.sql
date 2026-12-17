-- FH V2.8: private physical-duel rooms, locked roster snapshots, atomic first-turn claim.
begin;
create table if not exists public.duel_rooms (
 id uuid primary key default gen_random_uuid(),
 code text not null unique check(code ~ '^[A-F0-9]{12}$'),
 player_a uuid not null references public.profiles(id),
 player_b uuid references public.profiles(id),
 ready_a boolean not null default false,
 ready_b boolean not null default false,
 status text not null default 'lobby' check(status in ('lobby','ready','started','closed')),
 first_player uuid references public.profiles(id),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '4 hours',
 started_at timestamptz,
 updated_at timestamptz not null default now(),
 check(player_b is null or player_a<>player_b),
 check(not ready_b or player_b is not null),
 check(status not in ('ready','started') or (ready_a and ready_b and player_b is not null)),
 check(first_player is null or first_player=player_a or first_player=player_b),
 check(status<>'started' or (first_player is not null and started_at is not null))
);
create index if not exists duel_rooms_a on public.duel_rooms(player_a,updated_at desc);
create index if not exists duel_rooms_b on public.duel_rooms(player_b,updated_at desc);
create table if not exists public.duel_room_rosters (
 room_id uuid not null references public.duel_rooms(id) on delete cascade,
 player_id uuid not null references public.profiles(id),
 lineup_name text not null,
 starter integer not null check(starter between 0 and 2),
 roster jsonb not null check(jsonb_typeof(roster)='array' and jsonb_array_length(roster)=3),
 locked_at timestamptz not null default now(),
 primary key(room_id,player_id)
);
alter table public.duel_rooms enable row level security;
alter table public.duel_room_rosters enable row level security;
revoke all on public.duel_rooms,public.duel_room_rosters from anon,authenticated;
grant select on public.duel_rooms to authenticated;
drop policy if exists duel_rooms_participant on public.duel_rooms;
create policy duel_rooms_participant on public.duel_rooms for select to authenticated using(auth.uid() in (player_a,player_b));
-- No direct grants on roster snapshots. The state RPC hides the opponent's choice until both lock.
create or replace function public.duel_create_room() returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid; k int;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 for k in 1..5 loop
  insert into public.duel_rooms(code,player_a) values(upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),auth.uid()) on conflict(code) do nothing returning id into rid;
  if rid is not null then return rid;end if;
 end loop;
 raise exception '無法產生房間代碼，請重試';
end $$;
create or replace function public.duel_join_room(p_code text) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 if p_code is null or upper(btrim(p_code)) !~ '^[A-F0-9]{12}$' then raise exception '房間代碼無效';end if;
 select * into r from public.duel_rooms where code=upper(btrim(p_code)) for update;
 if not found then raise exception '找不到可加入的房間';end if;
 if r.player_a=auth.uid() or r.player_b=auth.uid() then return r.id;end if;
 if r.status<>'lobby' or r.player_b is not null or r.expires_at<=now() then raise exception '找不到可加入的房間';end if;
 update public.duel_rooms set player_b=auth.uid(),updated_at=now() where id=r.id;
 return r.id;
end $$;
create or replace function public.duel_lock_roster(p_room uuid,p_lineup uuid,p_revision integer) returns void
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype; l public.duel_lineups%rowtype;
 item jsonb; ch public.duel_characters%rowtype; snapshot jsonb:='[]'; skillset jsonb; a_ready boolean; b_ready boolean;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or (r.player_a<>auth.uid() and r.player_b is distinct from auth.uid()) then raise exception '無權操作房間';end if;
 if r.status<>'lobby' or r.expires_at<=now() then raise exception '房間已鎖定或逾期';end if;
 if r.player_b is null then raise exception '等待第二位玩家加入';end if;
 if (r.player_a=auth.uid() and r.ready_a) or (r.player_b=auth.uid() and r.ready_b) then raise exception '你的編隊已鎖定';end if;
 select * into l from public.duel_lineups where id=p_lineup and player_id=auth.uid() for share;
 if not found or l.revision is distinct from p_revision then raise exception '編隊不存在或已更新，請重新整理';end if;
 perform id from public.duel_characters where id in(select (v->>'character_id')::uuid from jsonb_array_elements(l.slots) v) order by id for share;
 -- Prior lineup validation established unique names and four owned skill IDs.
 -- Reject stale/currently-disabled characters, then freeze the exact selected skills and HP.
 for item in select value from jsonb_array_elements(l.slots) loop
  select * into ch from public.duel_characters where id=(item->>'character_id')::uuid and status='active';
  if not found or ch.revision<>(item->>'character_revision')::int then raise exception '有角色已更新或停用，請回我的編隊重新確認';end if;
  select jsonb_agg(s.skill order by picked.ord) into skillset
  from jsonb_array_elements_text(item->'skill_ids') with ordinality picked(sid,ord)
  join lateral jsonb_array_elements(ch.skills) s(skill) on s.skill->>'id'=picked.sid;
  if skillset is null or jsonb_array_length(skillset)<>4 then raise exception '招式配置已失效';end if;
  snapshot:=snapshot||jsonb_build_array(jsonb_build_object('character_id',ch.id,'character_revision',ch.revision,'name',ch.name,'code',ch.code,'edition',ch.edition,'max_hp',ch.max_hp,'image_path',ch.image_path,'skills',skillset));
 end loop;
 if jsonb_array_length(snapshot)<>3 then raise exception '角色配置已失效';end if;
 insert into public.duel_room_rosters(room_id,player_id,lineup_name,starter,roster) values(r.id,auth.uid(),l.name,l.starter,snapshot);
 a_ready:=r.ready_a or r.player_a=auth.uid();b_ready:=r.ready_b or r.player_b=auth.uid();
 update public.duel_rooms set ready_a=a_ready,ready_b=b_ready,status=case when a_ready and b_ready then 'ready' else 'lobby' end,updated_at=now() where id=r.id;
end $$;
create or replace function public.duel_claim_first(p_room uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or (r.player_a<>auth.uid() and r.player_b is distinct from auth.uid()) then raise exception '無權操作房間';end if;
 if r.status='started' then return r.first_player;end if;
 if r.status<>'ready' or r.expires_at<=now() then raise exception '須雙方確認編隊且房間未過期';end if;
 update public.duel_rooms set status='started',first_player=auth.uid(),started_at=now(),updated_at=now() where id=r.id;
 return auth.uid();
end $$;
create or replace function public.duel_close_room(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 update public.duel_rooms set status='closed',updated_at=now() where id=p_room and auth.uid() in(player_a,player_b) and status<>'closed';
 if not found and not exists(select 1 from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b) and status='closed') then raise exception '無權操作房間';end if;
end $$;
create or replace function public.duel_room_state(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.duel_rooms%rowtype; rs jsonb;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b);
 if not found then raise exception '無權讀取房間';end if;
 select coalesce(jsonb_agg(jsonb_build_object('player_id',s.player_id,'lineup_name',s.lineup_name,'starter',s.starter,'roster',s.roster,'locked_at',s.locked_at) order by s.player_id),'[]'::jsonb) into rs
 from public.duel_room_rosters s where s.room_id=r.id and (s.player_id=auth.uid() or (r.ready_a and r.ready_b));
 return to_jsonb(r)||jsonb_build_object('name_a',(select display_name from public.profiles where id=r.player_a),'name_b',(select display_name from public.profiles where id=r.player_b),'rosters',rs);
end $$;
revoke all on function public.duel_create_room(),public.duel_join_room(text),public.duel_lock_roster(uuid,uuid,integer),public.duel_claim_first(uuid),public.duel_close_room(uuid),public.duel_room_state(uuid) from public,anon,authenticated;
grant execute on function public.duel_create_room(),public.duel_join_room(text),public.duel_lock_roster(uuid,uuid,integer),public.duel_claim_first(uuid),public.duel_close_room(uuid),public.duel_room_state(uuid) to authenticated;
do $$begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='duel_rooms') then alter publication supabase_realtime add table public.duel_rooms;end if;
end$$;
commit;
