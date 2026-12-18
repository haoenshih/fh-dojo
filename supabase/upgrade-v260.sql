-- V2.60 combined V2.47 / V2.50 / V2.59 / stability. Additive; no score or award mutation.
begin;
alter table public.fh_rewards drop constraint if exists fh_rewards_effect_check;
alter table public.fh_rewards add constraint fh_rewards_effect_check check(effect in('auto','none','spark','ice','fire','lightning','gold','rainbow','magma','frost','storm','jade','solar','lunar','cosmic','neon','rosefire','void'));
-- Ten matching pairs, awarded solely by existing audited admin achievement grant.
do $$declare r record; f uuid; x uuid; a uuid;begin
 for r in select * from (values
 (1,'熔岩暴君','magma','ember'),(2,'極地冰皇','frost','ocean'),(3,'雷霆戰神','storm','violet'),(4,'翡翠龍魂','jade','mint'),(5,'日曜神冠','solar','gold'),
 (6,'月影幻境','lunar','violet'),(7,'宇宙裂界','cosmic','violet'),(8,'電幻駭客','neon','ocean'),(9,'緋紅鳳翼','rosefire','rose'),(10,'深淵魔晶','void','violet')) v(n,name,fx,palette)
 loop
 f:=('26000000-0000-4000-8000-'||lpad((r.n*10+1)::text,12,'0'))::uuid;
 x:=('26000000-0000-4000-8000-'||lpad((r.n*10+2)::text,12,'0'))::uuid;
 a:=('26000000-0000-4000-8000-'||lpad((1000+r.n)::text,12,'0'))::uuid;
 insert into public.fh_rewards(id,name,kind,rarity,emblem,effect,palette,animation) values(f,r.name||'・像素頭像框','frame','limited','crown',r.fx,r.palette,true),(x,r.name||'・角色特效','character_fx','limited','star',r.fx,r.palette,true) on conflict(id) do nothing;
 insert into public.fh_achievements(id,name,description,sport,metric,target,hidden,active,reward_ids) values(a,'限定・'||r.name,'由管理員依活動資格發放；僅外觀獎勵。','all','manual',1,false,true,array[f,x]) on conflict(id) do nothing;
 end loop;
end$$;

create table if not exists public.fh_showcase_prefs(
 player_id uuid primary key references public.profiles(id) on delete cascade,
 background text not null default 'equipment' check(background in('equipment','volcano','city','forest','palace','space','dojo')),
 characters uuid[] not null default '{}' check(cardinality(characters)<=3),
 show_stamps boolean not null default true, show_characters boolean not null default true,
 broadcast_identity boolean not null default false
);
alter table public.fh_showcase_prefs enable row level security;
revoke all on public.fh_showcase_prefs from public,anon,authenticated;
create or replace function public.fh_showcase_save(p_background text,p_characters uuid[],p_stamps boolean,p_show_characters boolean,p_broadcast boolean) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();begin
 if u is null or p_background is null or p_characters is null or p_stamps is null or p_show_characters is null or p_broadcast is null or cardinality(p_characters)>3 or cardinality(p_characters)<>(select count(distinct c) from unnest(p_characters)c) then raise exception '展示設定無效';end if;
 if exists(select 1 from unnest(p_characters)c where not exists(select 1 from public.fh_mastery_totals(u)t join public.duel_characters d on d.id=t.character_id where t.character_id=c and t.appearances>0 and d.status in('active','banned'))) then raise exception '只能展示有效完賽曾上場的角色';end if;
 insert into public.fh_showcase_prefs values(u,p_background,p_characters,p_stamps,p_show_characters,p_broadcast)
 on conflict(player_id) do update set background=excluded.background,characters=excluded.characters,show_stamps=excluded.show_stamps,show_characters=excluded.show_characters,broadcast_identity=excluded.broadcast_identity;
end$$;
create or replace function public.fh_showcase(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p public.fh_showcase_prefs%rowtype; self boolean:=auth.uid()=p_player;begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=p_player) then raise exception '請登入並選擇玩家';end if;
 select * into p from public.fh_showcase_prefs where player_id=p_player;
 return jsonb_build_object('background',coalesce(p.background,'equipment'),
 'character_ids',case when self or coalesce(p.show_characters,true) then coalesce(p.characters,'{}') else '{}'::uuid[] end,
 'show_stamps',coalesce(p.show_stamps,true),'show_characters',coalesce(p.show_characters,true),
 'broadcast_identity',case when self then coalesce(p.broadcast_identity,false) else null end,
 'stamps',case when self or coalesce(p.show_stamps,true) then coalesce((
 select jsonb_agg(to_jsonb(s) order by s.last_visit desc,s.store_id) from (
 select e.store_id,st.name,count(distinct e.id) visits,max(e.starts_at) last_visit,count(distinct e.id) filter(where e.champion=en.player_id) champions
 from public.events e join public.stores st on st.id=e.store_id join public.entries en on en.event_id=e.id and (en.player_id=p_player or exists(select 1 from public.event_team_members tm where tm.event_id=e.id and tm.captain_id=en.player_id and tm.player_id=p_player))
 where e.status='finished' and en.checked_in and en.seed>0 and (
 exists(select 1 from public.matches m where m.event_id=e.id and m.status='done' and m.b is not null and en.player_id in(m.a,m.b) and m.forfeit_by is null and not exists(select 1 from public.fh_competition_reviews v where v.source='formal' and v.game_id=m.id and v.decision='exclude'))
 or exists(select 1 from public.heats h join public.heat_entries he on he.heat_id=h.id where h.event_id=e.id and h.status='done' and he.player_id=en.player_id))
 group by e.store_id,st.name order by max(e.starts_at) desc limit 100)s),'[]') else '[]'::jsonb end);
end$$;
revoke all on function public.fh_showcase(uuid),public.fh_showcase_save(text,uuid[],boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.fh_showcase(uuid),public.fh_showcase_save(text,uuid[],boolean,boolean,boolean) to authenticated;

-- Director scene is a distinct write path, never changes tournament state.
create table if not exists public.fh_broadcast(
 event_id uuid primary key references public.events(id) on delete cascade,
 mode text not null check(mode in('auto','intro','score','bracket','results','awards','break','stations')),
 station int not null check(station between 1 and 16),row_id uuid,
 until_at timestamptz,revision bigint not null default 1, updated_at timestamptz not null default now()
);
alter table public.fh_broadcast enable row level security;
revoke all on public.fh_broadcast from public,anon,authenticated;
grant select on public.fh_broadcast to anon,authenticated;
drop policy if exists fh_broadcast_public on public.fh_broadcast;
create policy fh_broadcast_public on public.fh_broadcast for select to anon,authenticated using(exists(select 1 from public.events e where e.id=event_id));
create or replace function public.fh_broadcast_set(p_event uuid,p_mode text,p_station int,p_row uuid,p_minutes int,p_expected bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare e public.events%rowtype;v bigint;begin
 select * into e from public.events where id=p_event for update;
 if not found or auth.uid() is null or not public.can_score(e.store_id) then raise exception '無本館導播權限';end if;
 if p_mode is null or p_mode not in('auto','intro','score','bracket','results','awards','break','stations') or p_station is null or p_station not between 1 and e.stations or p_expected is null or p_expected<0 or p_minutes is null or p_minutes not between 0 and 60 then raise exception '轉播設定無效';end if;
 if p_mode='awards' and e.status<>'finished' then raise exception '尚未正式完賽';end if;
 if p_row is not null and not (case when e.participant_mode='multi' then exists(select 1 from public.heats h where h.id=p_row and h.event_id=e.id and h.station=p_station) else exists(select 1 from public.matches m where m.id=p_row and m.event_id=e.id and m.station=p_station) end) then raise exception '不是本場指定場地的對戰';end if;
 select revision into v from public.fh_broadcast where event_id=p_event;
 if coalesce(v,0)<>p_expected then raise exception '另一位導播已更新，請重新讀取';end if;
 insert into public.fh_broadcast(event_id,mode,station,row_id,until_at,revision,updated_at)
 values(p_event,p_mode,p_station,p_row,case when p_mode='break' and p_minutes>0 then now()+make_interval(mins=>p_minutes) end,coalesce(v,0)+1,now())
 on conflict(event_id) do update set mode=excluded.mode,station=excluded.station,row_id=excluded.row_id,until_at=excluded.until_at,revision=excluded.revision,updated_at=excluded.updated_at returning revision into v;
 return v;
end$$;
revoke all on function public.fh_broadcast_set(uuid,text,int,uuid,int,bigint) from public,anon,authenticated;
grant execute on function public.fh_broadcast_set(uuid,text,int,uuid,int,bigint) to authenticated;
do $$begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='fh_broadcast') then alter publication supabase_realtime add table public.fh_broadcast;end if;
end$$;
create or replace function public.fh_screen_brand(p_event uuid) returns text
language sql stable security definer set search_path='' as $$
 select p.logo_path from public.events e join public.fh_dojo_profiles p on p.store_id=e.store_id where e.id=p_event
$$;
revoke all on function public.fh_screen_brand(uuid) from public,anon,authenticated;
grant execute on function public.fh_screen_brand(uuid) to anon,authenticated;
-- Narrow invoker projection: existing RLS continues to apply, explicit public fields only.
create or replace function public.fh_screen_snapshot(p_event uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 with e as materialized(select id,name,store_id,status,starts_at,sport,participant_mode,stations,format,score_rule,target_score,score_direction,custom_rule,champion,capacity,revival_enabled,prize_awarded_at,prize_awards from public.events where id=p_event),
 m as materialized(select id,event_id,round,position,station,group_name,a,b,score_a,score_b,winner,status,finished_at,forfeit_by from public.matches where event_id=p_event),
 en as materialized(select event_id,player_id,checked_in,seed,bib_no from public.entries where event_id=p_event),
 h as materialized(select id,event_id,round,position,station,advance_count,status,finished_at from public.heats where event_id=p_event),
 he as materialized(select x.heat_id,x.player_id,x.score,x.place from public.heat_entries x join h on h.id=x.heat_id),
 ids as (select player_id id from en union select a from m union select b from m union select winner from m union select champion from e union select player_id from he)
 select jsonb_build_object('event',(select to_jsonb(e) from e),'store',(select jsonb_build_object('id',s.id,'name',s.name,'region',s.region,'logo_path',public.fh_screen_brand(p_event)) from public.stores s join e on s.id=e.store_id),
 'matches',coalesce((select jsonb_agg(to_jsonb(m) order by round,position,id) from m),'[]'),
 'entries',coalesce((select jsonb_agg(to_jsonb(en) order by player_id) from en),'[]'),
 'heats',coalesce((select jsonb_agg(to_jsonb(h) order by round,position,id) from h),'[]'),
 'heat_entries',coalesce((select jsonb_agg(to_jsonb(he) order by heat_id,player_id) from he),'[]'),
 'event_teams',coalesce((select jsonb_agg(jsonb_build_object('event_id',t.event_id,'captain_id',t.captain_id,'team_id',t.team_id,'team_name',t.team_name)) from public.event_teams t where t.event_id=p_event),'[]'),
 'profiles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'display_name',p.display_name)) from public.profiles p join ids using(id)),'[]'),
 'draw',(select jsonb_build_object('event_id',d.event_id,'slots',d.slots,'seeds',d.seeds,'revision',d.revision,'published_at',d.published_at) from public.fh_event_draws d join e on e.id=d.event_id where e.status='open' and e.format='single'),
 'calls',coalesce((select jsonb_agg(jsonb_build_object('event_id',c.event_id,'station',c.station,'match_id',c.match_id,'heat_id',c.heat_id,'state',c.state,'call_id',c.call_id,'called_at',c.called_at)) from public.fh_station_calls c join e on e.id=c.event_id where e.status='running'),'[]'),
 'broadcast',(select to_jsonb(b) from public.fh_broadcast b join e on e.id=b.event_id))
 where exists(select 1 from e)
$$;
revoke all on function public.fh_screen_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.fh_screen_snapshot(uuid) to anon,authenticated;
-- Names are already public. Cosmetic display on anonymous projections is opt-in only;
-- never read auth.users or private social information. At most two selected contestants.
create or replace function public.fh_broadcast_identity(p_event uuid,p_row uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(p.id,jsonb_build_object('equipment',public.fh_public_equipment(p.id),'rank',case when e.sport='PLAKORO寶可骰' then (select jsonb_build_object('points',q.points,'tier',q.tier) from public.duel_rating_board q where q.player_id=p.id) else null end)),'{}')
 from public.matches m join public.events e on e.id=m.event_id join public.profiles p on p.id in(m.a,m.b)
 join public.fh_showcase_prefs f on f.player_id=p.id and f.broadcast_identity
 where e.id=p_event and m.id=p_row and e.participant_mode='individual'
$$;
revoke all on function public.fh_broadcast_identity(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fh_broadcast_identity(uuid,uuid) to anon,authenticated;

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
 select coalesce(jsonb_agg((to_jsonb(rows)-'player_id')||case when auth.uid() is not null then jsonb_build_object('id',player_id) else '{}'::jsonb end order by rank,player_id),'[]') from rows
$$;

create or replace function public.duel_spectator_view(p_token uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('revision',b.revision,'turn',b.turn_number,'phase',b.phase,'paused',b.referee_paused,
 'current',case when b.current_player=r.player_a then 'a' when b.current_player=r.player_b then 'b' end,
 'winner',case when b.winner=r.player_a then 'a' when b.winner=r.player_b then 'b' end,
 'a',jsonb_build_object('name',coalesce(pa.display_name,'玩家 A'),'roster',public.duel_spectator_roster(ra.roster,b.state_a)),
 'b',jsonb_build_object('name',coalesce(pb.display_name,'玩家 B'),'roster',public.duel_spectator_roster(rb.roster,b.state_b)),
 'actions',coalesce((select jsonb_agg(x.item order by x.rev desc) from (
   select a.revision rev,jsonb_build_object('revision',a.revision,'turn',a.turn_number,
   'side',case when a.player_id=r.player_a then 'a' else 'b' end,'action',a.action,
   'character',a.detail->>'character','skill',a.detail->>'skill','success',a.detail->'success','dice',a.detail->'dice',
   'damage',a.detail->'damage','weakness_bonus',a.detail->'weakness_bonus','weakness_damage',a.detail->'weakness_damage','total_hp_delta',a.detail->'total_hp_delta','knockout',a.detail->'knockout','base_immune',a.detail->'base_immune','chain_count',a.detail->'chain_count','simultaneous_miss',a.detail->'simultaneous_miss','from',a.detail->>'from','to',a.detail->>'to') item
   from public.duel_battle_actions a where a.room_id=r.id and a.action in('attack','swap','forced_swap')
   and not exists(select 1 from public.duel_review_audit u where u.room_id=r.id and u.action='undo' and u.target_revision=a.revision)
   order by a.revision desc limit 8) x),'[]'),
 'updated_at',b.updated_at)
 from public.duel_spectator_shares s join public.duel_rooms r on r.id=s.room_id
 join public.duel_battles b on b.room_id=r.id
 join public.duel_room_rosters ra on ra.room_id=r.id and ra.player_id=r.player_a
 join public.duel_room_rosters rb on rb.room_id=r.id and rb.player_id=r.player_b
 left join public.profiles pa on pa.id=r.player_a left join public.profiles pb on pb.id=r.player_b
 where s.token=p_token and s.consent_a and s.consent_b and r.status='started' and b.phase in('action','replace','finished','draw')
$$;

-- Real-world queries: participant history, scoped station queues, award ownership, undo checks.
create index if not exists fh260_matches_a_history on public.matches(a,finished_at desc) where status='done';
create index if not exists fh260_matches_b_history on public.matches(b,finished_at desc) where status='done';
create index if not exists fh260_matches_station on public.matches(event_id,station,round,position) where status='pending';
create index if not exists fh260_entries_player on public.entries(player_id,event_id);
create index if not exists fh260_heats_station on public.heats(event_id,station,round,position) where status='pending';
create index if not exists fh260_heat_player on public.heat_entries(player_id,heat_id);
create index if not exists fh260_award_player on public.fh_achievement_awards(player_id) where not revoked;
create index if not exists fh260_actions_player on public.duel_battle_actions(player_id,room_id,revision);
create index if not exists fh260_review_undo on public.duel_review_audit(room_id,target_revision) where action='undo';
create index if not exists fh260_events_store_status on public.events(store_id,status,starts_at);
-- Read-only operational report. Estimates, not billing quotas or complete RLS audit.
create or replace function public.fh_operations_health() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員';end if;
 return jsonb_build_object('checked_at',now(),'tables',(select coalesce(jsonb_agg(to_jsonb(t) order by t.bytes desc),'[]') from (
 select c.relname name,pg_total_relation_size(c.oid) bytes,greatest(0,c.reltuples)::bigint estimated_rows,c.relrowsecurity rls,
 has_table_privilege('anon',c.oid,'SELECT') anon_select,has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE') anon_write
 from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname='public' and c.relkind in('r','p')
 )t),'public_bytes',(select coalesce(sum(pg_total_relation_size(c.oid)),0) from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname='public' and c.relkind='r'));
end$$;
revoke all on function public.fh_operations_health() from public,anon,authenticated;
grant execute on function public.fh_operations_health() to authenticated;
commit;
