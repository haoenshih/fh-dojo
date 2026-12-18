-- FH V2.39–2.41: catalog attributes, snapshot-based weakness, character mastery.
begin;
alter table public.duel_characters add column if not exists weakness text check(weakness in('草','火','水','雷','無','超','格','惡','鋼','飛','龍'));
alter table public.duel_characters add column if not exists weakness_icon_path text check(weakness_icon_path ~ '^[0-9a-f-]{36}\.(png|jpg|webp)$');
alter table public.duel_characters add column if not exists mastery_theme text check(mastery_theme in('草','火','水','雷','無','超','格','惡','鋼','飛','龍'));
alter table public.duel_characters add column if not exists mastery_effect_path text check(mastery_effect_path ~ '^[0-9a-f-]{36}\.(png|jpg|webp)$');
grant insert(weakness,weakness_icon_path,mastery_theme,mastery_effect_path),update(weakness,weakness_icon_path,mastery_theme,mastery_effect_path) on public.duel_characters to authenticated;
create or replace function public.fh_duel_element_validate() returns trigger language plpgsql set search_path='' as $$
declare s jsonb;
begin
 for s in select value from jsonb_array_elements(new.skills) loop
 if s->>'element' is not null and (jsonb_typeof(s->'element')<>'string' or s->>'element' not in('草','火','水','雷','無','超','格','惡','鋼','飛','龍')) then raise exception '不支援的技能屬性';end if;
 if s->>'element_icon_path' is not null and (jsonb_typeof(s->'element_icon_path')<>'string' or s->>'element_icon_path' !~ '^[0-9a-f-]{36}\.(png|jpg|webp)$') then raise exception '技能屬性圖示格式不合法';end if;
 end loop;return new;
end$$;
drop trigger if exists fh_duel_elements on public.duel_characters;
create trigger fh_duel_elements before insert or update on public.duel_characters for each row execute function public.fh_duel_element_validate();

create table if not exists public.fh_mastery_config(
 singleton boolean primary key default true check(singleton),xp_per_level int not null default 1000 check(xp_per_level between 1 and 1000000),
 max_level int not null default 100 check(max_level between 7 and 1000),milestones int[] not null default array[1,10,20,30,50,70,100],
 appearance_xp int not null default 30,win_xp int not null default 50,skill_xp int not null default 5,dice_xp int not null default 10,ko_xp int not null default 20,
 formal_xp int not null default 100,champion_xp int not null default 300,action_cap int not null default 20 check(action_cap between 1 and 100),
 check(appearance_xp between 0 and 10000 and win_xp between 0 and 10000 and skill_xp between 0 and 10000 and dice_xp between 0 and 10000 and ko_xp between 0 and 10000 and formal_xp between 0 and 10000 and champion_xp between 0 and 10000),
 check(array_length(milestones,1)=7 and milestones[1]=1 and milestones[1]<milestones[2] and milestones[2]<milestones[3] and milestones[3]<milestones[4] and milestones[4]<milestones[5] and milestones[5]<milestones[6] and milestones[6]<milestones[7] and milestones[7]<=max_level and array_position(milestones,null) is null)
);
insert into public.fh_mastery_config(singleton) values(true) on conflict do nothing;
alter table public.fh_mastery_config enable row level security;
revoke all on public.fh_mastery_config from public,anon,authenticated;
grant select on public.fh_mastery_config to authenticated;
grant update(xp_per_level,max_level,milestones,appearance_xp,win_xp,skill_xp,dice_xp,ko_xp,formal_xp,champion_xp,action_cap) on public.fh_mastery_config to authenticated;
drop policy if exists fh_mastery_admin_read on public.fh_mastery_config;
create policy fh_mastery_admin_read on public.fh_mastery_config for select to authenticated using(public.is_owner());
drop policy if exists fh_mastery_admin_update on public.fh_mastery_config;
create policy fh_mastery_admin_update on public.fh_mastery_config for update to authenticated using(public.is_owner()) with check(public.is_owner());
create table if not exists public.fh_mastery_favorites(player_id uuid primary key references public.profiles(id) on delete cascade,character_id uuid references public.duel_characters(id) on delete cascade);
alter table public.fh_mastery_favorites enable row level security;
revoke all on public.fh_mastery_favorites from public,anon,authenticated;

-- The official room must be active and its corresponding physical match confirmed.
-- Casual rooms follow established eligibility (both performed attacks, max 3 per pair/day).
create or replace function public.fh_mastery_totals(p_player uuid)
returns table(character_id uuid,appearances bigint,wins bigint,successes bigint,dice_successes bigint,kos bigint,xp bigint,level int,tier int)
language sql stable security definer set search_path='' as $$
with cfg as(select * from public.fh_mastery_config),
 games as materialized (
 select r.id room_id,r.player_a,r.player_b,b.winner,s.starter,s.roster,m.event_id,e.champion,e.status event_status
 from public.duel_room_rosters s join public.duel_rooms r on r.id=s.room_id join public.duel_battles b on b.room_id=r.id
 left join public.fh_event_duels f on f.room_id=r.id left join public.matches m on m.id=f.match_id left join public.events e on e.id=m.event_id
 where s.player_id=p_player and r.started_at is not null and b.phase in('finished','draw') and not b.referee_paused
 and ((f.active is true and m.status='done' and m.winner=b.winner and b.phase='finished') or (f.room_id is null and exists(select 1 from public.duel_rating_matches x where x.room_id=r.id)))
 and not exists(select 1 from public.fh_competition_reviews v where v.decision='exclude' and ((v.source='formal' and v.game_id=m.id) or(v.source='casual' and v.game_id=r.id)))
 ),
 actions as materialized(select a.room_id,a.action,a.detail,a.revision from public.duel_battle_actions a join games g on g.room_id=a.room_id where a.player_id=p_player and not exists(select 1 from public.duel_review_audit u where u.room_id=a.room_id and u.action='undo' and u.target_revision=a.revision)),
 appearances as (select room_id,starter slot from games union select room_id,(detail->>'slot')::int from actions where action in('swap','forced_swap') and detail->>'slot' in('0','1','2')),
 picks as materialized (select g.room_id,g.winner,g.event_id,g.champion,g.event_status,(g.roster->a.slot->>'character_id')::uuid cid,g.roster->a.slot->>'name' char_name from games g join appearances a using(room_id)),
 action_points as(select p.cid,p.room_id,least(cfg.action_cap,count(*) filter(where a.detail->>'success'='true')) successes,least(cfg.action_cap,count(*) filter(where a.detail->>'success'='true' and a.detail->>'dice'='true')) dice_successes,count(*) filter(where a.detail->>'success'='true' and a.detail->>'knockout'='true') kos from picks p cross join cfg left join actions a on a.room_id=p.room_id and a.action='attack' and (a.detail->>'character_id'=p.cid::text or (a.detail->>'character_id' is null and a.detail->>'character'=p.char_name)) group by p.cid,p.room_id,cfg.action_cap),
 totals as(select p.cid,count(*) appearances,count(*) filter(where p.winner=p_player) wins,coalesce(sum(a.successes),0)::bigint successes,coalesce(sum(a.dice_successes),0)::bigint dice_successes,coalesce(sum(a.kos),0)::bigint kos,count(distinct p.event_id) official,count(distinct p.event_id) filter(where p.event_status='finished' and p.champion=p_player) championships from picks p join action_points a using(cid,room_id) group by p.cid),
 points as(select t.*,t.appearances*c.appearance_xp+t.wins*c.win_xp+t.successes*c.skill_xp+t.dice_successes*c.dice_xp+t.kos*c.ko_xp+t.official*c.formal_xp+t.championships*c.champion_xp xp,c.max_level,c.xp_per_level,c.milestones from totals t cross join cfg c),
 levels as(select *,least(max_level,1+xp/xp_per_level)::int lv from points)
 select cid,appearances,wins,successes,dice_successes,kos,xp,lv,(select count(*)::int-1 from unnest(milestones) m where m<=lv) from levels
$$;
revoke all on function public.fh_mastery_totals(uuid) from public,anon,authenticated;
create or replace function public.fh_character_mastery(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles p where p.id=p_player) then raise exception '請登入並選擇玩家';end if;
 return jsonb_build_object('favorite',(select character_id from public.fh_mastery_favorites where player_id=p_player),
 'xp_per_level',(select xp_per_level from public.fh_mastery_config),'max_level',(select max_level from public.fh_mastery_config),'milestones',(select milestones from public.fh_mastery_config),
 'characters',coalesce((select jsonb_agg(to_jsonb(x) order by x.xp desc,x.name,x.character_id) from (select c.id character_id,c.name,c.code,c.edition,c.image_path,c.weakness,c.weakness_icon_path,c.mastery_theme,c.mastery_effect_path,coalesce(t.xp,0) xp,coalesce(t.level,1) level,coalesce(t.tier,0) tier,coalesce(t.appearances,0) appearances,coalesce(t.wins,0) wins,coalesce(t.successes,0) successes,coalesce(t.dice_successes,0) dice_successes,coalesce(t.kos,0) kos from public.duel_characters c left join public.fh_mastery_totals(p_player)t on c.id=t.character_id where c.status in('active','banned') and (p_player=auth.uid() or t.appearances>0 or c.id=(select character_id from public.fh_mastery_favorites where player_id=p_player)) order by coalesce(t.xp,0) desc,c.name,c.id limit 500)x),'[]'));
end$$;
create or replace function public.fh_mastery_favorite(p_character uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 if p_character is null then delete from public.fh_mastery_favorites where player_id=auth.uid();return;end if;
 if not exists(select 1 from public.duel_characters where id=p_character and status in('active','banned')) then raise exception '角色不存在或未公開';end if;
 insert into public.fh_mastery_favorites values(auth.uid(),p_character) on conflict(player_id) do update set character_id=excluded.character_id;
end$$;
revoke all on function public.fh_character_mastery(uuid),public.fh_mastery_favorite(uuid) from public,anon,authenticated;
grant execute on function public.fh_character_mastery(uuid),public.fh_mastery_favorite(uuid) to authenticated;

-- Decorate the already validated roster at insertion; old rooms retain historic rules.
create or replace function public.fh_mastery_freeze_roster() returns trigger language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 select jsonb_agg(c.item||jsonb_build_object('weakness',x.weakness,'weakness_icon_path',x.weakness_icon_path,'mastery_theme',coalesce(x.mastery_theme,c.item->'skills'->0->>'element','無'),'mastery_effect_path',x.mastery_effect_path,'mastery_level',coalesce(t.level,1),'mastery_tier',coalesce(t.tier,0)) order by c.ord)
 into result from jsonb_array_elements(new.roster) with ordinality c(item,ord) join public.duel_characters x on x.id=(c.item->>'character_id')::uuid left join public.fh_mastery_totals(new.player_id)t on t.character_id=x.id;
 if jsonb_array_length(result) is distinct from 3 then raise exception '角色快照不完整';end if;
 new.roster:=result;return new;
end$$;
drop trigger if exists fh_mastery_roster on public.duel_room_rosters;
create trigger fh_mastery_roster before insert on public.duel_room_rosters for each row execute function public.fh_mastery_freeze_roster();
revoke all on function public.fh_mastery_freeze_roster(),public.fh_duel_element_validate() from public,anon,authenticated;

create or replace function public.duel_battle_effect_act(p_room uuid,p_expected_revision integer,p_action text,p_skill_id text default null,p_success boolean default null,p_slot integer default null,p_dice boolean default null,p_choices jsonb default '{}'::jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;b public.duel_battles%rowtype;
 own jsonb;opp jsonb;own_roster jsonb;opp_roster jsonb;chr jsonb;sk jsonb;target jsonb;
 is_a boolean;other_id uuid;self_index int;other_index int;hp_before int;hp_after int;dmg int;weak_bonus int:=0;weak_actual int:=0;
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
   -- Weakness adds a fixed 20 after the skill and dice effects resolve. No bonus on a failed skill.
   if sk->>'element' is not null and sk->>'element'=target->>'weakness' then
    weak_bonus:=20;weak_actual:=least(20,(opp->'hp'->>other_index)::int);
    opp:=jsonb_set(opp,array['hp',other_index::text],to_jsonb((opp->'hp'->>other_index)::int-weak_actual));
   end if;
  end if;
  hp_after:=(opp->'hp'->>other_index)::int;
  detail:=jsonb_build_object('character',chr->>'name','character_id',chr->>'character_id','element',sk->>'element','weakness_bonus',weak_bonus,'weakness_damage',weak_actual,'total_hp_delta',hp_before-hp_after,'target',target->>'name','skill',sk->>'name','skill_id',p_skill_id,'success',p_success,'dice',p_dice,'damage',dmg,'hp_before',hp_before,'hp_after',hp_after,'knockout',hp_after=0,'effects',effect_log);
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

-- Placement competition points: opt in before start, never guess bronze/fourth.
alter table public.events add column if not exists prize_pool int not null default 0 check(prize_pool in(0,50,100));
alter table public.events add column if not exists prize_awards jsonb not null default '[]';
alter table public.events add column if not exists prize_bronze jsonb;
alter table public.events add column if not exists prize_awarded_at timestamptz;
create or replace function public.fh_prize_event_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if new.prize_pool<>0 and (new.sport not in('戰鬥陀螺','PLAKORO寶可骰') or new.participant_mode<>'individual' or new.format<>'single' or new.revival_enabled or new.capacity<>case when new.prize_pool=50 then 16 else 32 end) then raise exception '獎分僅支援16／32人足額個人單淘汰、禁用復活券';end if;
 if tg_op='INSERT' and (new.prize_awards<>'[]'::jsonb or new.prize_bronze is not null or new.prize_awarded_at is not null) then raise exception '不可直接寫入賽事獎分';end if;
 if tg_op='UPDATE' and old.prize_pool is distinct from new.prize_pool and old.status<>'open' then raise exception '開賽後不可更改排名獎分';end if;
 if tg_op='UPDATE' and new.status='running' and old.status='open' and new.prize_pool<>0 and (select count(*) from public.entries x where x.event_id=new.id and x.checked_in)<>new.capacity then raise exception '排名獎分賽事須足額報到；不足時請先停用獎分';end if;
 return new;
end$$;
drop trigger if exists fh_prize_guard on public.events;
create trigger fh_prize_guard before insert or update on public.events for each row execute function public.fh_prize_event_guard();
revoke all on function public.fh_prize_event_guard() from public,anon,authenticated;
create or replace function public.fh_prize_configure(p_event uuid,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events;
begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'open' or p_enabled is null then raise exception '僅本館管理員可在開賽前設定獎分';end if;
 if p_enabled and e.capacity not in(16,32) then raise exception '限16／32人賽事';end if;
 update public.events set prize_pool=case when not p_enabled then 0 when e.capacity=16 then 50 else 100 end where id=p_event;
end$$;
-- Return actual semifinal losers, validate the entire bracket and full participant count.
create or replace function public.fh_prize_bracket(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare e public.events; n int; rounds int; k int; participating uuid[]; players uuid[]; next_players uuid[]; semis uuid[];runner uuid;w uuid; result jsonb:='[]';m record;
begin
 select * into e from public.events where id=p_event;
 if not found or e.prize_pool=0 or e.status<>'finished' or e.champion is null then raise exception '尚未完成啟用獎分的賽事';end if;
 n:=e.capacity;rounds:=case when n=16 then 4 else 5 end;
 select array_agg(player_id order by player_id) into participating from public.entries where event_id=e.id and checked_in;
 if cardinality(participating) is distinct from n or (select count(*) from public.matches where event_id=e.id)<>n-1 then raise exception '報到或完整單淘汰賽程不符合';end if;
 for k in 1..rounds loop
  if exists(select 1 from public.matches x where x.event_id=e.id and x.round=k and (x.status<>'done' or x.b is null or x.winner is null or x.winner not in(x.a,x.b) or x.a=x.b)) then raise exception '賽程有未確認場次或輪空';end if;
  select array_agg(q.u order by q.u) into players from public.matches x cross join lateral(values(x.a),(x.b))q(u) where x.event_id=e.id and x.round=k;
  if cardinality(players) is distinct from n/(2^(k-1))::int or players is distinct from participating then raise exception '本輪名單不符合上一輪晉級結果';end if;
  select array_agg(x.winner order by x.winner) into next_players from public.matches x where x.event_id=e.id and x.round=k;
  participating:=next_players;
  if k=rounds-1 then select array_agg(case when x.a=x.winner then x.b else x.a end order by x.position) into semis from public.matches x where x.event_id=e.id and x.round=k;
  elsif k=rounds then select case when x.a=x.winner then x.b else x.a end,x.winner into runner,w from public.matches x where x.event_id=e.id and x.round=k;
  else
   for m in select case when x.a=x.winner then x.b else x.a end player_id from public.matches x where x.event_id=e.id and x.round=k order by x.position loop
    result:=result||jsonb_build_array(jsonb_build_object('player_id',m.player_id,'place',n/(2^(k-1))::int,'points',case when n=16 then case when k=1 then 0 else 2 end else case when k=1 then 0 when k=2 then 1 else 4 end end));
   end loop;
  end if;
 end loop;
 if w is distinct from e.champion or cardinality(semis)<>2 then raise exception '冠軍或四強名單不合法';end if;
 result:=result||jsonb_build_array(jsonb_build_object('player_id',w,'place',1,'points',case when n=16 then 18 else 35 end),jsonb_build_object('player_id',runner,'place',2,'points',case when n=16 then 11 else 20 end));
 return jsonb_build_object('semis',to_jsonb(semis),'awards',result);
end$$;
revoke all on function public.fh_prize_bracket(uuid) from public,anon,authenticated;
create or replace function public.fh_prize_preview(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare e public.events;
begin
 select * into e from public.events where id=p_event;
 if not found or not public.can_manage(e.store_id) then raise exception '無權限';end if;
 return public.fh_prize_bracket(p_event);
end$$;
create or replace function public.fh_prize_confirm(p_event uuid,p_a int,p_b int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.events;p jsonb;a uuid;b uuid;third uuid;fourth uuid;awards jsonb;
begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) then raise exception '僅本道館管理員';end if;
 if e.prize_awarded_at is not null then raise exception '獎分已結算，不可重複發放';end if;
 p:=public.fh_prize_bracket(p_event);a:=(p->'semis'->>0)::uuid;b:=(p->'semis'->>1)::uuid;
 if auth.uid() in(a,b) then raise exception '季軍賽選手不可自行結算';end if;
 if p_a is null or p_b is null or p_a<0 or p_b<0 or p_a=p_b or greatest(p_a,p_b)>1000000000 then raise exception '季軍賽比數無效';end if;
 if e.score_rule='points' and (greatest(p_a,p_b)<e.target_score or least(p_a,p_b)>=e.target_score or greatest(p_a,p_b)>e.target_score+3) then raise exception '季軍賽比分不符合勝分規則';end if;
 if e.score_rule in('bo1','bo3','bo5') and (greatest(p_a,p_b)<>e.target_score or least(p_a,p_b)>=e.target_score) then raise exception '季軍賽勝局數錯誤';end if;
 third:=case when (e.score_direction='lower' and p_a<p_b) or (e.score_direction<>'lower' and p_a>p_b) then a else b end;fourth:=case when third=a then b else a end;
 awards:=p->'awards'||jsonb_build_array(jsonb_build_object('player_id',third,'place',3,'points',case when e.capacity=16 then 8 else 14 end),jsonb_build_object('player_id',fourth,'place',4,'points',case when e.capacity=16 then 5 else 7 end));
 if jsonb_array_length(awards)<>e.capacity or (select count(distinct x->>'player_id') from jsonb_array_elements(awards)x)<>e.capacity or (select sum((x->>'points')::int) from jsonb_array_elements(awards)x)<>e.prize_pool then raise exception '獎分總計不符';end if;
 update public.events set prize_awards=awards,prize_bronze=jsonb_build_object('a',a,'b',b,'score_a',p_a,'score_b',p_b,'winner',third,'confirmed_by',auth.uid()),prize_awarded_at=now() where id=e.id;
 return awards;
end$$;
revoke all on function public.fh_prize_configure(uuid,boolean),public.fh_prize_preview(uuid),public.fh_prize_confirm(uuid,int,int) from public,anon,authenticated;
grant execute on function public.fh_prize_configure(uuid,boolean),public.fh_prize_preview(uuid),public.fh_prize_confirm(uuid,int,int) to authenticated;
create or replace view public.fh_prize_ledger as
 select e.id event_id,e.store_id,e.sport,e.prize_awarded_at awarded_at,(x->>'player_id')::uuid player_id,(x->>'points')::int points,(x->>'place')::int place
 from public.events e cross join lateral jsonb_array_elements(e.prize_awards)x where e.status='finished' and e.prize_awarded_at is not null and e.prize_pool>0;
revoke all on public.fh_prize_ledger from public,anon,authenticated;
-- Lifetime ranking: extra tournament points do not modify per-duel results or rating history.
create or replace view public.duel_rating_board as
with totals as (
 select player_id,count(*) games,count(*) filter(where result='win') wins,count(*) filter(where result='loss') losses,
 count(*) filter(where result='draw') draws,max(win_streak) best_streak from public.duel_rating_ledger group by player_id
), final as (
 select distinct on(player_id) player_id,points,win_streak from public.duel_rating_ledger order by player_id,game_no desc
), prizes as (select player_id,sum(points)::bigint bonus from public.fh_prize_ledger where sport='PLAKORO寶可骰' group by player_id having sum(points)>0),
 combined as (select coalesce(t.player_id,p.player_id) player_id,coalesce(t.games,0) games,coalesce(t.wins,0) wins,coalesce(t.losses,0) losses,coalesce(t.draws,0) draws,coalesce(t.best_streak,0) best_streak,coalesce(f.points,1000)+coalesce(p.bonus,0) points,coalesce(f.win_streak,0) current_streak from totals t join final f using(player_id) full join prizes p on p.player_id=t.player_id)
 select c.*,public.duel_rating_tier(c.points) tier,rank() over(order by c.points desc,c.wins desc,c.losses asc) rank from combined c;
revoke all on public.duel_rating_board from public,anon,authenticated;
-- Existing season match ledger stays unchanged. Placement bonuses are an independent
-- official award stream, included in active season totals by award timestamp.
do $$begin if to_regprocedure('public.fh_season_calculate_v238(uuid)') is null then alter function public.fh_season_calculate(uuid) rename to fh_season_calculate_v238;end if;end$$;
revoke all on function public.fh_season_calculate_v238(uuid) from public,anon,authenticated;
create or replace function public.fh_season_calculate(p_season uuid)
returns table(player_id uuid,points bigint,games bigint,wins bigint,losses bigint,draws bigint,rank bigint,peak_points bigint)
language sql stable security definer set search_path='' as $$
 with s as(select * from public.fh_seasons where id=p_season),
 old as(select * from public.fh_season_calculate_v238(p_season)),
 bonus as(select p.player_id,sum(p.points)::bigint pts from public.fh_prize_ledger p,s where p.sport=s.sport and p.awarded_at>=s.starts_at and p.awarded_at<s.ends_at and p.awarded_at<=now() group by p.player_id having sum(points)>0),
 joined as(select coalesce(o.player_id,b.player_id) player_id,coalesce(o.points,s.initial_points::bigint)+coalesce(b.pts,0) points,coalesce(o.games,0) games,coalesce(o.wins,0) wins,coalesce(o.losses,0) losses,coalesce(o.draws,0) draws,greatest(coalesce(o.peak_points,s.initial_points::bigint),coalesce(o.points,s.initial_points::bigint)+coalesce(b.pts,0)) peak_points from old o full join bonus b using(player_id) cross join s)
 select j.player_id,j.points,j.games,j.wins,j.losses,j.draws,rank() over(order by j.points desc,j.wins desc,j.losses asc),j.peak_points from joined j
$$;
revoke all on function public.fh_season_calculate(uuid) from public,anon,authenticated;

create or replace function public.fh_profile_sports(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 if not exists(select 1 from public.profiles where id=p_player) then raise exception '找不到玩家';end if;
 return (with sports(sport) as(values('戰鬥陀螺'::text),('PLAKORO寶可骰'::text)),
 g as(select sport,game_at,game_id,case when winner=p_player then 'win' when winner is null then 'draw' else 'loss' end outcome from public.fh_season_games where p_player in(player_a,player_b) and game_at<=now()),
 groups as(select *,count(*) filter(where outcome<>'win') over(partition by sport order by game_at,game_id rows unbounded preceding) grp from g),
 streaks as(select *,count(*) filter(where outcome='win') over(partition by sport,grp order by game_at,game_id rows unbounded preceding) streak from groups),
 agg as(select sport,count(*) games,count(*) filter(where outcome='win') wins,count(*) filter(where outcome='loss') losses,count(*) filter(where outcome='draw') draws,max(streak) best_streak,(array_agg(streak order by game_at desc,game_id desc))[1] current_streak from streaks group by sport),
 blade as(select p.id,rank() over(order by p.points desc,p.diff desc,p.scored desc,p.id) pos,p.points from(
 select pp.id,count(*) filter(where m.winner=pp.id)*3+coalesce((select sum(l.points) from public.fh_prize_ledger l where l.sport='戰鬥陀螺' and l.player_id=pp.id),0) points,sum(case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end * (case when m.a=pp.id then m.score_a-m.score_b else m.score_b-m.score_a end)) diff,
 sum(case when e.score_rule='custom' and e.score_direction='lower' then -1 else 1 end * (case when m.a=pp.id then m.score_a else m.score_b end)) scored
 from public.matches m join public.events e on e.id=m.event_id cross join lateral(values(m.a),(m.b))pp(id) where e.sport='戰鬥陀螺' and e.participant_mode='individual' and m.status='done' and m.b is not null and m.winner in(m.a,m.b) group by pp.id)p),
 out as(select s.sport,coalesce(a.games,0) games,coalesce(a.wins,0) wins,coalesce(a.losses,0) losses,coalesce(a.draws,0) draws,coalesce(a.best_streak,0) best_streak,coalesce(a.current_streak,0) current_streak,
 (select count(*) from public.events e where e.sport=s.sport and e.participant_mode='individual' and e.status='finished' and e.champion=p_player) champions,
 (select min(r.rank) from public.fh_season_results r join public.fh_seasons h on h.id=r.season_id where h.sport=s.sport and h.status='ended' and r.player_id=p_player) best_season_rank,
 (select max(r.peak_points) from public.fh_season_results r join public.fh_seasons h on h.id=r.season_id where h.sport=s.sport and h.status='ended' and r.player_id=p_player) best_season_points,
 case when s.sport='戰鬥陀螺' then (select jsonb_build_object('points',b.points,'rank',b.pos) from blade b where b.id=p_player) else (select jsonb_build_object('points',q.points,'rank',q.rank,'tier',q.tier,'peak_points',greatest(q.points,1000,(select max(l.points) from public.duel_rating_ledger l where l.player_id=p_player)),'peak_tier',public.duel_rating_tier(greatest(q.points,1000,(select max(l.points) from public.duel_rating_ledger l where l.player_id=p_player)))) from public.duel_rating_board q where q.player_id=p_player) end rating
 from sports s left join agg a using(sport))
 select jsonb_object_agg(sport,to_jsonb(out)-'sport') from out);
end$$;

-- The last rank movement may be an official placement award rather than a duel.
create or replace function public.fh_duel_rank_movement(p_limit integer default 10) returns jsonb
language sql stable security definer set search_path='' as $$
 with latest as (select room_id id,started_at changed_at,false prize from public.duel_rating_matches union all select distinct event_id,awarded_at,true from public.fh_prize_ledger where sport='PLAKORO寶可骰' order by changed_at desc,id desc limit 1),
 prior_games as (select l.* from public.duel_rating_ledger l where not exists(select 1 from latest t where not t.prize and t.id=l.room_id)),
 totals as (select player_id,count(*) filter(where result='win') wins,count(*) filter(where result='loss') losses from prior_games group by player_id),
 final as (select distinct on(player_id) player_id,points from prior_games order by player_id,game_no desc),
 bonus as(select p.player_id,sum(p.points)::bigint pts from public.fh_prize_ledger p where p.sport='PLAKORO寶可骰' and not exists(select 1 from latest t where t.prize and t.id=p.event_id) group by p.player_id having sum(p.points)>0),
 prior as (select coalesce(t.player_id,b.player_id) player_id,rank() over(order by coalesce(f.points,1000)+coalesce(b.pts,0) desc,coalesce(t.wins,0) desc,coalesce(t.losses,0) asc) pos from totals t join final f using(player_id) full join bonus b on b.player_id=t.player_id),
 rows as (select q.rank,q.points,p.display_name name,public.fh_title_for(q.player_id) title,q.tier,pr.pos previous_rank,case when pr.pos is null then null else pr.pos-q.rank end movement,q.player_id
 from public.duel_rating_board q join public.profiles p on p.id=q.player_id left join prior pr on pr.player_id=q.player_id order by q.rank,q.player_id limit greatest(1,least(coalesce(p_limit,10),100)))
 select coalesce(jsonb_agg(to_jsonb(rows)-'player_id' order by rank,player_id),'[]') from rows
$$;
-- Only room participants may access the public-facing player identities on their VS overlay.
create or replace function public.fh_duel_vs_identity(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.duel_rooms;
begin
 select * into r from public.duel_rooms where id=p_room;
 if not found or auth.uid() is null or auth.uid() not in(r.player_a,r.player_b) or r.player_b is null or not (r.ready_a and r.ready_b) then raise exception '雙方尚未完成備戰或無權限';end if;
 return coalesce((select jsonb_object_agg(p.id,jsonb_build_object('name',p.display_name,'points',coalesce(q.points,1000),'tier',coalesce(q.tier,'bronze'),'avatar',case when u.raw_user_meta_data->>'picture' ~ '^https://lh[0-9]+[.]googleusercontent[.]com/' then u.raw_user_meta_data->>'picture' else null end)) from public.profiles p left join auth.users u on u.id=p.id left join public.duel_rating_board q on q.player_id=p.id where p.id in(r.player_a,r.player_b)),'{}');
end$$;
revoke all on function public.fh_duel_vs_identity(uuid) from public,anon,authenticated;
grant execute on function public.fh_duel_vs_identity(uuid) to authenticated;
commit;
