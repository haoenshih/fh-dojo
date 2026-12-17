-- V2.19 additive: public-facing sanitized player cards, ranking movement,
-- and independent invite-only casual single-elimination Beyblade rooms.
begin;
create or replace function public.fh_player_card(p_player uuid,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; who uuid:=auth.uid();
begin
 if who is null then raise exception '請先登入';end if;
 if p_player is null or p_offset is null or p_offset<0 or p_offset>10000 then raise exception '無效查詢';end if;
 select jsonb_build_object('id',p.id,'name',p.display_name,
 'starts_at',(select starts_at from public.duel_rating_config where singleton),
 'avatar',case when u.raw_user_meta_data->>'picture' ~ '^https://lh[0-9]+[.]googleusercontent[.]com/' then u.raw_user_meta_data->>'picture' else null end,
 'rating',coalesce((select to_jsonb(q)-'player_id' from public.duel_rating_board q where q.player_id=p.id),jsonb_build_object('rank',null,'points',1000,'tier','bronze','games',0,'current_streak',0,'wins',0,'losses',0,'draws',0)),
 'history',coalesce((select jsonb_agg(x.item order by x.finished desc,x.id desc) from (
 select b.updated_at finished,r.id,jsonb_build_object('room_id',case when who=p_player then r.id else null end,'date',b.updated_at,'opponent',opp.display_name,'mode',case when r.ban_enabled then 'BAN 選' else '一般賽' end,
 'result',case when b.phase='draw' then 'draw' when b.winner=p_player then 'win' else 'loss' end,
 'delta',l.delta,'rated',l.room_id is not null) item
 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id
 join public.profiles opp on opp.id=case when r.player_a=p_player then r.player_b else r.player_a end
 left join public.duel_rating_ledger l on l.room_id=r.id and l.player_id=p_player
 where p_player in(r.player_a,r.player_b) and b.phase in('finished','draw') and not b.referee_paused
 order by b.updated_at desc,r.id desc offset p_offset limit 30)x),'[]'::jsonb))
 into result from public.profiles p join auth.users u on u.id=p.id where p.id=p_player;
 if result is null then raise exception '找不到玩家';end if;
 return result;
end$$;
revoke all on function public.fh_player_card(uuid,integer) from public,anon,authenticated;
grant execute on function public.fh_player_card(uuid,integer) to authenticated;
create or replace function public.fh_duel_room_results() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(x.item),'[]'::jsonb) from (
 select jsonb_build_object('room_id',r.id,'result',case when b.phase='draw' then 'draw' when b.winner=auth.uid() then 'win' else 'loss' end,'rated',l.room_id is not null,'delta',l.delta) item
 from (select * from public.duel_rooms where auth.uid() in(player_a,player_b) order by updated_at desc limit 100) r
 join public.duel_battles b on b.room_id=r.id left join public.duel_rating_ledger l on l.room_id=r.id and l.player_id=auth.uid()
 where b.phase in('finished','draw') and not b.referee_paused
 ) x
$$;
revoke all on function public.fh_duel_room_results() from public,anon,authenticated;
grant execute on function public.fh_duel_room_results() to authenticated;
-- Rank change is computed against the board just before the last eligible room
-- in the existing deterministic ledger order, not invented from browser state.
create or replace function public.fh_duel_rank_movement(p_limit integer default 10) returns jsonb
language sql stable security definer set search_path='' as $$
 with latest as (select room_id from public.duel_rating_matches order by started_at desc,room_id desc limit 1),
 prior_games as (select l.* from public.duel_rating_ledger l where l.room_id not in(select room_id from latest)),
 totals as (select player_id,count(*) filter(where result='win') wins,count(*) filter(where result='loss') losses from prior_games group by player_id),
 final as (select distinct on(player_id) player_id,points from prior_games order by player_id,game_no desc),
 prior as (select t.player_id,rank() over(order by f.points desc,t.wins desc,t.losses asc) pos from totals t join final f using(player_id)),
 rows as (select q.rank,q.points,p.display_name name,q.tier,pr.pos previous_rank,case when pr.pos is null then null else pr.pos-q.rank end movement,q.player_id
 from public.duel_rating_board q join public.profiles p on p.id=q.player_id left join prior pr on pr.player_id=q.player_id order by q.rank,q.player_id limit greatest(1,least(coalesce(p_limit,10),100)))
 select coalesce(jsonb_agg(to_jsonb(rows)-'player_id' order by rank,player_id),'[]'::jsonb) from rows
$$;
revoke all on function public.fh_duel_rank_movement(integer) from public,anon,authenticated;
grant execute on function public.fh_duel_rank_movement(integer) to anon,authenticated;

create table if not exists public.fh_blade_rooms(
 id uuid primary key default gen_random_uuid(),code text unique not null check(code~'^[A-F0-9]{12}$'),
 host uuid not null references public.profiles(id),title text not null check(char_length(title) between 1 and 60),
 capacity integer not null check(capacity between 2 and 32),target integer not null check(target between 1 and 99),
 status text not null default 'lobby' check(status in('lobby','running','finished','closed')),
 champion uuid references public.profiles(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists public.fh_blade_entries(
 room_id uuid references public.fh_blade_rooms(id) on delete cascade,player_id uuid references public.profiles(id) on delete cascade,
 seed integer,primary key(room_id,player_id)
);
create table if not exists public.fh_blade_matches(
 id uuid primary key default gen_random_uuid(),room_id uuid not null references public.fh_blade_rooms(id) on delete cascade,
 round integer not null,position integer not null,a uuid not null references public.profiles(id),b uuid references public.profiles(id),
 score_a integer,score_b integer,winner uuid references public.profiles(id),unique(room_id,round,position),
 check(a<>b),check(winner is null or winner in(a,b))
);
alter table public.fh_blade_rooms enable row level security;
alter table public.fh_blade_entries enable row level security;
alter table public.fh_blade_matches enable row level security;
revoke all on public.fh_blade_rooms,public.fh_blade_entries,public.fh_blade_matches from public,anon,authenticated;
create or replace function public.fh_blade_list() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(x.item order by x.updated_at desc),'[]'::jsonb) from (
 select r.updated_at,to_jsonb(r)||jsonb_build_object('result',case when r.status='finished' then case when r.champion=auth.uid() then 'win' else 'loss' end else null end) item
 from public.fh_blade_rooms r join public.fh_blade_entries e on e.room_id=r.id and e.player_id=auth.uid() order by r.updated_at desc limit 100)x
$$;
create or replace function public.fh_blade_state(p_room uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare out jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.fh_blade_entries where room_id=p_room and player_id=auth.uid()) then raise exception '無房間權限';end if;
 select to_jsonb(r)||jsonb_build_object('entries',coalesce((select jsonb_agg(jsonb_build_object('id',e.player_id,'name',p.display_name,'seed',e.seed) order by e.seed nulls last,e.player_id) from public.fh_blade_entries e join public.profiles p on p.id=e.player_id where e.room_id=r.id),'[]'::jsonb),
 'matches',coalesce((select jsonb_agg(to_jsonb(m) order by m.round,m.position) from public.fh_blade_matches m where m.room_id=r.id),'[]'::jsonb)) into out from public.fh_blade_rooms r where r.id=p_room;return out;
end$$;
create or replace function public.fh_blade_create(p_title text,p_capacity integer,p_target integer) returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); rid uuid;
begin
 if who is null then raise exception '請先登入';end if;
 if p_title is null or char_length(btrim(p_title)) not between 1 and 60 or p_capacity is null or p_capacity not between 2 and 32 or p_target is null or p_target not between 1 and 99 then raise exception '房間設定無效';end if;
 perform 1 from public.profiles where id=who for update;
 if (select count(*) from public.fh_blade_rooms where host=who and status in('lobby','running'))>=10 then raise exception '尚有太多未結束房間，請先關閉舊房間';end if;
 insert into public.fh_blade_rooms(code,host,title,capacity,target) values(upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),who,btrim(p_title),p_capacity,p_target) returning id into rid;
 insert into public.fh_blade_entries(room_id,player_id) values(rid,who);return rid;
end$$;
create or replace function public.fh_blade_join(p_code text) returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid();r public.fh_blade_rooms%rowtype;
begin
 if who is null then raise exception '請先登入';end if;
 select * into r from public.fh_blade_rooms where code=upper(btrim(p_code)) for update;
 if not found then raise exception '房間不存在';end if;
 if exists(select 1 from public.fh_blade_entries where room_id=r.id and player_id=who) then return r.id;end if;
 if r.status<>'lobby' or (select count(*) from public.fh_blade_entries where room_id=r.id)>=r.capacity then raise exception '已開賽或額滿';end if;
 insert into public.fh_blade_entries(room_id,player_id) values(r.id,who);update public.fh_blade_rooms set updated_at=now() where id=r.id;return r.id;
end$$;
-- Standard power-of-two bracket: first-round byes distributed among pairs.
create or replace function public.fh_blade_start(p_room uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.fh_blade_rooms%rowtype; ids uuid[];n integer;size integer:=2;half integer;i integer;a uuid;b uuid;
begin
 select * into r from public.fh_blade_rooms where id=p_room for update;
 if auth.uid() is null or not found or r.host<>auth.uid() or r.status<>'lobby' then raise exception '只有房主可開始尚未開賽的房間';end if;
 select array_agg(player_id order by random()) into ids from public.fh_blade_entries where room_id=p_room;
 n:=coalesce(array_length(ids,1),0);if n<2 then raise exception '至少兩位玩家';end if;
 while size<n loop size:=size*2;end loop;half:=size/2;
 for i in 1..n loop update public.fh_blade_entries set seed=i where room_id=p_room and player_id=ids[i];end loop;
 for i in 1..half loop a:=ids[i];b:=ids[size+1-i];insert into public.fh_blade_matches(room_id,round,position,a,b,winner) values(p_room,1,i,a,b,case when b is null then a else null end);end loop;
 update public.fh_blade_rooms set status='running',updated_at=now() where id=p_room;
end$$;
create or replace function public.fh_blade_score(p_room uuid,p_match uuid,p_a integer,p_b integer) returns void language plpgsql security definer set search_path='' as $$
declare r public.fh_blade_rooms%rowtype;m public.fh_blade_matches%rowtype;ids uuid[];n integer;i integer;w uuid;
begin
 select * into r from public.fh_blade_rooms where id=p_room for update;
 if auth.uid() is null or not found or r.host<>auth.uid() or r.status<>'running' then raise exception '只有房主可登錄進行中比賽';end if;
 select * into m from public.fh_blade_matches where id=p_match and room_id=p_room;
 if not found or m.winner is not null or m.b is null then raise exception '場次不存在或已結算';end if;
 if p_a is null or p_b is null or least(p_a,p_b)<0 or greatest(p_a,p_b)>r.target+3 or greatest(p_a,p_b)<r.target or least(p_a,p_b)>=r.target then raise exception '比分無效，須只有一方達目標分';end if;
 w:=case when p_a>p_b then m.a else m.b end;
 update public.fh_blade_matches set score_a=p_a,score_b=p_b,winner=w where id=p_match;
 if not exists(select 1 from public.fh_blade_matches where room_id=p_room and round=m.round and winner is null) then
 select array_agg(winner order by position) into ids from public.fh_blade_matches where room_id=p_room and round=m.round;
 n:=array_length(ids,1);
 if n=1 then update public.fh_blade_rooms set status='finished',champion=ids[1],updated_at=now() where id=p_room;else
 for i in 1..(n/2) loop insert into public.fh_blade_matches(room_id,round,position,a,b) values(p_room,m.round+1,i,ids[2*i-1],ids[2*i]);end loop;end if;
 end if;update public.fh_blade_rooms set updated_at=now() where id=p_room;
end$$;
create or replace function public.fh_blade_close(p_room uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.fh_blade_rooms set status='closed',updated_at=now() where id=p_room and host=auth.uid() and status in('lobby','running');
 if not found then raise exception '房主才可關閉未完賽房間';end if;
end$$;
revoke all on function public.fh_blade_list(),public.fh_blade_state(uuid),public.fh_blade_create(text,integer,integer),public.fh_blade_join(text),public.fh_blade_start(uuid),public.fh_blade_score(uuid,uuid,integer,integer),public.fh_blade_close(uuid) from public,anon,authenticated;
grant execute on function public.fh_blade_list(),public.fh_blade_state(uuid),public.fh_blade_create(text,integer,integer),public.fh_blade_join(text),public.fh_blade_start(uuid),public.fh_blade_score(uuid,uuid,integer,integer),public.fh_blade_close(uuid) to authenticated;
commit;
