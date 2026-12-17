-- V2.33 Permanent player identity code, distinct from the one-use attendance QR.
begin;
create table if not exists public.fh_player_cards(
 player_id uuid primary key references public.profiles(id) on delete cascade,
 player_no bigint generated always as identity unique,
 code text not null unique default upper(replace(gen_random_uuid()::text,'-','')) check(code~'^[A-F0-9]{32}$'),
 issued_at timestamptz not null default now()
);
alter table public.fh_player_cards enable row level security;
revoke all on public.fh_player_cards from public,anon,authenticated;
create or replace function public.fh_card_payload(p_player uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('code',c.code,'player_no',c.player_no,'name',p.display_name,'issued_at',c.issued_at,
 'dojo',(select s.name from public.fh_dojo_memberships m join public.stores s on s.id=m.store_id where m.player_id=p.id and m.ended_at is null and s.active limit 1),
 'ratings',(select jsonb_object_agg(key,jsonb_build_object('rating',value->'rating')) from jsonb_each(public.fh_profile_sports(p.id))),'seasons',public.fh_current_competition(p.id))
 from public.fh_player_cards c join public.profiles p on p.id=c.player_id where c.player_id=p_player
$$;
create or replace function public.fh_my_player_card() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();begin
 if u is null or not exists(select 1 from public.profiles where id=u) then raise exception '請先登入';end if;
 insert into public.fh_player_cards(player_id) values(u) on conflict(player_id) do nothing;
 return public.fh_card_payload(u);
end$$;
create or replace function public.fh_lookup_player_card(p_store uuid,p_code text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid;begin
 if auth.uid() is null or p_store is null or not public.can_score(p_store) or not exists(select 1 from public.stores where id=p_store and active) then raise exception '僅本館授權人員可查驗選手證';end if;
 if p_code is null or p_code !~ '^[A-F0-9]{32}$' then raise exception '選手證代碼無效';end if;
 select player_id into u from public.fh_player_cards where code=p_code;
 if not found then raise exception '找不到選手證';end if;
 return public.fh_card_payload(u);
end$$;
revoke all on function public.fh_card_payload(uuid),public.fh_my_player_card(),public.fh_lookup_player_card(uuid,text) from public,anon,authenticated;
grant execute on function public.fh_my_player_card(),public.fh_lookup_player_card(uuid,text) to authenticated;
commit;
