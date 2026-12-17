-- V2.15: opt-in, revocable, capability-link spectator view. No public raw tables.
begin;
create table if not exists public.duel_spectator_shares(
 room_id uuid primary key references public.duel_rooms(id) on delete cascade,
 consent_a boolean not null default false,
 consent_b boolean not null default false,
 token uuid unique,
 check((token is not null)=(consent_a and consent_b))
);
alter table public.duel_spectator_shares enable row level security;
revoke all on public.duel_spectator_shares from public,anon,authenticated;

create or replace function public.duel_spectator_status(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.duel_rooms%rowtype; s public.duel_spectator_shares%rowtype;
begin
 select * into r from public.duel_rooms where id=p_room and auth.uid() in(player_a,player_b);
 if not found then raise exception '無權讀取觀戰設定';end if;
 select * into s from public.duel_spectator_shares where room_id=p_room;
 return jsonb_build_object('consent_a',coalesce(s.consent_a,false),'consent_b',coalesce(s.consent_b,false),
 'token',case when r.status='started' then s.token else null end);
end$$;

create or replace function public.duel_spectator_consent(p_room uuid,p_allow boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.duel_rooms%rowtype;s public.duel_spectator_shares%rowtype; aa boolean;bb boolean;
begin
 if p_allow is null then raise exception '無效設定';end if;
 select * into r from public.duel_rooms where id=p_room for update;
 if not found or auth.uid() is null or auth.uid() not in(r.player_a,coalesce(r.player_b,r.player_a)) then raise exception '無權操作觀戰設定';end if;
 if p_allow and (r.status<>'started' or not exists(select 1 from public.duel_battles where room_id=p_room and phase in('action','replace','finished','draw'))) then raise exception '決鬥開始後才能開放觀戰';end if;
 insert into public.duel_spectator_shares(room_id) values(p_room) on conflict do nothing;
 select * into s from public.duel_spectator_shares where room_id=p_room for update;
 aa:=case when auth.uid()=r.player_a then p_allow else s.consent_a end;
 bb:=case when auth.uid()=r.player_b then p_allow else s.consent_b end;
 update public.duel_spectator_shares set consent_a=aa,consent_b=bb,token=case when aa and bb then coalesce(s.token,gen_random_uuid()) else null end where room_id=p_room;
 return public.duel_spectator_status(p_room);
end$$;

-- Frozen public character details only, no lineup names, private skill choices, UUIDs or join codes.
create or replace function public.duel_spectator_roster(p_roster jsonb,p_state jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('name',c->>'name','image_path',c->>'image_path',
 'max_hp',c->'max_hp','hp',p_state->'hp'->(ord::int-1),'active',(ord::int-1)=(p_state->>'active')::int) order by ord),'[]')
 from jsonb_array_elements(p_roster) with ordinality q(c,ord)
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
   'damage',a.detail->'damage','from',a.detail->>'from','to',a.detail->>'to') item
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
revoke all on function public.duel_spectator_roster(jsonb,jsonb),public.duel_spectator_status(uuid),public.duel_spectator_consent(uuid,boolean),public.duel_spectator_view(uuid) from public,anon,authenticated;
grant execute on function public.duel_spectator_status(uuid),public.duel_spectator_consent(uuid,boolean) to authenticated;
grant execute on function public.duel_spectator_view(uuid) to anon,authenticated;
commit;
