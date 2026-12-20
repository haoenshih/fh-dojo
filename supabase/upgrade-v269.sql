-- FH V2.64–2.69: additive, separate team league; prior team memberships and events remain intact.
begin;
create table if not exists public.fh_team_identity(
 team_id uuid primary key references public.teams(id) on delete cascade,
 theme text not null default 'violet' check(theme in('violet','ice','flame','gold','forest','shadow')),
 emblem text not null default 'shield' check(emblem in('shield','crown','bolt','star','flame','blade','dragon','crystal')),
 logo_path text, cover_path text, announcement text not null default '' check(length(announcement)<=500),
 updated_at timestamptz not null default now()
);
alter table public.fh_team_identity add column if not exists equipped_title text not null default 'none';
create table if not exists public.fh_team_roles(
 team_id uuid not null references public.teams(id) on delete cascade,
 player_id uuid not null references public.profiles(id) on delete cascade,
 role text not null default 'member' check(role in('member','vice','elite')), representative boolean not null default false,
 primary key(team_id,player_id)
);
create unique index if not exists fh_team_one_vice on public.fh_team_roles(team_id) where role='vice';
create table if not exists public.fh_team_battles(
 id uuid primary key default gen_random_uuid(),
 team_a uuid not null references public.teams(id),team_b uuid not null references public.teams(id),
 name_a text not null,name_b text not null,store_id uuid references public.stores(id) on delete set null,store_name text not null,
 mode text not null check(mode in('fixed','wheel','captain','mixed')),
 size int not null check(size in(3,5,7)),sport text not null check(sport in('戰鬥陀螺','PLAKORO寶可骰','mixed')),
 status text not null default 'challenged' check(status in('challenged','lineup','running','finished','cancelled')),
 ready_a boolean not null default false,ready_b boolean not null default false,
 home_a uuid,home_b uuid, wins_a int not null default 0,wins_b int not null default 0,
 winner uuid, rated boolean not null default false, rated_day date,
 created_at timestamptz not null default now(),finished_at timestamptz,cancel_reason text,
 check(team_a<>team_b),check(winner is null or winner in(team_a,team_b)),
 check((mode='mixed')=(sport='mixed')),check(mode not in('mixed','captain') or size=5)
);
create unique index if not exists fh_team_pair_daily on public.fh_team_battles(least(team_a,team_b),greatest(team_a,team_b),rated_day) where rated;
create unique index if not exists fh_team_pair_active on public.fh_team_battles(least(team_a,team_b),greatest(team_a,team_b)) where status in('challenged','lineup','running');
create index if not exists fh_team_battles_a on public.fh_team_battles(team_a,created_at desc);
create index if not exists fh_team_battles_b on public.fh_team_battles(team_b,created_at desc);
create index if not exists fh_team_battles_store on public.fh_team_battles(store_id,status);
create table if not exists public.fh_team_lineups(
 battle_id uuid not null references public.fh_team_battles(id) on delete cascade, side text not null check(side in('a','b')),
 players uuid[] not null, names text[] not null, primary key(battle_id,side)
);
create table if not exists public.fh_team_games(
 battle_id uuid not null references public.fh_team_battles(id) on delete cascade,position int not null,
 player_a uuid not null,player_b uuid not null,name_a text not null,name_b text not null,
 index_a int not null,index_b int not null,sport text not null,
 score_a int,score_b int,winner_side text check(winner_side in('a','b')),referee uuid,finished_at timestamptz,
 primary key(battle_id,position)
);
do $$declare t text;begin
 foreach t in array array['fh_team_identity','fh_team_roles','fh_team_battles','fh_team_lineups','fh_team_games'] loop
  execute format('alter table public.%I enable row level security',t);execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end$$;
create or replace function public.fh_team_member(t uuid,p uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.teams x join public.profiles f on f.id=p and f.event_bot_event_id is null where x.id=t and (x.owner_id=p or exists(select 1 from public.team_requests r where r.team_id=t and r.player_id=p and r.status='accepted')))
$$;
create or replace function public.fh_team_manage(t uuid) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (exists(select 1 from public.teams where id=t and owner_id=auth.uid()) or (public.fh_team_member(t,auth.uid()) and exists(select 1 from public.fh_team_roles where team_id=t and player_id=auth.uid() and role='vice')))
$$;
create or replace function public.fh_team_role(p_team uuid,p_player uuid,p_role text,p_rep boolean) returns void language plpgsql security definer set search_path='' as $$
declare t public.teams;begin
 select * into t from public.teams where id=p_team for update;
 if not found or auth.uid() is distinct from t.owner_id or p_player=t.owner_id or not public.fh_team_member(t.id,p_player) or p_role not in('member','elite','vice') or p_rep is null then raise exception '僅隊長可設定現有隊員職位';end if;
 if p_role='vice' then update public.fh_team_roles set role='member' where team_id=t.id and role='vice' and player_id<>p_player;end if;
 insert into public.fh_team_roles(team_id,player_id,role,representative) values(t.id,p_player,p_role,p_rep) on conflict(team_id,player_id) do update set role=excluded.role,representative=excluded.representative;
end$$;
create or replace function public.fh_team_role_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='DELETE' then delete from public.fh_team_roles where team_id=old.team_id and player_id=old.player_id;return old;end if;
 if new.status<>'accepted' then delete from public.fh_team_roles where team_id=new.team_id and player_id=new.player_id;end if;return new;
end$$;
drop trigger if exists fh_team_role_cleanup on public.team_requests;
create trigger fh_team_role_cleanup after update of status or delete on public.team_requests for each row execute function public.fh_team_role_cleanup();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('fh-team-art','fh-team-art',true,5242880,array['image/png','image/jpeg','image/webp']) on conflict(id) do nothing;
drop policy if exists fh_team_art_upload on storage.objects;
create policy fh_team_art_upload on storage.objects for insert to authenticated with check(bucket_id='fh-team-art' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](png|jpg|webp)$' and public.fh_team_manage(case when name ~ '^[0-9a-f-]{36}/' then split_part(name,'/',1)::uuid end));
create or replace function public.fh_team_identity_save(p_team uuid,p_theme text,p_emblem text,p_announcement text,p_logo text,p_cover text) returns void language plpgsql security definer set search_path='' as $$
declare f text;begin
 perform 1 from public.teams where id=p_team for update;
 if not public.fh_team_manage(p_team) then raise exception '無戰隊管理權限';end if;
 if p_cover is not null and not exists(select 1 from public.fh_team_stats where team_id=p_team and level>=5) and not exists(select 1 from public.fh_team_identity where team_id=p_team and cover_path=p_cover) then raise exception 'LV.5 解鎖自訂旗幟／封面';end if;
 foreach f in array array[p_logo,p_cover] loop
  if f is not null and (f !~ ('^'||p_team::text||'/[0-9a-f-]{36}[.](png|jpg|webp)$') or not exists(select 1 from storage.objects where bucket_id='fh-team-art' and name=f)) then raise exception '圖片尚未完成上傳或非本戰隊圖片';end if;
 end loop;
 insert into public.fh_team_identity(team_id,theme,emblem,announcement,logo_path,cover_path) values(p_team,p_theme,p_emblem,btrim(p_announcement),p_logo,p_cover)
 on conflict(team_id) do update set theme=excluded.theme,emblem=excluded.emblem,announcement=excluded.announcement,logo_path=excluded.logo_path,cover_path=excluded.cover_path,updated_at=now();
end$$;
create or replace function public.fh_team_challenge(p_team uuid,p_other uuid,p_store uuid,p_mode text,p_size int,p_sport text) returns uuid language plpgsql security definer set search_path='' as $$
declare a public.teams;b public.teams;s public.stores;r uuid;begin
 if not public.fh_team_manage(p_team) or p_team=p_other or p_mode not in('fixed','wheel','captain','mixed') or p_size not in(3,5,7) or p_sport not in('戰鬥陀螺','PLAKORO寶可骰','mixed') then raise exception '挑戰設定無效';end if;
 select * into a from public.teams where id=p_team;select * into b from public.teams where id=p_other;
 select * into s from public.stores where id=p_store and active;
 if a.id is null or b.id is null or a.owner_id=b.owner_id or s.id is null then raise exception '請選擇不同戰隊及營運道館';end if;
 if (select count(*) from public.fh_team_battles where status in('challenged','lineup','running') and (team_a=p_team or team_b=p_team))>=5 then raise exception '尚有5場未完成的戰隊對抗';end if;
 insert into public.fh_team_battles(team_a,team_b,name_a,name_b,store_id,store_name,mode,size,sport) values(a.id,b.id,a.name,b.name,s.id,s.name,p_mode,p_size,p_sport) returning id into r;return r;
end$$;
create or replace function public.fh_team_challenge_action(p_battle uuid,p_action text,p_reason text default '') returns void language plpgsql security definer set search_path='' as $$
declare b public.fh_team_battles;begin
 select * into b from public.fh_team_battles where id=p_battle for update;if not found then raise exception '對抗賽不存在';end if;
 if p_action='accept' and b.status='challenged' and public.fh_team_manage(b.team_b) then
  update public.fh_team_battles set status='lineup' where id=b.id;
 elsif p_action='cancel' and ((b.status in('challenged','lineup') and (public.fh_team_manage(b.team_a) or public.fh_team_manage(b.team_b))) or (b.status='running' and auth.uid() is not null and public.can_manage(b.store_id) and not public.fh_team_member(b.team_a,auth.uid()) and not public.fh_team_member(b.team_b,auth.uid()) and not exists(select 1 from public.fh_team_lineups l where l.battle_id=b.id and auth.uid()=any(l.players)))) then
  if length(btrim(coalesce(p_reason,''))) not between 1 and 500 then raise exception '請填寫取消原因';end if;
  update public.fh_team_battles set status='cancelled',cancel_reason=btrim(p_reason),finished_at=now() where id=b.id;
 else raise exception '目前無權限或狀態已變更';end if;
end$$;
create or replace function public.fh_team_game_insert(b public.fh_team_battles,p_pos int,ia int,ib int) returns void language plpgsql security definer set search_path='' as $$
declare a public.fh_team_lineups;c public.fh_team_lineups;sp text;begin
 select * into a from public.fh_team_lineups where battle_id=b.id and side='a';select * into c from public.fh_team_lineups where battle_id=b.id and side='b';
 sp:=case when b.sport='mixed' then case when p_pos%2=1 then '戰鬥陀螺' else 'PLAKORO寶可骰' end else b.sport end;
 insert into public.fh_team_games(battle_id,position,player_a,player_b,name_a,name_b,index_a,index_b,sport) values(b.id,p_pos,a.players[ia],c.players[ib],a.names[ia],c.names[ib],ia,ib,sp);
end$$;
create or replace function public.fh_team_lock_lineup(p_battle uuid,p_side text,p_players uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare b public.fh_team_battles;t uuid;other uuid;pid uuid;names text[];op uuid[];a uuid[];c uuid[];owner_a uuid;owner_b uuid;begin
 select * into b from public.fh_team_battles where id=p_battle for update;
 if not found or b.status<>'lineup' or p_side not in('a','b') then raise exception '不是可鎖定名單的對抗賽';end if;
 t:=case when p_side='a' then b.team_a else b.team_b end;other:=case when p_side='a' then b.team_b else b.team_a end;
 if not public.fh_team_manage(t) or (p_side='a' and b.ready_a) or (p_side='b' and b.ready_b) then raise exception '無權限或名單已鎖定';end if;
 perform 1 from public.teams where id in(t,other) order by id for update;
 select owner_id into owner_a from public.teams where id=b.team_a;select owner_id into owner_b from public.teams where id=b.team_b;
 if p_players is null or cardinality(p_players)<>b.size or (select count(distinct id) from unnest(p_players) id)<>b.size then raise exception '出戰名單人數不符或重複';end if;
 if b.mode='captain' and p_players[b.size] is distinct from (case when p_side='a' then owner_a else owner_b end) then raise exception '最後一席必須由隊長擔任';end if;
 foreach pid in array p_players loop if not public.fh_team_member(t,pid) then raise exception '有玩家不是本戰隊現有成員';end if;end loop;
 select players into op from public.fh_team_lineups where battle_id=b.id and side<>p_side;
 if op && p_players then raise exception '同一玩家不可代表雙方出戰，請調整本方名單';end if;
 select array_agg(f.display_name order by r.n) into names from unnest(p_players) with ordinality r(id,n) join public.profiles f on f.id=r.id;
 insert into public.fh_team_lineups values(b.id,p_side,p_players,names);
 update public.fh_team_battles set ready_a=ready_a or p_side='a',ready_b=ready_b or p_side='b' where id=b.id returning * into b;
 if b.ready_a and b.ready_b then
  select players into a from public.fh_team_lineups where battle_id=b.id and side='a';select players into c from public.fh_team_lineups where battle_id=b.id and side='b';
  if exists(select 1 from unnest(a) id where not public.fh_team_member(b.team_a,id)) or exists(select 1 from unnest(c) id where not public.fh_team_member(b.team_b,id)) then raise exception '對方名單有成員已退出，請取消後重新挑戰';end if;
  update public.fh_team_battles set status='running',home_a=(select store_id from public.fh_dojo_memberships where player_id=owner_a and ended_at is null),home_b=(select store_id from public.fh_dojo_memberships where player_id=owner_b and ended_at is null) where id=b.id returning * into b;
  perform public.fh_team_game_insert(b,1,1,1);
 end if;
end$$;
create or replace function public.fh_team_score(p_battle uuid,p_position int,p_a int,p_b int) returns void language plpgsql security definer set search_path='' as $$
declare b public.fh_team_battles;g public.fh_team_games;side text;ia int;ib int;done boolean;win uuid;d date; eligible boolean;begin
 select * into b from public.fh_team_battles where id=p_battle for update;
 if not found or b.status<>'running' or auth.uid() is null or b.store_id is null or not public.can_score(b.store_id) or public.fh_team_member(b.team_a,auth.uid()) or public.fh_team_member(b.team_b,auth.uid()) or exists(select 1 from public.fh_team_lineups l where l.battle_id=b.id and auth.uid()=any(l.players)) then raise exception '僅指定道館且未參賽的裁判可計分';end if;
 select * into g from public.fh_team_games where battle_id=b.id and position=p_position for update;
 if not found or g.finished_at is not null or p_a is null or p_b is null or least(p_a,p_b)<0 or p_a=p_b then raise exception '場次已結算或比分不合法';end if;
 if (g.sport='戰鬥陀螺' and (greatest(p_a,p_b) not between 4 and 7 or least(p_a,p_b)>=4)) or (g.sport='PLAKORO寶可骰' and (greatest(p_a,p_b)<>1 or least(p_a,p_b)<>0)) then raise exception '比分不符戰鬥陀螺4分制／寶可骰BO1';end if;
 side:=case when p_a>p_b then 'a' else 'b' end;
 update public.fh_team_games set score_a=p_a,score_b=p_b,winner_side=side,referee=auth.uid(),finished_at=now() where battle_id=b.id and position=p_position;
 update public.fh_team_battles set wins_a=wins_a+(side='a')::int,wins_b=wins_b+(side='b')::int where id=b.id returning * into b;
 if b.mode='wheel' then ia:=g.index_a+(side='b')::int;ib:=g.index_b+(side='a')::int;done:=ia>b.size or ib>b.size;win:=case when ib>b.size then b.team_a else b.team_b end;
 else ia:=p_position+1;ib:=ia;done:=greatest(b.wins_a,b.wins_b)>b.size/2;win:=case when b.wins_a>b.wins_b then b.team_a else b.team_b end;end if;
 if b.mode='captain' then done:=p_position=5 or (p_position=4 and b.wins_a<>b.wins_b);end if;
 if done then
  d:=(now() at time zone 'Asia/Taipei')::date;
  perform pg_advisory_xact_lock(hashtextextended(least(b.team_a,b.team_b)::text||greatest(b.team_a,b.team_b)::text,0));
  eligible:=not exists(select 1 from public.fh_team_battles x where x.rated and x.rated_day=d and least(x.team_a,x.team_b)=least(b.team_a,b.team_b) and greatest(x.team_a,x.team_b)=greatest(b.team_a,b.team_b));
  update public.fh_team_battles set status='finished',winner=win,rated=eligible,rated_day=d,finished_at=now() where id=b.id;
 else perform public.fh_team_game_insert(b,p_position+1,ia,ib);end if;
end$$;
-- Only completed and daily-eligible team challenges carry team points/xp.
create or replace view public.fh_team_stats as
 with results as(select b.*,p.id team_id,b.winner=p.id won from public.fh_team_battles b cross join lateral(values(b.team_a),(b.team_b))p(id) where b.status='finished' and b.rated),
 totals as(select team_id,count(*) games,count(*) filter(where won) wins,count(*) filter(where not won) losses,
 sum(case when won then 25 else -10 end) points,sum(case when won then 100 else 40 end) xp from results group by team_id)
 select t.id team_id,coalesce(x.games,0) games,coalesce(x.wins,0) wins,coalesce(x.losses,0) losses,coalesce(x.points,0) points,coalesce(x.xp,0) xp,
 least(50,1+floor(sqrt(coalesce(x.xp,0)/50.0)))::int level
 from public.teams t left join totals x on x.team_id=t.id;
revoke all on public.fh_team_stats from public,anon,authenticated;
create or replace function public.fh_team_board() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(z) order by z.rank),'[]') from (select s.*,t.name,t.tag,rank() over(order by s.points desc,s.wins desc,s.team_id) rank from public.fh_team_stats s join public.teams t on t.id=s.team_id where s.games>0 order by s.points desc,s.wins desc,s.team_id limit 100) z
$$;
create or replace function public.fh_team_detail(p_team uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with s as(select * from public.fh_team_stats where team_id=p_team),
 r as(select b.*,b.winner=p_team won,case when b.team_a=p_team then b.wins_a else b.wins_b end ours,case when b.team_a=p_team then b.wins_b else b.wins_a end theirs,
 case when b.team_a=p_team then b.home_a else b.home_b end our_home,case when b.team_a=p_team then b.home_b else b.home_a end their_home
 from public.fh_team_battles b where p_team in(b.team_a,b.team_b) and b.status='finished' and b.rated),
 streak as(select *,count(*) filter(where not won) over(order by finished_at,id) grp from r),
 streak_max as(select coalesce(max(n),0) n from(select count(*) filter(where won) n from streak group by grp) x),
 ac as(select jsonb_build_object('first_win',coalesce(bool_or(won),false),'sweep',coalesce(bool_or(won and mode='fixed' and size=5 and theirs=0),false),
 'comeback',exists(select 1 from r join public.fh_team_games g on g.battle_id=r.id and g.position<=2 where r.won and r.mode<>'wheel' group by r.id,r.team_a having count(*)=2 and bool_and(g.winner_side=(case when r.team_a=p_team then 'b' else 'a' end))),
 'streak10',(select n>=10 from streak_max),'wins100',count(*) filter(where won)>=100,
 'cross10',count(distinct their_home) filter(where won and our_home is not null and their_home<>our_home)>=10) a from r)
 select jsonb_build_object('identity',(select to_jsonb(i) from public.fh_team_identity i where i.team_id=p_team),'stats',(select to_jsonb(s) from s),'roles',coalesce((select jsonb_agg(to_jsonb(x)) from public.fh_team_roles x where x.team_id=p_team and public.fh_team_member(p_team,x.player_id)),'[]'),'achievements',(select a from ac))
$$;
create or replace function public.fh_team_equip_title(p_team uuid,p_title text) returns void language plpgsql security definer set search_path='' as $$
declare d jsonb;ok boolean;begin
 perform 1 from public.teams where id=p_team for update;
 if not public.fh_team_manage(p_team) or p_title is null then raise exception '無權限或稱號無效';end if;
 d:=public.fh_team_detail(p_team);
 ok:=p_title in('none','found') or (p_title='level50' and (d->'stats'->>'level')::int>=50) or (p_title in('first_win','sweep','comeback','streak10','wins100','cross10') and coalesce((d->'achievements'->>p_title)::boolean,false));
 if not coalesce(ok,false) then raise exception '尚未解鎖此稱號';end if;
 insert into public.fh_team_identity(team_id,equipped_title) values(p_team,p_title) on conflict(team_id) do update set equipped_title=excluded.equipped_title,updated_at=now();
end$$;
revoke all on function public.fh_team_equip_title(uuid,text) from public,anon,authenticated;
grant execute on function public.fh_team_equip_title(uuid,text) to authenticated;
create or replace function public.fh_team_battle_list(p_team uuid default null,p_store uuid default null) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from (select b.* from public.fh_team_battles b where (p_team is not null and p_team in(b.team_a,b.team_b) or p_store is not null and b.store_id=p_store) order by (b.status in('challenged','lineup','running')) desc,b.created_at desc limit 50)x
$$;
create or replace function public.fh_team_battle_state(p_battle uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('battle',to_jsonb(b),'lineups',coalesce((select jsonb_agg(to_jsonb(l) order by l.side) from public.fh_team_lineups l where l.battle_id=b.id and (b.ready_a and b.ready_b or (l.side='a' and public.fh_team_manage(b.team_a)) or (l.side='b' and public.fh_team_manage(b.team_b)))),'[]'),
 'games',coalesce((select jsonb_agg(to_jsonb(g) order by g.position) from public.fh_team_games g where g.battle_id=b.id),'[]'),
 'appearance_a',(select jsonb_build_object('level',s.level,'theme',i.theme,'emblem',i.emblem,'logo_path',i.logo_path,'equipped_title',i.equipped_title) from public.fh_team_stats s left join public.fh_team_identity i using(team_id) where s.team_id=b.team_a),
 'appearance_b',(select jsonb_build_object('level',s.level,'theme',i.theme,'emblem',i.emblem,'logo_path',i.logo_path,'equipped_title',i.equipped_title) from public.fh_team_stats s left join public.fh_team_identity i using(team_id) where s.team_id=b.team_b))
 from public.fh_team_battles b where b.id=p_battle
$$;
create or replace function public.fh_team_store_removed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.store_id is not null and new.store_id is null and new.status in('challenged','lineup','running') then new.status:='cancelled';new.cancel_reason:='指定道館已移除';new.finished_at:=now();end if;
 return new;
end$$;
drop trigger if exists fh_team_store_removed on public.fh_team_battles;
create trigger fh_team_store_removed before update of store_id on public.fh_team_battles for each row execute function public.fh_team_store_removed();
revoke all on function public.fh_team_store_removed() from public,anon,authenticated;
-- Only RPCs are exposed. Anonymous reads never reveal an unlocked opponent lineup.
revoke all on function public.fh_team_member(uuid,uuid),public.fh_team_role_cleanup(),public.fh_team_game_insert(public.fh_team_battles,int,int,int),public.fh_team_manage(uuid),public.fh_team_role(uuid,uuid,text,boolean),public.fh_team_identity_save(uuid,text,text,text,text,text),public.fh_team_challenge(uuid,uuid,uuid,text,int,text),public.fh_team_challenge_action(uuid,text,text),public.fh_team_lock_lineup(uuid,text,uuid[]),public.fh_team_score(uuid,int,int,int),public.fh_team_board(),public.fh_team_detail(uuid),public.fh_team_battle_list(uuid,uuid),public.fh_team_battle_state(uuid) from public,anon,authenticated;
grant execute on function public.fh_team_manage(uuid),public.fh_team_role(uuid,uuid,text,boolean),public.fh_team_identity_save(uuid,text,text,text,text,text),public.fh_team_challenge(uuid,uuid,uuid,text,int,text),public.fh_team_challenge_action(uuid,text,text),public.fh_team_lock_lineup(uuid,text,uuid[]),public.fh_team_score(uuid,int,int,int) to authenticated;
grant execute on function public.fh_team_board(),public.fh_team_detail(uuid),public.fh_team_battle_list(uuid,uuid),public.fh_team_battle_state(uuid) to anon,authenticated;
commit;
