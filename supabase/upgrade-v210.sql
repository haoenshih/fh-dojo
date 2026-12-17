-- V2.10: base and extra effects. Only explicit, testable semantics are automated.
begin;
alter table public.duel_battles add column if not exists engine_version integer not null default 1;
alter table public.duel_battles alter column engine_version set default 2;
alter table public.duel_battles add column if not exists resume_player uuid references public.profiles(id);
alter table public.duel_battles drop constraint if exists duel_battles_phase_check;
alter table public.duel_battles add constraint duel_battles_phase_check check(phase in ('action','replace','finished','abandoned','draw'));
alter table public.duel_rooms drop constraint if exists duel_rooms_battle_phase_check;
alter table public.duel_rooms add constraint duel_rooms_battle_phase_check check(battle_phase in ('action','replace','finished','abandoned','draw'));
-- Retain legacy behavior for existing V2.9 rooms. New rooms must use the effect RPC.
do $$begin if to_regprocedure('public.duel_battle_act_legacy(uuid,integer,text,text,boolean,integer)') is null then alter function public.duel_battle_act(uuid,integer,text,text,boolean,integer) rename to duel_battle_act_legacy;end if;end$$;
revoke all on function public.duel_battle_act_legacy(uuid,integer,text,text,boolean,integer) from public,anon,authenticated;
create or replace function public.duel_battle_act(p_room uuid,p_expected_revision integer,p_action text,p_skill_id text default null,p_success boolean default null,p_slot integer default null) returns integer
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id where r.id=p_room and auth.uid() in(r.player_a,r.player_b) and b.engine_version=1) then raise exception '請更新至 V2.10 戰鬥介面';end if;
 return public.duel_battle_act_legacy(p_room,p_expected_revision,p_action,p_skill_id,p_success,p_slot);
end $$;
revoke all on function public.duel_battle_act(uuid,integer,text,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.duel_battle_act(uuid,integer,text,text,boolean,integer) to authenticated;

-- Damage after additive percent reduction, then FIFO shield absorption. HP cannot go below zero.
create or replace function public.duel_fx_damage(st jsonb,p_slot int,amount int) returns jsonb language plpgsql set search_path='' as $$
declare e jsonb; arr jsonb:='[]'; red int; remaining int; used int; hp int;
begin
 hp:=(st->'hp'->>p_slot)::int;
 if hp<=0 then return st;end if;
 select least(100,coalesce(sum((v->>'amount')::int),0))::int into red from jsonb_array_elements(coalesce(st->'effects','[]')) v where v->>'type'='reduce' and (v->>'slot')::int=p_slot;
 remaining:=floor(amount::numeric*(100-red)/100)::int;
 for e in select value from jsonb_array_elements(coalesce(st->'effects','[]')) loop
  if e->>'type'='shield' and (e->>'slot')::int=p_slot then
   used:=least(remaining,(e->>'amount')::int);remaining:=remaining-used;e:=jsonb_set(e,'{amount}',to_jsonb((e->>'amount')::int-used));
   if (e->>'amount')::int=0 then continue;end if;
  end if;
  arr:=arr||jsonb_build_array(e);
 end loop;
 st:=jsonb_set(st,'{effects}',arr,true);
 return jsonb_set(st,array['hp',p_slot::text],to_jsonb(greatest(0,hp-remaining)));
end $$;
create or replace function public.duel_fx_heal(st jsonb,roster jsonb,p_slot int,amount int) returns jsonb language plpgsql set search_path='' as $$
declare hp int; maxhp int;
begin
 hp:=(st->'hp'->>p_slot)::int;maxhp:=(roster->p_slot->>'max_hp')::int;
 if hp<=0 then return st;end if;
 return jsonb_set(st,array['hp',p_slot::text],to_jsonb(least(maxhp,hp+amount)));
end $$;
-- Duration 0 is instantaneous. Positive status duration counts affected side's own consumed actions.
create or replace function public.duel_fx_apply(st jsonb,roster jsonb,p_slot int,e jsonb) returns jsonb language plpgsql set search_path='' as $$
declare typ text:=e->>'type';amount int:=(e->>'amount')::int;dur int:=(e->>'duration')::int;
begin
 if typ in ('damage','heal','reset_cooldown') then
  if dur<>0 then raise exception '即時效果的持續回合必須為 0';end if;
 elsif typ in ('shield','reduce','lock_swap','ongoing_damage','ongoing_heal') then
  if dur<1 then raise exception '持續效果至少 1 回合';end if;
  if typ='reduce' and amount>100 then raise exception '減傷百分比不可超過 100';end if;
 else raise exception '尚未定義的效果：%。請調整角色規則後重新建立房間',typ;end if;
 if (st->'hp'->>p_slot)::int<=0 then return st;end if;
 if typ='damage' then return public.duel_fx_damage(st,p_slot,amount);
 elsif typ='heal' then return public.duel_fx_heal(st,roster,p_slot,amount);
 elsif typ='reset_cooldown' then
  if (st->>'active')::int=p_slot then return jsonb_set(st,'{blocked}','null'::jsonb);end if;return st;
 else return jsonb_set(st,'{effects}',coalesce(st->'effects','[]')||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'type',typ,'slot',p_slot,'amount',amount,'remaining',dur)),true);
 end if;
end $$;
-- Existing statuses tick and age at the affected owner's next completed action; newly applied statuses do not.
create or replace function public.duel_fx_tick(st jsonb,roster jsonb,old_effects jsonb) returns jsonb language plpgsql set search_path='' as $$
declare e jsonb; cur jsonb; arr jsonb:='[]'; i int;
begin
 for e in select value from jsonb_array_elements(old_effects) loop
  i:=(e->>'slot')::int;
  if (st->'hp'->>i)::int<=0 then continue;end if;
  if e->>'type'='ongoing_damage' then st:=public.duel_fx_damage(st,i,(e->>'amount')::int);
  elsif e->>'type'='ongoing_heal' then st:=public.duel_fx_heal(st,roster,i,(e->>'amount')::int);end if;
 end loop;
 for cur in select value from jsonb_array_elements(coalesce(st->'effects','[]')) loop
  if (st->'hp'->>(cur->>'slot')::int)::int<=0 then continue;end if;
  if exists(select 1 from jsonb_array_elements(old_effects) x where x->>'id'=cur->>'id') then cur:=jsonb_set(cur,'{remaining}',to_jsonb((cur->>'remaining')::int-1));end if;
  if (cur->>'remaining')::int>0 then arr:=arr||jsonb_build_array(cur);end if;
 end loop;
 return jsonb_set(st,'{effects}',arr,true);
end $$;
revoke all on function public.duel_fx_damage(jsonb,int,int),public.duel_fx_heal(jsonb,jsonb,int,int),public.duel_fx_apply(jsonb,jsonb,int,jsonb),public.duel_fx_tick(jsonb,jsonb,jsonb) from public,anon,authenticated;

create or replace function public.duel_battle_effect_act(p_room uuid,p_expected_revision integer,p_action text,p_skill_id text default null,p_success boolean default null,p_slot integer default null,p_dice boolean default null,p_choices jsonb default '{}'::jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;b public.duel_battles%rowtype;
 own jsonb;opp jsonb;own_roster jsonb;opp_roster jsonb;chr jsonb;sk jsonb;target jsonb;
 is_a boolean;other_id uuid;self_index int;other_index int;hp_before int;hp_after int;dmg int;
 next_player uuid;next_phase text;next_winner uuid;next_turn int;resume uuid;detail jsonb;
 old_effects jsonb;section text;e jsonb;ordinal bigint;choice jsonb;key text;targets int[];i int;target_own boolean;st jsonb;roster jsonb;
 own_alive boolean;opp_alive boolean;own_ko boolean;opp_ko boolean;effect_log jsonb:='[]';used_keys text[]:='{}';
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or (r.player_a<>auth.uid() and r.player_b is distinct from auth.uid()) then raise exception '無權操作房間';end if;
 if r.status<>'started' then raise exception '房間尚未開始或已關閉';end if;
 select * into b from public.duel_battles where room_id=p_room for update;
 if not found or b.phase not in ('action','replace') then raise exception '對戰已結束或未初始化';end if;
 if b.revision is distinct from p_expected_revision or b.current_player is distinct from auth.uid() then raise exception '戰況已更新或非你的回合';end if;
 if jsonb_typeof(p_choices) is distinct from 'object' then raise exception '效果確認格式錯誤';end if;
 if b.engine_version=1 then
  if p_dice is not null or p_choices<>'{}'::jsonb then raise exception '舊房間僅支援基礎傷害';end if;
  return public.duel_battle_act_legacy(p_room,p_expected_revision,p_action,p_skill_id,p_success,p_slot);
 end if;
 is_a:=r.player_a=auth.uid();own:=case when is_a then b.state_a else b.state_b end;opp:=case when is_a then b.state_b else b.state_a end;other_id:=case when is_a then r.player_b else r.player_a end;
 select q.roster into own_roster from public.duel_room_rosters q where room_id=p_room and player_id=auth.uid();
 select q.roster into opp_roster from public.duel_room_rosters q where room_id=p_room and player_id=other_id;
 self_index:=(own->>'active')::int;other_index:=(opp->>'active')::int;chr:=own_roster->self_index;target:=opp_roster->other_index;
 old_effects:=coalesce(own->'effects','[]');next_turn:=b.turn_number+1;resume:=other_id;
 if p_action='attack' then
  if b.phase<>'action' or p_success is null or p_skill_id is null or p_slot is not null or (own->'hp'->>self_index)::int<=0 or (opp->'hp'->>other_index)::int<=0 then raise exception '目前不能執行攻擊';end if;
  select v into sk from jsonb_array_elements(chr->'skills') v where v->>'id'=p_skill_id;
  if not found or own->>'blocked'=p_skill_id then raise exception '招式無效或冷卻中';end if;
  own:=jsonb_set(own,'{blocked}',to_jsonb(p_skill_id),true);hp_before:=(opp->'hp'->>other_index)::int;
  if not p_success then
   if p_dice is not null or p_choices<>'{}'::jsonb then raise exception '招式失敗不得執行效果判定';end if;dmg:=0;
  else
   if (jsonb_array_length(sk->'extra_effects')>0)<>(p_dice is not null) then raise exception '請依招式設定確認實體骰子';end if;
   opp:=public.duel_fx_damage(opp,other_index,(sk->>'damage')::int);dmg:=hp_before-(opp->'hp'->>other_index)::int;
   foreach section in array array['base_effects','extra_effects'] loop
    if section='extra_effects' and p_dice is distinct from true then continue;end if;
    for e,ordinal in select value,ord from jsonb_array_elements(sk->section) with ordinality a(value,ord) loop
     key:=section||':'||(ordinal-1);choice:=p_choices->key;used_keys:=array_append(used_keys,key);
     if btrim(e->>'condition')<>'' then
      if jsonb_typeof(choice->'apply') is distinct from 'boolean' then raise exception '必須確認效果觸發條件';end if;
      if not (choice->>'apply')::boolean then effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',e->>'type','skipped',true,'reason','條件不成立'));continue;end if;
     elsif choice ? 'apply' and choice->>'apply'<>'true' then raise exception '無條件效果不可略過';end if;
     target_own:=e->>'target' in ('self','own_reserve','own_team');
     st:=case when target_own then own else opp end;roster:=case when target_own then own_roster else opp_roster end;
     if e->>'target' in ('own_reserve','opponent_reserve') then
      -- No available reserve means effect fizzles, otherwise the selected slot must be surviving and benched.
      if not exists(select 1 from generate_series(0,2) n where n<>(st->>'active')::int and (st->'hp'->>n)::int>0) then effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',e->>'type','skipped',true,'reason','沒有存活備戰角色'));continue;end if;
      if jsonb_typeof(choice->'slot') is distinct from 'number' or (choice->>'slot') !~ '^[0-2]$' then raise exception '請選擇備戰角色';end if;
      i:=(choice->>'slot')::int;if i=(st->>'active')::int or (st->'hp'->>i)::int<=0 then raise exception '備戰目標不合法';end if;targets:=array[i];
     elsif e->>'target' in ('own_team','opponent_team') then targets:=array[0,1,2];
     else targets:=array[(st->>'active')::int];end if;
     foreach i in array targets loop
      st:=public.duel_fx_apply(st,roster,i,e);
      effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',e->>'type','target',roster->i->>'name','amount',e->'amount','hp',(st->'hp'->>i)::int));
     end loop;
     if target_own then own:=st;else opp:=st;end if;
    end loop;
   end loop;
   if exists(select 1 from jsonb_object_keys(p_choices) k where not(k=any(used_keys))) then raise exception '提交了未觸發的效果';end if;
  end if;
  hp_after:=(opp->'hp'->>other_index)::int;
  detail:=jsonb_build_object('character',chr->>'name','target',target->>'name','skill',sk->>'name','skill_id',p_skill_id,'success',p_success,'dice',p_dice,'damage',dmg,'hp_before',hp_before,'hp_after',hp_after,'knockout',hp_after=0,'effects',effect_log);
 elsif p_action in ('swap','forced_swap') then
  if p_skill_id is not null or p_success is not null or p_dice is not null or p_choices<>'{}'::jsonb or p_slot is null or p_slot not between 0 and 2 or p_slot=self_index or (own->'hp'->>p_slot)::int<=0 then raise exception '替換角色無效';end if;
  if p_action='swap' and (b.phase<>'action' or (own->'hp'->>self_index)::int<=0 or exists(select 1 from jsonb_array_elements(old_effects) x where x->>'type'='lock_swap' and (x->>'slot')::int=self_index)) then raise exception '目前無法主動交換';end if;
  if p_action='forced_swap' and (b.phase<>'replace' or (own->'hp'->>self_index)::int<>0) then raise exception '目前不需要強制替換';end if;
  own:=jsonb_set(jsonb_set(own,'{active}',to_jsonb(p_slot)),'{blocked}','null'::jsonb);detail:=jsonb_build_object('from',chr->>'name','to',own_roster->p_slot->>'name','slot',p_slot,'hp',(own->'hp'->>p_slot)::int);
  if p_action='forced_swap' then resume:=coalesce(b.resume_player,auth.uid());next_turn:=b.turn_number;end if;
 else raise exception '未知戰鬥動作';end if;
 if p_action<>'forced_swap' then own:=public.duel_fx_tick(own,own_roster,old_effects);end if;
 detail:=detail||jsonb_build_object('own_hp',own->'hp','opponent_hp',opp->'hp');
 select exists(select 1 from jsonb_array_elements_text(own->'hp') v where v::int>0) into own_alive;
 select exists(select 1 from jsonb_array_elements_text(opp->'hp') v where v::int>0) into opp_alive;
 own_ko:=(own->'hp'->>(own->>'active')::int)::int=0;opp_ko:=(opp->'hp'->>(opp->>'active')::int)::int=0;
 next_phase:='action';next_player:=resume;next_winner:=null;
 if not own_alive and not opp_alive then next_phase:='draw';next_player:=null;next_turn:=b.turn_number;
 elsif not own_alive or not opp_alive then next_phase:='finished';next_player:=null;next_winner:=case when own_alive then auth.uid() else other_id end;next_turn:=b.turn_number;
 elsif own_ko or opp_ko then next_phase:='replace';next_player:=case when own_ko and opp_ko then resume when own_ko then auth.uid() else other_id end;end if;
 update public.duel_battles set revision=b.revision+1,turn_number=next_turn,current_player=next_player,phase=next_phase,winner=next_winner,resume_player=case when next_phase='replace' then resume else null end,state_a=case when is_a then own else opp end,state_b=case when is_a then opp else own end,updated_at=now() where room_id=p_room;
 insert into public.duel_battle_actions(room_id,revision,player_id,turn_number,action,detail) values(p_room,b.revision+1,auth.uid(),b.turn_number,p_action,detail);
 update public.duel_rooms set battle_revision=b.revision+1,battle_phase=next_phase,updated_at=now() where id=p_room;
 return b.revision+1;
end $$;
revoke all on function public.duel_battle_effect_act(uuid,integer,text,text,boolean,integer,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.duel_battle_effect_act(uuid,integer,text,text,boolean,integer,boolean,jsonb) to authenticated;
commit;
