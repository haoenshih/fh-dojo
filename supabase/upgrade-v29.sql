-- V2.9 base damage only. All combat mutations are authenticated, revision-checked RPCs.
begin;
alter table public.duel_rooms add column if not exists battle_phase text check(battle_phase in ('action','replace','finished','abandoned'));
alter table public.duel_rooms add column if not exists battle_revision integer not null default 0;
create table if not exists public.duel_battles (
 room_id uuid primary key references public.duel_rooms(id) on delete cascade,
 revision integer not null default 1 check(revision>0),
 turn_number integer not null default 1 check(turn_number>0),
 current_player uuid references public.profiles(id),
 phase text not null check(phase in ('action','replace','finished','abandoned')),
 winner uuid references public.profiles(id),
 state_a jsonb not null,
 state_b jsonb not null,
 updated_at timestamptz not null default now(),
 check((phase in ('action','replace'))=(current_player is not null)),
 check((phase='finished')=(winner is not null))
);
create table if not exists public.duel_battle_actions (
 room_id uuid references public.duel_battles(room_id) on delete cascade,
 revision integer not null,
 player_id uuid not null references public.profiles(id),
 turn_number integer not null,
 action text not null check(action in ('attack','swap','forced_swap','close')),
 detail jsonb not null,
 created_at timestamptz not null default now(),
 primary key(room_id,revision)
);
alter table public.duel_battles enable row level security;
alter table public.duel_battle_actions enable row level security;
revoke all on public.duel_battles,public.duel_battle_actions from anon,authenticated;
-- Private helper. Invoked only while holding the room lock, or in migration.
create or replace function public.duel_init_battle(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype; a public.duel_room_rosters%rowtype; b public.duel_room_rosters%rowtype; ha jsonb; hb jsonb;
begin
 select * into r from public.duel_rooms where id=p_room;
 if not found or r.status<>'started' or r.first_player is null or r.player_b is null then raise exception '房間還未開始';end if;
 if exists(select 1 from public.duel_battles where room_id=p_room) then return;end if;
 select * into a from public.duel_room_rosters where room_id=p_room and player_id=r.player_a;
 select * into b from public.duel_room_rosters where room_id=p_room and player_id=r.player_b;
 if a.roster is null or b.roster is null then raise exception '缺少已鎖定的編隊';end if;
 select jsonb_agg((v->>'max_hp')::int order by ord) into ha from jsonb_array_elements(a.roster) with ordinality t(v,ord);
 select jsonb_agg((v->>'max_hp')::int order by ord) into hb from jsonb_array_elements(b.roster) with ordinality t(v,ord);
 insert into public.duel_battles(room_id,current_player,phase,state_a,state_b)
 values(p_room,r.first_player,'action',jsonb_build_object('active',a.starter,'hp',ha,'blocked',null),jsonb_build_object('active',b.starter,'hp',hb,'blocked',null));
 update public.duel_rooms set battle_phase='action',battle_revision=1,updated_at=now() where id=p_room;
end $$;
revoke all on function public.duel_init_battle(uuid) from public,anon,authenticated;
create or replace function public.duel_claim_first(p_room uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or (r.player_a<>auth.uid() and r.player_b is distinct from auth.uid()) then raise exception '無權操作房間';end if;
 if r.status='started' then perform public.duel_init_battle(p_room);return r.first_player;end if;
 if r.status<>'ready' or r.expires_at<=now() then raise exception '須雙方確認編隊且房間未過期';end if;
 update public.duel_rooms set status='started',first_player=auth.uid(),started_at=now(),updated_at=now() where id=r.id;
 perform public.duel_init_battle(p_room);return auth.uid();
end $$;
-- Existing V2.8 started rooms had no HP activity; initialize from the frozen rosters.
do $$declare rid uuid;begin for rid in select id from public.duel_rooms where status='started' loop perform public.duel_init_battle(rid);end loop;end$$;
create or replace function public.duel_battle_act(p_room uuid,p_expected_revision integer,p_action text,p_skill_id text default null,p_success boolean default null,p_slot integer default null) returns integer
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype; b public.duel_battles%rowtype;
 own jsonb; opp jsonb; own_roster jsonb; opp_roster jsonb; chr jsonb; target jsonb; sk jsonb;
 is_a boolean; other_id uuid; self_index int; other_index int; hp_before int; hp_after int; dmg int;
 next_player uuid; next_phase text; next_winner uuid; next_turn int; detail jsonb; alive boolean;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or (r.player_a<>auth.uid() and r.player_b is distinct from auth.uid()) then raise exception '無權操作房間';end if;
 if r.status<>'started' then raise exception '房間尚未開始或已關閉';end if;
 select * into b from public.duel_battles where room_id=p_room for update;
 if not found or b.phase not in ('action','replace') then raise exception '對戰已結束或未初始化';end if;
 if b.revision is distinct from p_expected_revision then raise exception '戰況已更新，請同步後再操作';end if;
 if b.current_player is distinct from auth.uid() then raise exception '目前不是你的操作回合';end if;
 is_a:=r.player_a=auth.uid();
 own:=case when is_a then b.state_a else b.state_b end;opp:=case when is_a then b.state_b else b.state_a end;
 other_id:=case when is_a then r.player_b else r.player_a end;
 select roster into own_roster from public.duel_room_rosters where room_id=p_room and player_id=auth.uid();
 select roster into opp_roster from public.duel_room_rosters where room_id=p_room and player_id=other_id;
 self_index:=(own->>'active')::int;other_index:=(opp->>'active')::int;
 chr:=own_roster->self_index;target:=opp_roster->other_index;
 next_player:=other_id;next_phase:='action';next_winner:=null;next_turn:=b.turn_number+1;
 if p_action='attack' then
  if b.phase<>'action' or p_success is null or p_skill_id is null or p_slot is not null or (own->'hp'->>self_index)::int<=0 or (opp->'hp'->>other_index)::int<=0 then raise exception '目前不能執行攻擊';end if;
  select v into sk from jsonb_array_elements(chr->'skills') v where v->>'id'=p_skill_id;
  if not found then raise exception '招式不屬於目前上場角色';end if;
  if own->>'blocked'=p_skill_id then raise exception '招式冷卻中，必須經過另一次我方行動';end if;
  hp_before:=(opp->'hp'->>other_index)::int;dmg:=case when p_success then least(hp_before,(sk->>'damage')::int) else 0 end;hp_after:=hp_before-dmg;
  -- A different action (including a failed skill) replaces the previous one-turn cooldown.
  own:=jsonb_set(own,'{blocked}',to_jsonb(p_skill_id),true);
  opp:=jsonb_set(opp,array['hp',other_index::text],to_jsonb(hp_after));
  detail:=jsonb_build_object('character',chr->>'name','target',target->>'name','skill',sk->>'name','skill_id',p_skill_id,'success',p_success,'damage',dmg,'hp_before',hp_before,'hp_after',hp_after,'knockout',hp_after=0);
  if hp_after=0 then
   select exists(select 1 from jsonb_array_elements_text(opp->'hp') h where h::int>0) into alive;
   if alive then next_phase:='replace';else next_phase:='finished';next_winner:=auth.uid();next_player:=null;next_turn:=b.turn_number;end if;
  end if;
 elsif p_action in ('swap','forced_swap') then
  if p_skill_id is not null or p_success is not null or p_slot is null or p_slot not between 0 and 2 or p_slot=self_index or (own->'hp'->>p_slot)::int<=0 then raise exception '替換角色無效';end if;
  if p_action='swap' and (b.phase<>'action' or (own->'hp'->>self_index)::int<=0) then raise exception '目前不能主動交換';end if;
  if p_action='forced_swap' and (b.phase<>'replace' or (own->'hp'->>self_index)::int<>0) then raise exception '目前不需要強制替換';end if;
  own:=jsonb_set(jsonb_set(own,'{active}',to_jsonb(p_slot)),'{blocked}','null'::jsonb);
  detail:=jsonb_build_object('from',chr->>'name','to',own_roster->p_slot->>'name','slot',p_slot,'hp',(own->'hp'->>p_slot)::int);
  if p_action='forced_swap' then next_player:=auth.uid();next_turn:=b.turn_number;end if;
 else raise exception '未知戰鬥動作';end if;
 update public.duel_battles set revision=b.revision+1,turn_number=next_turn,current_player=next_player,phase=next_phase,winner=next_winner,state_a=case when is_a then own else opp end,state_b=case when is_a then opp else own end,updated_at=now() where room_id=p_room;
 insert into public.duel_battle_actions(room_id,revision,player_id,turn_number,action,detail) values(p_room,b.revision+1,auth.uid(),b.turn_number,p_action,detail);
 update public.duel_rooms set battle_revision=b.revision+1,battle_phase=next_phase,updated_at=now() where id=p_room;
 return b.revision+1;
end $$;
revoke all on function public.duel_battle_act(uuid,integer,text,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.duel_battle_act(uuid,integer,text,text,boolean,integer) to authenticated;
-- Closing a battle is abandonment, never a victory. Preserve completed results.
create or replace function public.duel_close_room(p_room uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype; b public.duel_battles%rowtype;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b) for update;
 if not found then raise exception '無權操作房間';end if;
 if r.status='closed' then return;end if;
 select * into b from public.duel_battles where room_id=p_room for update;
 if found and b.phase in ('action','replace') then
  update public.duel_battles set phase='abandoned',current_player=null,revision=b.revision+1,updated_at=now() where room_id=p_room;
  insert into public.duel_battle_actions(room_id,revision,player_id,turn_number,action,detail) values(p_room,b.revision+1,auth.uid(),b.turn_number,'close','{}');
  update public.duel_rooms set status='closed',battle_phase='abandoned',battle_revision=b.revision+1,updated_at=now() where id=p_room;
 else update public.duel_rooms set status='closed',updated_at=now() where id=p_room;end if;
end $$;
create or replace function public.duel_room_state(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.duel_rooms%rowtype; rs jsonb; bt jsonb; actions jsonb;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b);
 if not found then raise exception '無權讀取房間';end if;
 select coalesce(jsonb_agg(jsonb_build_object('player_id',s.player_id,'lineup_name',s.lineup_name,'starter',s.starter,'roster',s.roster,'locked_at',s.locked_at) order by s.player_id),'[]'::jsonb) into rs
 from public.duel_room_rosters s where s.room_id=r.id and (s.player_id=auth.uid() or (r.ready_a and r.ready_b));
 select to_jsonb(b) into bt from public.duel_battles b where b.room_id=p_room;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.revision desc),'[]'::jsonb) into actions from (select revision,player_id,turn_number,action,detail,created_at from public.duel_battle_actions where room_id=p_room order by revision desc limit 30)x;
 return to_jsonb(r)||jsonb_build_object('name_a',(select display_name from public.profiles where id=r.player_a),'name_b',(select display_name from public.profiles where id=r.player_b),'rosters',rs,'battle',bt,'recent_actions',actions);
end $$;
-- Replace preserves the prior restricted execute grants; explicitly enforce.
revoke all on function public.duel_claim_first(uuid),public.duel_close_room(uuid),public.duel_room_state(uuid) from public,anon,authenticated;
grant execute on function public.duel_claim_first(uuid),public.duel_close_room(uuid),public.duel_room_state(uuid) to authenticated;
commit;
