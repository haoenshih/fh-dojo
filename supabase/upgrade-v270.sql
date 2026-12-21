-- FH V2.70 evolution dice and extra action. Based on V2.62.9: data-driven outcomes, turn memory, controlled skills, protection and copied base damage.
begin;
create or replace function public.fh_v242_validate() returns trigger language plpgsql set search_path='' as $$
declare s jsonb;o jsonb;e jsonb;bn jsonb;req jsonb;primary_fx jsonb;f jsonb;c jsonb;
begin
 for s in select value from jsonb_array_elements(new.skills) loop
  if s ? 'evolution_form' then raise exception '進化快照不可自行設定';end if;
  if s ? 'evolution' and s->'evolution'<>'null'::jsonb then
   if jsonb_typeof(s->'evolution') is distinct from 'object' or coalesce(s->'evolution'->>'character_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or s->'evolution'->>'character_id'=new.id::text or jsonb_typeof(s->'evolution'->'skill_ids') is distinct from 'array' or jsonb_array_length(s->'evolution'->'skill_ids')<>4 then raise exception '進化必須指定另一個角色與四項招式';end if;
   if (select count(distinct v) from jsonb_array_elements_text(s->'evolution'->'skill_ids') v)<>4 or not exists(select 1 from public.duel_characters c where c.id=(s->'evolution'->>'character_id')::uuid and c.status='active' and (select count(*) from jsonb_array_elements(c.skills) k where k->>'id' in(select jsonb_array_elements_text(s->'evolution'->'skill_ids')))=4) then raise exception '進化角色必須已公開，四項招式須屬於進化角色且不重複';end if;
   if exists(select 1 from jsonb_array_elements(coalesce(s->'outcomes','[]')) v where v->>'mode'='chain') then raise exception '進化招式不能同時設定連續攻擊';end if;
  end if;
  if s ? 'copy_base' and (jsonb_typeof(s->'copy_base') is distinct from 'boolean' or (s->'copy_base'='true'::jsonb and s->>'damage'<>'0')) then raise exception '複製基礎傷害需使用0原始傷害';end if;
  if s ? 'name_ja' and (jsonb_typeof(s->'name_ja') is distinct from 'string' or char_length(s->>'name_ja')>80) then raise exception '日文招式名稱不合法';end if;
  if s ? 'ignore_weakness' and jsonb_typeof(s->'ignore_weakness') is distinct from 'boolean' then raise exception '不計算弱點格式錯誤';end if;
  if s ? 'element_bonus' and s->'element_bonus'<>'null'::jsonb then
   bn:=s->'element_bonus';
   if jsonb_typeof(bn) is distinct from 'object' or coalesce(bn->>'element','') not in('草','火','水','雷','無','超','格','惡','鋼','飛','龍') or coalesce(bn->>'trigger','') not in('base','dice') or jsonb_typeof(bn->'amount') is distinct from 'number' or coalesce(bn->>'amount','') !~ '^[0-9]{1,7}$' or (bn->>'amount')::numeric>1000000 then raise exception '指定屬性加傷不合法';end if;
  if bn->>'trigger'='dice' and jsonb_array_length(s->'extra_effects')=0 and jsonb_array_length(coalesce(s->'outcomes','[]'))=0 and btrim(s->>'dice_condition')='' then raise exception '請設定屬性追加的骰面條件';end if;
  end if;
  if s ? 'requirements' then
   if jsonb_typeof(s->'requirements') is distinct from 'array' or jsonb_array_length(s->'requirements')>11 then raise exception '所需屬性設定錯誤';end if;
   if (select count(distinct x->>'element') from jsonb_array_elements(s->'requirements') x)<>jsonb_array_length(s->'requirements') then raise exception '所需屬性不得重複';end if;
   for req in select value from jsonb_array_elements(s->'requirements') loop
    if jsonb_typeof(req) is distinct from 'object' or coalesce(req->>'element','') not in('草','火','水','雷','無','超','格','惡','鋼','飛','龍') or jsonb_typeof(req->'count') is distinct from 'number' or coalesce(req->>'count','') !~ '^([1-9]|1[0-9]|20)$' or (req->>'icon_path' is not null and (jsonb_typeof(req->'icon_path') is distinct from 'string' or req->>'icon_path' !~ '^[0-9a-f-]{36}[.](png|jpg|webp)$')) then raise exception '所需屬性或數值不合法';end if;
   end loop;
  end if;
  if s ? 'outcomes' then
   if jsonb_typeof(s->'outcomes') is distinct from 'array' or jsonb_array_length(s->'outcomes')>10 then raise exception '角色骰結果最多十組';end if;
   for o in select value from jsonb_array_elements(s->'outcomes') loop
    if jsonb_typeof(o) is distinct from 'object' or coalesce(o->>'mode','') not in('once','chain','roll','damage','energy_damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown','lock_skill','skip_turn','reflect','force_swap','extend_cooldown','custom','ignore_weakness','element_bonus','immune_base_next','self_damage','seal_enemy_skill','flat_reduce_next','threshold_immune_next','force_enemy_skill','copy_multiplier','extra_turn') or jsonb_typeof(o->'condition') is distinct from 'string' or char_length(o->>'condition')>500 or jsonb_typeof(o->'amount') is distinct from 'number' or coalesce(o->>'amount','') !~ '^[0-9]{1,7}$' or (o->>'amount')::numeric>1000000 then raise exception '角色骰結果設定無效';end if;
    if o ? 'faces' then
     if jsonb_typeof(o->'faces') is distinct from 'array' or jsonb_array_length(o->'faces')>6 then raise exception '成功骰面最多六種';end if;
     if (select count(distinct x) from jsonb_array_elements(o->'faces') x)<>jsonb_array_length(o->'faces') or exists(select 1 from jsonb_array_elements(o->'faces') x where jsonb_typeof(x)<>'string' or x#>>'{}' not in('standing','back','down','left','right','handstand')) then raise exception '成功骰面無效或重複';end if;
    end if;
    if btrim(o->>'condition')='' and jsonb_array_length(coalesce(o->'faces','[]'))=0 then raise exception '請選成功骰面或輸入文字敘述';end if;
    if o->>'mode' in('lock_skill','skip_turn','reflect','force_swap','extend_cooldown','custom') and (btrim(o->>'condition')='' or coalesce(o->>'target','') not in('self','opponent','own_reserve','opponent_reserve','own_team','opponent_team') or jsonb_typeof(o->'duration') is distinct from 'number' or coalesce(o->>'duration','') !~ '^[0-9]{1,2}$') then raise exception '實體判定結果需設定目標、回合及文字敘述';end if;
    if o ? 'auto_conditions' then
     if jsonb_typeof(o->'auto_conditions') is distinct from 'array' or jsonb_array_length(o->'auto_conditions')>5 or coalesce(o->>'condition_logic','all') not in('all','any') then raise exception '自動條件格式無效';end if;
     for c in select value from jsonb_array_elements(o->'auto_conditions') loop
      if c->>'type'='hp' then
       if coalesce(c->>'subject','') not in('self','opponent') or coalesce(c->>'op','') not in('lte','gte','eq') or jsonb_typeof(c->'hp') is distinct from 'number' or coalesce(c->>'hp','') !~ '^[0-9]{1,7}$' or (c->>'hp')::numeric>1000000 then raise exception 'HP 條件無效';end if;
      elsif c->>'type'='previous_success' then
       if not exists(select 1 from jsonb_array_elements(new.skills) k where k->>'id'=c->>'skill_id') then raise exception '上一回合招式必須是本角色招式';end if;
      else raise exception '自動條件種類無效';end if;
     end loop;
    end if;
    if o->>'mode' in('flat_reduce_next','threshold_immune_next') and (o->>'target' is distinct from 'self' or o->'duration' is distinct from '1'::jsonb or (o->>'amount')::int<1) then raise exception '防護設定無效';end if;
    if o->>'mode'='extra_turn' and (o->>'target' is distinct from 'self' or o->'duration' is distinct from '0'::jsonb or o->'amount' is distinct from '0'::jsonb) then raise exception '額外回合固定自身、即時、數值0';end if;
    if o->>'mode'='force_enemy_skill' and (o->>'target' is distinct from 'opponent' or o->'duration' is distinct from '1'::jsonb or o->'amount' is distinct from '0'::jsonb) then raise exception '指定招式設定無效';end if;
    if o->>'mode'='copy_multiplier' and (s->'copy_base' is distinct from 'true'::jsonb or (o->>'amount')::int not between 1 and 10 or o->>'target' is distinct from 'opponent' or o->'duration' is distinct from '0'::jsonb) then raise exception '複製倍率須搭配複製基礎傷害、倍率1到10';end if;
    if o->>'mode'='seal_enemy_skill' and (o->>'target' is distinct from 'opponent' or o->'duration' is distinct from '1'::jsonb or o->'amount' is distinct from '0'::jsonb) then raise exception '封鎖敵方技能固定目標為對手上場角色、持續1回合、數值0';end if;
    if o->>'mode'='element_bonus' and coalesce(o->>'element','') not in('草','火','水','雷','無','超','格','惡','鋼','飛','龍') then raise exception '指定屬性加傷不合法';end if;
    if o->>'mode' in('immune_base_next','self_damage') and (coalesce(o->>'target','self')<>'self' or (o->>'mode'='immune_base_next' and (o->>'amount')::int<>0)) then raise exception '自身效果目標或數值不合法';end if;
    if o->>'mode' in('once','chain','roll') and coalesce(o->>'target','opponent') not in('self','opponent','own_reserve','opponent_reserve','own_team','opponent_team') then raise exception '角色骰追加傷害目標無效';end if;
    if o->>'mode'='roll' and (jsonb_typeof(o->'rolls') is distinct from 'number' or coalesce(o->>'rolls','') !~ '^([1-9]|10)$' or coalesce(o->>'roller','') not in('self','opponent')) then raise exception '擲骰方或次數無效';end if;
    if jsonb_typeof(o->'effects') is distinct from 'array' or jsonb_array_length(o->'effects')>10 then raise exception '每組追加效果最多十項';end if;
    primary_fx:='[]';
    if o->>'mode' in('damage','energy_damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown') then
     primary_fx:=jsonb_build_array(jsonb_build_object('type',o->>'mode','target',o->'target','amount',o->'amount','duration',o->'duration','condition','')||case when o->>'mode'='energy_damage' then jsonb_build_object('energy_element',o->'energy_element','energy_scope',o->'energy_scope','energy_max',o->'energy_max') else '{}'::jsonb end);
    end if;
    for e in select value from jsonb_array_elements(primary_fx||(o->'effects')) loop
     if jsonb_typeof(e) is distinct from 'object' or coalesce(e->>'type','') not in('damage','energy_damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown') or coalesce(e->>'target','') not in('self','opponent','own_reserve','opponent_reserve','own_team','opponent_team') or jsonb_typeof(e->'amount') is distinct from 'number' or coalesce(e->>'amount','') !~ '^[0-9]{1,7}$' or (e->>'amount')::numeric>1000000 or jsonb_typeof(e->'duration') is distinct from 'number' or coalesce(e->>'duration','') !~ '^[0-9]{1,2}$' or jsonb_typeof(e->'condition') is distinct from 'string' or char_length(e->>'condition')>1000 then raise exception '追加效果格式無效';end if;
     if (e->>'type' in('damage','energy_damage','heal','reset_cooldown') and (e->>'duration')::int<>0) or (e->>'type' in('shield','reduce','lock_swap','ongoing_damage','ongoing_heal') and (e->>'duration')::int<1) or (e->>'type'='reduce' and (e->>'amount')::int>100) then raise exception '追加效果持續回合或減傷比例無效';end if;
     if e->>'type'='energy_damage' and (coalesce(e->>'energy_element','') not in('草','火','水','雷','無','超','格','惡','鋼','飛','龍') or coalesce(e->>'energy_scope','') not in('all','excess') or jsonb_typeof(e->'energy_max') is distinct from 'number' or coalesce(e->>'energy_max','') !~ '^([1-9]|1[0-9]|20)$' or (e->>'amount')::numeric not between 1 and 50000 or (e->>'duration')::int<>0) then raise exception '能量傷害設定無效';end if;
    end loop;
   end loop;
  end if;
 end loop;
 return new;
end$$;
drop trigger if exists fh_v242_catalog_validate on public.duel_characters;
create trigger fh_v242_catalog_validate before insert or update on public.duel_characters for each row execute function public.fh_v242_validate();
revoke all on function public.fh_v242_validate() from public,anon,authenticated;

create or replace function public.fh_advanced_condition(o jsonb,own jsonb,opp jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare c jsonb;v int;ok boolean;hits int:=0;n int:=0;st jsonb;
begin
 for c in select value from jsonb_array_elements(coalesce(o->'auto_conditions','[]')) loop
  n:=n+1;
  if c->>'type'='hp' then
   st:=case when c->>'subject'='self' then own else opp end;
   v:=(st->'hp'->>(st->>'active')::int)::int;
   ok:=case c->>'op' when 'lte' then v<=(c->>'hp')::int when 'gte' then v>=(c->>'hp')::int when 'eq' then v=(c->>'hp')::int else false end;
  elsif c->>'type'='previous_success' then
   ok:=own->'last_turn_attack'->'success'='true'::jsonb and own->'last_turn_attack'->>'slot'=own->>'active' and own->'last_turn_attack'->>'skill_id'=c->>'skill_id';
  else ok:=false;end if;
  if ok then hits:=hits+1;end if;
 end loop;
 return n=0 or case when o->>'condition_logic'='any' then hits>0 else hits=n end;
end$$;
revoke all on function public.fh_advanced_condition(jsonb,jsonb,jsonb) from public,anon,authenticated;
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
 if st->'fh_guard'->>'slot'=p_slot::text then return jsonb_set(st,'{fh_guard,total}',to_jsonb(coalesce((st->'fh_guard'->>'total')::bigint,0)+remaining));end if;
 return jsonb_set(st,array['hp',p_slot::text],to_jsonb(greatest(0,hp-remaining)));
end $$;

-- Freeze evolution target and skills together with each chosen skill; the catalog
-- cannot change a running battle. At most three successive stages, no circles.
create or replace function public.fh_evolution_freeze_skills(p_skills jsonb,p_path uuid[],p_room uuid,p_player uuid,p_fx jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s jsonb; e jsonb; c public.duel_characters; selected jsonb; result jsonb:='[]'; form jsonb;
begin
 for s in select value from jsonb_array_elements(p_skills) loop
  e:=s->'evolution';
  if e is not null and e<>'null'::jsonb then
   select * into c from public.duel_characters where id=(e->>'character_id')::uuid for share;
   if not found or c.status<>'active' or c.id=any(p_path) or cardinality(p_path)>3 then raise exception '進化路線不合法、角色未公開或超過三階段';end if;
   if exists(select 1 from public.duel_room_bans b where b.room_id=p_room and (b.character_id=c.id or b.normalized_name=public.duel_ban_name(c.name))) then raise exception '進化目標為本場禁用角色';end if;
   select jsonb_agg(k order by q.ord) into selected from jsonb_array_elements_text(e->'skill_ids') with ordinality q(id,ord) join lateral (select k from jsonb_array_elements(c.skills) k where k->>'id'=q.id) x on true;
   if jsonb_array_length(selected) is distinct from 4 then raise exception '進化目標的四項招式已變更，請重新設定';end if;
   selected:=public.fh_evolution_freeze_skills(selected,p_path||c.id,p_room,p_player,p_fx);
   form:=jsonb_build_object('character_id',c.id,'character_revision',c.revision,'name',c.name,'code',c.code,'edition',c.edition,'max_hp',c.max_hp,'image_path',c.image_path,'skills',selected,'weakness',c.weakness,'weakness_icon_path',c.weakness_icon_path,'own_element',c.own_element,'mastery_theme',coalesce(c.mastery_theme,selected->0->>'element','無'),'mastery_effect_path',c.mastery_effect_path,'mastery_level',coalesce((select level from public.fh_mastery_totals(p_player) where character_id=c.id),1),'mastery_tier',coalesce((select tier from public.fh_mastery_totals(p_player) where character_id=c.id),0),'limited_fx',p_fx);
   s:=s||jsonb_build_object('evolution_form',form);
  end if;
  result:=result||jsonb_build_array(s);
 end loop;
 return result;
end$$;
create or replace function public.fh_v242_freeze_roster() returns trigger language plpgsql security definer set search_path='' as $$
declare result jsonb;fx jsonb;
begin
 fx:=public.fh_public_equipment(new.player_id)->'character_fx';
 select jsonb_agg(c.item||jsonb_build_object('own_element',x.own_element,'limited_fx',fx,'skills',public.fh_evolution_freeze_skills(c.item->'skills',array[x.id],new.room_id,new.player_id,fx)) order by c.ord)
 into result from jsonb_array_elements(new.roster) with ordinality c(item,ord) join public.duel_characters x on x.id=(c.item->>'character_id')::uuid;
 if jsonb_array_length(result) is distinct from 3 then raise exception '角色快照不完整';end if;
 new.roster:=result;return new;
end$$;
create or replace function public.fh_evolution_roster(p_roster jsonb,p_state jsonb) returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(coalesce(p_state->'evolved_forms'->(ord-1)::text,c) order by ord),'[]') from jsonb_array_elements(p_roster) with ordinality q(c,ord)
$$;
create or replace function public.duel_spectator_roster(p_roster jsonb,p_state jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('name',c->>'name','image_path',c->>'image_path','max_hp',c->'max_hp','hp',p_state->'hp'->(ord::int-1),'active',(ord::int-1)=(p_state->>'active')::int) order by ord),'[]')
 from jsonb_array_elements(public.fh_evolution_roster(p_roster,p_state)) with ordinality q(c,ord)
$$;
revoke all on function public.fh_evolution_freeze_skills(jsonb,uuid[],uuid,uuid,jsonb),public.fh_evolution_roster(jsonb,jsonb) from public,anon,authenticated;

create or replace function public.duel_battle_effect_act(p_room uuid,p_expected_revision integer,p_action text,p_skill_id text default null,p_success boolean default null,p_slot integer default null,p_dice boolean default null,p_choices jsonb default '{}'::jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;b public.duel_battles%rowtype;
 own jsonb;opp jsonb;opp_before jsonb;own_roster jsonb;opp_roster jsonb;chr jsonb;sk jsonb;target jsonb;
 is_a boolean;other_id uuid;self_index int;other_index int;hp_before int;hp_after int;dmg int;weak_bonus int:=0;weak_actual int:=0;
 next_player uuid;next_phase text;next_winner uuid;next_turn int;resume uuid;detail jsonb;
 old_effects jsonb;section text;outcome_effects jsonb;outcome_bonus int:=0;outcome_bonus_actual int:=0;ignore_weak boolean:=false;outcome jsonb;outcomes jsonb;outcome_idx text;rolls jsonb;roll_success int:=0;bonus int:=0;bonus_actual int:=0;dice_hit boolean;has_dice boolean;chain_continue boolean:=false;chain_count int:=0;chain_total int:=0;simultaneous_miss boolean:=false;base_immune boolean:=false;e jsonb;ordinal bigint;choice jsonb;key text;targets int[];i int;target_own boolean;st jsonb;roster jsonb;
 energy_data jsonb;energy_meta jsonb;used_energy text[]:='{}';energy_element text;energy_count int;energy_used int;energy_req int;energy_multiplier int;
 sealed_skill jsonb; copied int:=0;base_amount int:=0;guard_total bigint;guard_final bigint;guard_before int;forced boolean:=false;memory jsonb;
 evolution_hit boolean; evo_form jsonb; extra_turn boolean:=false; own_alive boolean;opp_alive boolean;own_ko boolean;opp_ko boolean;effect_log jsonb:='[]';used_keys text[]:='{}';
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or (r.player_a<>auth.uid() and r.player_b is distinct from auth.uid()) then raise exception '無權操作房間';end if;
 if r.status<>'started' then raise exception '房間尚未開始或已關閉';end if;
 select * into b from public.duel_battles where room_id=p_room for update;
 if not found or b.phase not in ('action','replace') then raise exception '對戰已結束或未初始化';end if;
 if b.referee_paused then raise exception '裁判已暫停，請等待恢復';end if;
 if b.revision is distinct from p_expected_revision or b.current_player is distinct from auth.uid() then raise exception '戰況已更新或非你的回合';end if;
 if jsonb_typeof(p_choices) is distinct from 'object' then raise exception '效果確認格式錯誤';end if;
 if b.engine_version=1 then
  if p_dice is not null or p_choices<>'{}'::jsonb then raise exception '舊房間僅支援基礎傷害';end if;
  return public.duel_battle_act_legacy(p_room,p_expected_revision,p_action,p_skill_id,p_success,p_slot);
 end if;
 is_a:=r.player_a=auth.uid();own:=case when is_a then b.state_a else b.state_b end;opp:=case when is_a then b.state_b else b.state_a end;other_id:=case when is_a then r.player_b else r.player_a end;
 select q.roster into own_roster from public.duel_room_rosters q where room_id=p_room and player_id=auth.uid();
 select q.roster into opp_roster from public.duel_room_rosters q where room_id=p_room and player_id=other_id;
 own_roster:=public.fh_evolution_roster(own_roster,own);opp_roster:=public.fh_evolution_roster(opp_roster,opp);
 self_index:=(own->>'active')::int;other_index:=(opp->>'active')::int;chr:=own_roster->self_index;target:=opp_roster->other_index;
 opp_before:=opp;old_effects:=coalesce(own->'chain_tick',own->'effects','[]');chain_count:=coalesce((own->>'chain_count')::int,0);chain_total:=coalesce((own->>'chain_total')::int,0);next_turn:=b.turn_number+1;resume:=other_id;
 if p_action='attack' then
  if b.phase<>'action' or p_success is null or p_skill_id is null or p_slot is not null or (own->'hp'->>self_index)::int<=0 or (opp->'hp'->>other_index)::int<=0 then raise exception '目前不能執行攻擊';end if;
  select v into sk from jsonb_array_elements(chr->'skills') v where v->>'id'=p_skill_id;
  if not found or (own->>'chain_skill' is not null and own->>'chain_skill'<>p_skill_id) or (own->>'chain_skill' is null and own->>'blocked'=p_skill_id) then raise exception '招式無效、冷卻中或連擊鎖定';end if;
  if own->'skill_seal'->>'slot'=self_index::text and own->'skill_seal'->>'skill_id'=p_skill_id then raise exception '此招式已被封鎖，本回合無法使用';end if;
  if own->'forced_skill'->>'slot'=self_index::text and own->'forced_skill'->>'skill_id'<>p_skill_id then raise exception '本回合須使用對手指定招式';end if;
  outcomes:=coalesce(sk->'outcomes','[]');
  has_dice:=jsonb_array_length(sk->'extra_effects')>0 or jsonb_array_length(outcomes)>0 or sk->'element_bonus'->>'trigger'='dice';
  has_dice:=coalesce(has_dice,false);
  dice_hit:=p_dice;
  outcome_idx:=p_choices->>'$outcome';rolls:=p_choices->'$rolls';

  own:=jsonb_set(own,'{blocked}',to_jsonb(p_skill_id),true);hp_before:=(opp->'hp'->>other_index)::int;
  if not p_success then
   if p_dice is not null or p_choices<>'{}'::jsonb then raise exception '招式失敗不得執行效果判定';end if;dmg:=0;
  else
   -- Two independent physical dice. Only the evolution result is sent in this separate field.
   if sk->'evolution_form' is not null then
    if jsonb_typeof(p_choices->'$evolution') is distinct from 'boolean' then raise exception '請確認進化骰結果';end if;
    evolution_hit:=(p_choices->>'$evolution')::boolean;used_keys:=array_append(used_keys,'$evolution');
   elsif p_choices ? '$evolution' then raise exception '此招式沒有進化骰';
   end if;
   if has_dice<>(p_dice is not null) then raise exception '請依招式設定確認實體骰子';end if;
   if p_dice is true then
    if outcome_idx is not null then
     if outcome_idx !~ '^[0-9]$' or jsonb_typeof(p_choices->'$outcome') is distinct from 'number' or outcome_idx::int>=jsonb_array_length(outcomes) then raise exception '追加結果無效';end if;
     if own->>'chain_skill' is not null and own->>'chain_outcome'<>outcome_idx then raise exception '連擊期間不可更換追加結果';end if;
     outcome:=outcomes->(outcome_idx::int);used_keys:=array_append(used_keys,'$outcome');
     if not public.fh_advanced_condition(outcome,own,opp) then raise exception '黑框自動條件不成立';end if;
     if outcome->>'mode'='roll' then
      if jsonb_typeof(rolls) is distinct from 'array' or jsonb_array_length(rolls)<>(outcome->>'rolls')::int or exists(select 1 from jsonb_array_elements(rolls)x where jsonb_typeof(x)<>'boolean') then raise exception '指定次數擲骰結果不完整';end if;
      select count(*)::int into roll_success from jsonb_array_elements(rolls)x where x='true'::jsonb;
      dice_hit:=roll_success>0;used_keys:=array_append(used_keys,'$rolls');
     elsif rolls is not null then raise exception '該招式不需多次擲骰';
     end if;
     if outcome->>'mode' in('seal_enemy_skill','force_enemy_skill') then
      forced:=outcome->>'mode'='force_enemy_skill';
      if jsonb_typeof(p_choices->'$sealed_skill') is distinct from 'string' then raise exception '請選擇一項敵方招式封鎖';end if;
      select v into sealed_skill from jsonb_array_elements(target->'skills') v where v->>'id'=p_choices->>'$sealed_skill';
      if not found then raise exception '只能封鎖對手目前上場角色的四項招式之一';end if;
      if forced and (opp->>'blocked'=sealed_skill->>'id' or (opp->'skill_seal'->>'slot'=other_index::text and opp->'skill_seal'->>'skill_id'=sealed_skill->>'id')) then raise exception '不能指定冷卻或封鎖中的招式';end if;
      used_keys:=array_append(used_keys,'$sealed_skill');
     end if;
     chain_continue:=outcome->>'mode'='chain';
    elsif own->>'chain_skill' is not null or (jsonb_array_length(outcomes)>0 and jsonb_array_length(sk->'extra_effects')=0 ) then raise exception '請選擇角色骰結果';
    elsif rolls is not null then raise exception '該招式不需多次擲骰';
    end if;
   elsif outcome_idx is not null or rolls is not null then raise exception '角色骰未觸發';
   end if;
   outcome_effects:=coalesce(outcome->'effects','[]');
   if outcome->>'mode' in('damage','energy_damage','heal','shield','reduce','lock_swap','ongoing_damage','ongoing_heal','reset_cooldown') then
    outcome_effects:=jsonb_build_array(jsonb_build_object('type',outcome->>'mode','target',outcome->'target','amount',outcome->'amount','duration',outcome->'duration','condition','')||case when outcome->>'mode'='energy_damage' then jsonb_build_object('energy_element',outcome->'energy_element','energy_scope',outcome->'energy_scope','energy_max',outcome->'energy_max') else '{}'::jsonb end)||outcome_effects;
   end if;
   if outcome->>'mode'='self_damage' then
    outcome_effects:=jsonb_build_array(jsonb_build_object('type','damage','target','self','amount',outcome->'amount','duration',0,'condition',''))||outcome_effects;
   end if;
   -- Legacy once/chain/roll results implicitly hit the opponent's active character.
   -- Other targets append a damage effect after the other outcome effects; use
   -- identical choices, shields and reserve validation as normal damage effects.
   if outcome->>'mode' in('once','chain','roll') and coalesce(outcome->>'target','opponent')<>'opponent' and dice_hit is true then
    if outcome->>'target' not in('self','own_reserve','opponent_reserve','own_team','opponent_team') then raise exception '角色骰追加傷害目標無效';end if;
    outcome_effects:=outcome_effects||jsonb_build_array(jsonb_build_object('type','damage','target',outcome->>'target','amount',(outcome->>'amount')::int*case when outcome->>'mode'='roll' then roll_success else 1 end,'duration',0,'condition',''));
   end if;
   ignore_weak:=coalesce((sk->>'ignore_weakness')::boolean,false) or coalesce(outcome->>'mode'='ignore_weakness' and dice_hit is true,false);
   base_immune:=coalesce(opp->>'base_immunity'=other_index::text,false);
   base_amount:=(sk->>'damage')::int;
   if sk->'copy_base'='true'::jsonb then
    copied:=case when opp->'last_attack'->'success'='true'::jsonb then coalesce((opp->'last_attack'->>'printed_damage')::int,0) else 0 end;
    base_amount:=copied*case when dice_hit is true and outcome->>'mode'='copy_multiplier' then (outcome->>'amount')::int else 1 end;
   end if;
   -- Protect one slot against the combined damage of this complete skill, before HP clipping.
   if opp->'next_guard'->>'slot'=other_index::text then opp:=opp||jsonb_build_object('fh_guard',jsonb_build_object('slot',other_index,'total',0));end if;
   if not base_immune then opp:=public.duel_fx_damage(opp,other_index,base_amount);end if;
   dmg:=hp_before-(opp->'hp'->>other_index)::int;
   energy_data:=p_choices->'$energy';
   foreach section in array array['base_effects','extra_effects'] loop
    if section='extra_effects' and p_dice is distinct from true then continue;end if;
    if section='extra_effects' and outcome is not null and dice_hit is not true then continue;end if;
    for e,ordinal in select value,ord from jsonb_array_elements(case when section='extra_effects' and outcome is not null then outcome_effects else sk->section end) with ordinality a(value,ord) loop
     key:=section||':'||(ordinal-1);choice:=p_choices->key;used_keys:=array_append(used_keys,key);
     if btrim(e->>'condition')<>'' then
      if jsonb_typeof(choice->'apply') is distinct from 'boolean' then raise exception '必須確認效果觸發條件';end if;
      if not (choice->>'apply')::boolean then effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',e->>'type','skipped',true,'reason','條件不成立'));continue;end if;
     elsif choice ? 'apply' and choice->>'apply'<>'true' then raise exception '無條件效果不可略過';end if;
     -- Same physical count reused across base and selected black-box effects. The client never submits a damage value.
     energy_meta:='{}'::jsonb;
     if e->>'type'='energy_damage' then
      energy_element:=e->>'energy_element';
      if jsonb_typeof(energy_data) is distinct from 'object' or jsonb_typeof(energy_data->energy_element) is distinct from 'number' or coalesce(energy_data->>energy_element,'') !~ '^(0|[1-9]|1[0-9]|20)$' then raise exception '請確認實體能量數量';end if;
      energy_count:=(energy_data->>energy_element)::int;
      if energy_count>(e->>'energy_max')::int then raise exception '實體能量數量超出設定範圍';end if;
      used_keys:=array_append(used_keys,'$energy');used_energy:=array_append(used_energy,energy_element);
      select coalesce(max((x->>'count')::int),0) into energy_req from jsonb_array_elements(coalesce(sk->'requirements','[]')) x where x->>'element'=energy_element;
      energy_used:=case when e->>'energy_scope'='excess' then greatest(0,energy_count-energy_req) else energy_count end;
      energy_multiplier:=(e->>'amount')::int;
      energy_meta:=jsonb_build_object('energy_element',energy_element,'energy_count',energy_count,'energy_used',energy_used,'energy_scope',e->>'energy_scope','energy_multiplier',energy_multiplier);
      e:=e||jsonb_build_object('type','damage','amount',energy_used*energy_multiplier,'duration',0);
     end if;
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
      effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',e->>'type','target',roster->i->>'name','amount',e->'amount','hp',(st->'hp'->>i)::int)||energy_meta);
     end loop;
     if target_own then own:=st;else opp:=st;end if;
    end loop;
   end loop;
   if exists(select 1 from jsonb_object_keys(p_choices) k where not(k=any(used_keys))) then raise exception '提交了未觸發的效果';end if;
   if cardinality(used_energy)>0 and exists(select 1 from jsonb_object_keys(energy_data) k where not(k=any(used_energy))) then raise exception '提交了未使用的能量數量';end if;
   if outcome is not null and dice_hit is true and outcome->>'mode' in('once','chain','roll') and coalesce(outcome->>'target','opponent')='opponent' then
    opp:=public.duel_fx_damage(opp,other_index,(outcome->>'amount')::int*case when outcome->>'mode'='roll' then roll_success else 1 end);
    effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type','damage','target',target->>'name','amount',(outcome->>'amount')::int*case when outcome->>'mode'='roll' then roll_success else 1 end,'hp',(opp->'hp'->>other_index)::int));
   end if;
   if sk->'element_bonus'->>'element' is not null and sk->'element_bonus'->>'element'=target->>'own_element' and (sk->'element_bonus'->>'trigger'='base' or dice_hit is true) then
    bonus:=(sk->'element_bonus'->>'amount')::int;bonus_actual:=(opp->'hp'->>other_index)::int;
    opp:=public.duel_fx_damage(opp,other_index,bonus);bonus_actual:=bonus_actual-(opp->'hp'->>other_index)::int;
   end if;
   if dice_hit is true and outcome->>'mode'='element_bonus' and outcome->>'element'=target->>'own_element' then
    outcome_bonus:=(outcome->>'amount')::int;outcome_bonus_actual:=(opp->'hp'->>other_index)::int;
    opp:=public.duel_fx_damage(opp,other_index,outcome_bonus);
    outcome_bonus_actual:=outcome_bonus_actual-(opp->'hp'->>other_index)::int;
    bonus:=bonus+outcome_bonus;bonus_actual:=bonus_actual+outcome_bonus_actual;
   end if;
   if dice_hit is true and outcome->>'mode' in('lock_skill','skip_turn','reflect','force_swap','extend_cooldown','custom') then
    -- These types have never had agreed automatic rules. Keep the physical adjudication visible in the audit.
    effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',outcome->>'mode','target',outcome->>'target','amount',outcome->'amount','duration',outcome->'duration','condition',outcome->>'condition','manual',true));
   end if;
   if dice_hit is true and outcome->>'mode'='immune_base_next' and (own->'hp'->>self_index)::int>0 then
    own:=jsonb_set(own,'{base_immunity}',to_jsonb(self_index),true);
    effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type','immune_base_next','target',chr->>'name','amount',0,'duration',1));
   end if;
   if dice_hit is true and outcome->>'mode' in('flat_reduce_next','threshold_immune_next') and (own->'hp'->>self_index)::int>0 then
    own:=own||jsonb_build_object('next_guard',jsonb_build_object('slot',self_index,'type',outcome->>'mode','amount',outcome->'amount'));
    effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',outcome->>'mode','target',chr->>'name','amount',outcome->'amount','duration',1));
   end if;
   extra_turn:=coalesce(dice_hit is true and outcome->>'mode'='extra_turn',false);
   -- Weakness adds a fixed 20 after the skill and dice effects resolve. No bonus on a failed skill.
   if not ignore_weak and sk->>'element' is not null and sk->>'element'=target->>'weakness' then
    weak_bonus:=20;weak_actual:=least(20,(opp->'hp'->>other_index)::int);
    if opp ? 'fh_guard' then opp:=jsonb_set(opp,'{fh_guard,total}',to_jsonb((opp->'fh_guard'->>'total')::bigint+20));else opp:=jsonb_set(opp,array['hp',other_index::text],to_jsonb((opp->'hp'->>other_index)::int-weak_actual));end if;
   end if;
   if opp ? 'fh_guard' then
    guard_total:=(opp->'fh_guard'->>'total')::bigint;
    guard_final:=case when opp->'next_guard'->>'type'='flat_reduce_next' then greatest(0,guard_total-(opp->'next_guard'->>'amount')::int) when guard_total<=(opp->'next_guard'->>'amount')::int then 0 else guard_total end;
    guard_before:=(opp->'hp'->>other_index)::int;
    opp:=jsonb_set(opp-'fh_guard',array['hp',other_index::text],to_jsonb(greatest(0,guard_before-guard_final)::int));
    effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',opp->'next_guard'->>'type','target',target->>'name','incoming',guard_total,'prevented',guard_total-guard_final,'applied',guard_final));
   end if;
   -- Resolve the seal only for the defender's currently selected character.
   -- A defeated defender cannot transfer the restriction to a substitute.
   if sealed_skill is not null then
    if (opp->'hp'->>other_index)::int>0 then
     opp:=jsonb_set(opp,array[case when forced then 'forced_skill' else 'skill_seal' end],jsonb_build_object('slot',other_index,'skill_id',sealed_skill->>'id'),true);
     effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',case when forced then 'force_enemy_skill' else 'seal_enemy_skill' end,'target',target->>'name','skill_id',sealed_skill->>'id','skill_name',sealed_skill->>'name','duration',1));
    else
     effect_log:=effect_log||jsonb_build_array(jsonb_build_object('type',case when forced then 'force_enemy_skill' else 'seal_enemy_skill' end,'target',target->>'name','skill_id',sealed_skill->>'id','skill_name',sealed_skill->>'name','skipped',true,'reason','目標已淘汰'));
    end if;
   end if;
  end if;
  hp_after:=(opp->'hp'->>other_index)::int;
  detail:=jsonb_build_object('character',chr->>'name','character_id',chr->>'character_id','element',sk->>'element','weakness_bonus',weak_bonus,'weakness_damage',weak_actual,'total_hp_delta',hp_before-hp_after,'target',target->>'name','skill',sk->>'name','skill_id',p_skill_id,'success',p_success,'dice',dice_hit,'outcome',outcome_idx,'roll_results',rolls,'roll_successes',roll_success,'energy_counts',coalesce(energy_data,'{}'::jsonb),'element_bonus',bonus,'element_damage',bonus_actual,'ignore_weakness',ignore_weak,'base_immune',base_immune,'copied_base',copied,'base_amount',base_amount,'damage',dmg,'hp_before',hp_before,'hp_after',hp_after,'knockout',hp_after=0,'effects',effect_log);
 elsif p_action in ('swap','forced_swap') then
  if p_skill_id is not null or p_success is not null or p_dice is not null or p_choices<>'{}'::jsonb or p_slot is null or p_slot not between 0 and 2 or p_slot=self_index or (own->'hp'->>p_slot)::int<=0 then raise exception '替換角色無效';end if;
  if p_action='swap' and own->'forced_skill'->>'slot'=self_index::text then raise exception '本回合須使用對手指定招式，不得主動交換';end if;
  if p_action='swap' and (own->>'chain_skill' is not null or b.phase<>'action' or (own->'hp'->>self_index)::int<=0 or exists(select 1 from jsonb_array_elements(old_effects) x where x->>'type'='lock_swap' and (x->>'slot')::int=self_index)) then raise exception '目前無法主動交換';end if;
  if p_action='forced_swap' and (b.phase<>'replace' or (own->'hp'->>self_index)::int<>0) then raise exception '目前不需要強制替換';end if;
  own:=jsonb_set(jsonb_set(own,'{active}',to_jsonb(p_slot)),'{blocked}','null'::jsonb);detail:=jsonb_build_object('from',chr->>'name','to',own_roster->p_slot->>'name','slot',p_slot,'hp',(own->'hp'->>p_slot)::int);
  if p_action='forced_swap' then resume:=coalesce(b.resume_player,auth.uid());next_turn:=b.turn_number;end if;
 else raise exception '未知戰鬥動作';end if;
 -- A chain consumes exactly one turn; old statuses tick only at its end.
 if p_action='attack' and chain_continue and (own->'hp'->>self_index)::int>0 and (opp->'hp'->>other_index)::int>0 then
  chain_count:=chain_count+1;chain_total:=chain_total+greatest(0,hp_before-hp_after);
  own:=own||jsonb_build_object('chain_skill',p_skill_id,'chain_outcome',outcome_idx,'chain_tick',old_effects,'chain_count',chain_count,'chain_total',chain_total);
  resume:=auth.uid();next_turn:=b.turn_number;
 else
  chain_continue:=false;
  if p_action<>'forced_swap' then own:=public.duel_fx_tick(own,own_roster,old_effects);own:=own-'skill_seal'-'forced_skill';end if;
  own:=own-'chain_skill'-'chain_outcome'-'chain_tick'-'chain_count'-'chain_total';
 end if;
 -- If both active characters fall during a skill action, attacker alone falls.
 -- Restore all defender HP, effects and cooldown to the pre-action state.
 if p_action='attack' and (own->'hp'->>self_index)::int=0 and (opp->'hp'->>other_index)::int=0 then
  simultaneous_miss:=true;opp:=opp_before;chain_continue:=false;resume:=other_id;next_turn:=b.turn_number+1;
  own:=own-'chain_skill'-'chain_outcome'-'chain_tick'-'chain_count'-'chain_total';
  detail:=detail||jsonb_build_object('success',false,'damage',0,'total_hp_delta',0,'hp_after',hp_before,'weakness_bonus',0,'weakness_damage',0,'element_bonus',0,'element_damage',0,'knockout',false,'dice',null,'effects','[]'::jsonb,'simultaneous_miss',true,'base_immune',false);
 end if;
 if p_action='attack' then
  -- Evolution happens after the old move and all end-of-turn effects. Do not revive a KO.
  if evolution_hit is true and not simultaneous_miss and (own->'hp'->>self_index)::int>0 then
   evo_form:=sk->'evolution_form'||jsonb_build_object('max_hp',(chr->>'max_hp')::int+30);
   own:=jsonb_set(own,'{evolved_forms}',coalesce(own->'evolved_forms','{}')||jsonb_build_object(self_index::text,evo_form),true);
   own:=own-'blocked';
   detail:=detail||jsonb_build_object('evolution',jsonb_build_object('success',true,'from',chr->>'name','to',evo_form->>'name','max_hp',evo_form->'max_hp','current_hp',own->'hp'->self_index));
  elsif evolution_hit is not null then
   detail:=detail||jsonb_build_object('evolution',jsonb_build_object('success',false,'reason',case when evolution_hit then '角色已淘汰' else '進化骰失敗' end));
  end if;
  -- A new full action turn, not a chain. Normal cooldown/status tick is retained.
  if extra_turn and not simultaneous_miss and (own->'hp'->>self_index)::int>0 then
   resume:=auth.uid(); detail:=detail||jsonb_build_object('extra_turn',true);
  end if;
  -- Skills that reset cooldown intentionally may clear blocked, except during a chain.
  if chain_continue or chain_count>0 then own:=jsonb_set(own,'{blocked}',to_jsonb(p_skill_id),true);end if;
  memory:=jsonb_build_object('slot',self_index,'skill_id',p_skill_id,'printed_damage',(sk->>'damage')::int,'success',p_success and not simultaneous_miss);
  own:=own||jsonb_build_object('last_attack',memory);
  if not chain_continue then own:=own||jsonb_build_object('last_turn_attack',memory);end if;
  detail:=detail||jsonb_build_object('chain_continue',chain_continue,'chain_count',chain_count,'chain_total',chain_total,'simultaneous_miss',simultaneous_miss);
 end if;
 -- The defender's protection lasts through this entire opposing turn,
 -- including linked attacks; miss or voluntary swap ends the turn.
 -- A forced replacement is not a consumed attack turn.
 if p_action='swap' then own:=own-'last_turn_attack';end if;
 if p_action in('attack','swap') and not chain_continue then opp:=opp-'base_immunity'-'next_guard';end if;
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
