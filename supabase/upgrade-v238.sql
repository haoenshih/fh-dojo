-- FH V2.35–2.38 combined: physical dojo league, offices, public pages, calendar, XP and achievements.
-- All competitive records below are independent of player Elo and existing formal event tables.
begin;
create table if not exists public.fh_dojo_offices(
 membership_id uuid primary key references public.fh_dojo_memberships(id) on delete cascade,
 title text not null default 'member' check(title in('leader','deputy','chief','member','trainee')),
 blade_rep boolean not null default false,dice_rep boolean not null default false,
 updated_by uuid not null,updated_at timestamptz not null default now()
);
create table if not exists public.fh_dojo_activities(
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores on delete cascade,
 title text not null check(char_length(btrim(title)) between 1 and 100),
 kind text not null check(kind in('practice','exchange','announcement','other')),
 starts_at timestamptz not null,ends_at timestamptz not null check(ends_at>starts_at and ends_at<=starts_at+interval '31 days'),
 description text not null default '' check(char_length(description)<=1000),created_by uuid not null,
 updated_at timestamptz not null default now()
);
create index if not exists fh_dojo_activity_time on public.fh_dojo_activities(store_id,starts_at);
create table if not exists public.fh_dojo_growth_rules(
 sport text primary key references public.fh_dojo_rules(sport),
 win_xp int not null default 10,loss_xp int not null default 2,champion_xp int not null default 80,host_xp int not null default 50,big_host_xp int not null default 100,
 battle_win_xp int not null default 150,battle_draw_xp int not null default 30,battle_loss_xp int not null default 0,
 xp_per_level int not null default 1000 check(xp_per_level between 1 and 1000000),
 battle_win_points int not null default 100,battle_draw_points int not null default 30,battle_loss_points int not null default 0,
 check(win_xp between 0 and 10000 and loss_xp between 0 and 10000 and champion_xp between 0 and 10000 and host_xp between 0 and 10000 and big_host_xp between 0 and 10000 and battle_win_xp between 0 and 10000 and battle_draw_xp between 0 and 10000 and battle_loss_xp between 0 and 10000 and battle_win_points between 0 and 10000 and battle_draw_points between 0 and battle_win_points and battle_loss_points between 0 and battle_draw_points)
);
insert into public.fh_dojo_growth_rules(sport) values('戰鬥陀螺'),('PLAKORO寶可骰') on conflict do nothing;
create table if not exists public.fh_dojo_achievements(
 id uuid primary key default gen_random_uuid(),name text not null check(char_length(btrim(name)) between 1 and 60),
 sport text not null references public.fh_dojo_rules(sport),
 metric text not null check(metric in('xp','level','wins','champions','hosted','big_hosted','members','battle_wins','battle_streak','battle_points')),
 threshold int not null check(threshold between 1 and 100000000),
 emblem text not null check(emblem in('shield','crown','flame','star','wing','diamond')),
 rarity text not null check(rarity in('bronze','silver','gold','platinum','diamond','legend')),
 animation text not null check(animation in('none','shine','pulse','float','spark')),
 image_path text check(image_path is null or image_path ~ '^badges/[0-9a-f-]{36}\.(png|jpg|webp)$'),
 enabled boolean not null default true
);
insert into public.fh_dojo_achievements(id,name,sport,metric,threshold,emblem,rarity,animation) values
 ('38000000-0000-4000-8000-000000000001','初代陀螺道館','戰鬥陀螺','hosted',1,'shield','bronze','shine'),
 ('38000000-0000-4000-8000-000000000002','百戰陀螺道館','戰鬥陀螺','hosted',100,'crown','diamond','spark'),
 ('38000000-0000-4000-8000-000000000003','冠軍搖籃・陀螺','戰鬥陀螺','champions',10,'crown','gold','shine'),
 ('38000000-0000-4000-8000-000000000004','不敗神話・陀螺','戰鬥陀螺','battle_streak',10,'flame','legend','spark'),
 ('38000000-0000-4000-8000-000000000005','人氣道館・陀螺','戰鬥陀螺','members',50,'star','gold','pulse'),
 ('38000000-0000-4000-8000-000000000006','陀螺先鋒聯盟','戰鬥陀螺','battle_wins',1,'wing','silver','float'),
 ('38000000-0000-4000-8000-000000000011','初代寶可骰道館','PLAKORO寶可骰','hosted',1,'shield','bronze','shine'),
 ('38000000-0000-4000-8000-000000000012','百戰寶可骰道館','PLAKORO寶可骰','hosted',100,'crown','diamond','spark'),
 ('38000000-0000-4000-8000-000000000013','冠軍搖籃・寶可骰','PLAKORO寶可骰','champions',10,'crown','gold','shine'),
 ('38000000-0000-4000-8000-000000000014','不敗神話・寶可骰','PLAKORO寶可骰','battle_streak',10,'flame','legend','spark'),
 ('38000000-0000-4000-8000-000000000015','人氣道館・寶可骰','PLAKORO寶可骰','members',50,'star','gold','pulse'),
 ('38000000-0000-4000-8000-000000000016','寶可骰先鋒聯盟','PLAKORO寶可骰','battle_wins',1,'wing','silver','float') on conflict do nothing;
create table if not exists public.fh_dojo_battles(
 id uuid primary key default gen_random_uuid(),
 home_id uuid not null references public.stores on delete cascade,away_id uuid not null references public.stores on delete cascade,
 home_name text not null,away_name text not null, title text not null check(char_length(btrim(title)) between 1 and 100),
 sport text not null references public.fh_dojo_rules(sport),
 mode text not null check(mode in('fixed','aggregate','gauntlet','homeaway')),
 team_size int not null check(team_size in(3,5,7,10)),
 target int not null check(target between 1 and 99),starts_at timestamptz not null,return_at timestamptz,
 description text not null default '' check(char_length(description)<=1000),
 status text not null default 'pending' check(status in('pending','accepted','review','finished','cancelled')),
 revision int not null default 0,home_confirm boolean not null default false,away_confirm boolean not null default false,
 home_total int not null default 0,away_total int not null default 0,
 winner text check(winner in('home','away','draw')),finished_at timestamptz,created_by uuid not null,created_at timestamptz not null default now(),
 check(home_id<>away_id),check((mode='homeaway' and return_at>starts_at and return_at is not null) or (mode<>'homeaway' and return_at is null))
);
create index if not exists fh_dojo_battles_home on public.fh_dojo_battles(home_id,status);
create index if not exists fh_dojo_battles_away on public.fh_dojo_battles(away_id,status);
create table if not exists public.fh_dojo_battle_roster(
 battle_id uuid not null references public.fh_dojo_battles on delete cascade,
 side text not null check(side in('home','away')),position int not null check(position between 1 and 10),
 player_id uuid not null references public.profiles,player_name text not null,
 primary key(battle_id,side,position),unique(battle_id,player_id)
);
create table if not exists public.fh_dojo_battle_games(
 battle_id uuid not null references public.fh_dojo_battles on delete cascade,
 seq int not null check(seq between 1 and 20),leg int not null default 1 check(leg in(1,2)),
 home_pos int not null,away_pos int not null,
 score_home int,score_away int,scored_by uuid,scored_at timestamptz,
 primary key(battle_id,seq),check((score_home is null)=(score_away is null))
);
create table if not exists public.fh_dojo_battle_audit(
 id bigint generated always as identity primary key,battle_id uuid not null references public.fh_dojo_battles on delete cascade,
 actor uuid not null,action text not null,revision int not null,detail jsonb not null default '{}',at timestamptz not null default now()
);
do $$declare t text;begin
 foreach t in array array['fh_dojo_offices','fh_dojo_activities','fh_dojo_growth_rules','fh_dojo_achievements','fh_dojo_battles','fh_dojo_battle_roster','fh_dojo_battle_games','fh_dojo_battle_audit'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
 foreach t in array array['fh_dojo_growth_rules','fh_dojo_achievements'] loop
 execute format('drop policy if exists fh238_owner on public.%I',t);
 execute format('create policy fh238_owner on public.%I for all to authenticated using(public.is_owner()) with check(public.is_owner())',t);
 end loop;
end$$;
grant select,update on public.fh_dojo_growth_rules to authenticated;
grant select,insert,update on public.fh_dojo_achievements to authenticated;

-- Keep title and representative flags separate from platform staff authorization.
create or replace function public.fh_dojo_office_set(p_store uuid,p_player uuid,p_title text,p_blade boolean,p_dice boolean) returns void
language plpgsql security definer set search_path='' as $$
declare mid uuid;
begin
 if auth.uid() is null or not public.can_manage(p_store) then raise exception '僅本道館管理員可設定職位';end if;
 perform 1 from public.stores where id=p_store and active is true for update;
 if not found then raise exception '道館已移除';end if;
 select id into mid from public.fh_dojo_memberships where store_id=p_store and player_id=p_player and ended_at is null for update;
 if not found then raise exception '僅可設定現役成員';end if;
 if p_title is null or p_title not in('leader','deputy','chief','member','trainee') or p_blade is null or p_dice is null then raise exception '無效職位';end if;
 if p_title in('leader','chief') and exists(select 1 from public.fh_dojo_offices o join public.fh_dojo_memberships m on m.id=o.membership_id where m.store_id=p_store and m.ended_at is null and o.title=p_title and m.id<>mid) then raise exception '本館已有此職位，請先調整原任者';end if;
 insert into public.fh_dojo_offices(membership_id,title,blade_rep,dice_rep,updated_by) values(mid,p_title,p_blade,p_dice,auth.uid()) on conflict(membership_id) do update set title=excluded.title,blade_rep=excluded.blade_rep,dice_rep=excluded.dice_rep,updated_by=excluded.updated_by,updated_at=now();
end$$;
create or replace function public.fh_dojo_office_list(p_store uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.title,x.display_name,x.player_id),'[]') from (
 select m.player_id,p.display_name,m.joined_at,coalesce(o.title,'member') title,coalesce(o.blade_rep,false) blade_rep,coalesce(o.dice_rep,false) dice_rep
 from public.fh_dojo_memberships m join public.profiles p on p.id=m.player_id join public.stores s on s.id=m.store_id left join public.fh_dojo_offices o on o.membership_id=m.id
 where m.store_id=p_store and m.ended_at is null and s.active is true)x
$$;
create or replace function public.fh_dojo_activity_save(p_store uuid,p_id uuid,p_title text,p_kind text,p_start timestamptz,p_end timestamptz,p_description text) returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
 if auth.uid() is null or not public.can_manage(p_store) then raise exception '僅本道館管理員可編輯活動';end if;
 perform 1 from public.stores where id=p_store and active is true for share;
 if not found then raise exception '道館已移除';end if;
 if p_title is null or char_length(btrim(p_title)) not between 1 and 100 or p_kind is null or p_kind not in('practice','exchange','announcement','other') or p_start is null or p_end is null or p_end<=p_start or p_end>p_start+interval '31 days' or p_description is null or char_length(p_description)>1000 then raise exception '請檢查活動名稱、日期與說明';end if;
 if p_id is null then
  insert into public.fh_dojo_activities(store_id,title,kind,starts_at,ends_at,description,created_by) values(p_store,btrim(p_title),p_kind,p_start,p_end,p_description,auth.uid()) returning id into rid;
 else
  update public.fh_dojo_activities set title=btrim(p_title),kind=p_kind,starts_at=p_start,ends_at=p_end,description=p_description,updated_at=now() where id=p_id and store_id=p_store returning id into rid;
  if not found then raise exception '活動不存在';end if;
 end if;return rid;
end$$;
create or replace function public.fh_dojo_activity_delete(p_store uuid,p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.can_manage(p_store) then raise exception '僅本道館管理員可移除活動';end if;
 perform 1 from public.stores where id=p_store and active is true for share;
 if not found then raise exception '道館已移除';end if;
 delete from public.fh_dojo_activities where id=p_id and store_id=p_store;
 if not found then raise exception '活動不存在';end if;
end$$;
-- All rosters must contain current, sport-specific delegates, not arbitrary account IDs.
create or replace function public.fh_dojo_validate_roster(p_store uuid,p_sport text,p_players uuid[],p_size int) returns void
language plpgsql security definer set search_path='' as $$
declare n int;
begin
 if p_players is null or cardinality(p_players)<>p_size or (select count(distinct x) from unnest(p_players)x)<>p_size then raise exception '代表名單須足額且不可重複';end if;
 -- lock member history rows so a concurrent leave cannot invalidate validation while saving
 perform 1 from public.fh_dojo_memberships m where m.store_id=p_store and m.player_id=any(p_players) and m.ended_at is null order by m.id for share;
 select count(*) into n from public.fh_dojo_memberships m join public.fh_dojo_offices o on o.membership_id=m.id where m.store_id=p_store and m.ended_at is null and m.player_id=any(p_players) and case when p_sport='戰鬥陀螺' then o.blade_rep when p_sport='PLAKORO寶可骰' then o.dice_rep else false end;
 if n<>p_size then raise exception '名單包含非本道館現役、非本項目代表選手';end if;
end$$;
create or replace function public.fh_dojo_insert_roster(p_id uuid,p_side text,p_players uuid[]) returns void
language sql security definer set search_path='' as $$
 insert into public.fh_dojo_battle_roster(battle_id,side,position,player_id,player_name)
 select p_id,p_side,x.ord::int,p.id,p.display_name from unnest(p_players) with ordinality x(id,ord) join public.profiles p on p.id=x.id
$$;
create or replace function public.fh_dojo_battle_create(p_home uuid,p_away uuid,p_title text,p_sport text,p_mode text,p_size int,p_target int,p_start timestamptz,p_return timestamptz,p_description text,p_players uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare rid uuid;h text;a text;
begin
 if auth.uid() is null or not public.can_manage(p_home) then raise exception '僅主辦道館管理員可發起';end if;
 if p_home is null or p_away is null or p_home=p_away or p_size is null or p_size not in(3,5,7,10) or p_sport is null or p_sport not in('戰鬥陀螺','PLAKORO寶可骰') or p_mode is null or p_mode not in('fixed','aggregate','gauntlet','homeaway') or p_target is null or p_target not between 1 and 99 or (p_sport='PLAKORO寶可骰' and p_target not in(1,2,3)) or p_start is null or (p_mode='homeaway' and (p_return is null or p_return<=p_start)) or (p_mode<>'homeaway' and p_return is not null) or p_title is null or char_length(btrim(p_title)) not between 1 and 100 or p_description is null or char_length(p_description)>1000 then raise exception '挑戰設定無效';end if;
 perform 1 from public.stores where id in(p_home,p_away) order by id for update;
 select name into h from public.stores where id=p_home and active is true;
 select name into a from public.stores where id=p_away and active is true;
 if h is null or a is null then raise exception '須選擇兩間營運中的道館';end if;
 if exists(select 1 from public.fh_dojo_battles b where least(b.home_id,b.away_id)=least(p_home,p_away) and greatest(b.home_id,b.away_id)=greatest(p_home,p_away) and b.sport=p_sport and b.status in('pending','accepted','review')) then raise exception '雙方已有同項目未完成的挑戰';end if;
 perform public.fh_dojo_validate_roster(p_home,p_sport,p_players,p_size);
 insert into public.fh_dojo_battles(home_id,away_id,home_name,away_name,title,sport,mode,team_size,target,starts_at,return_at,description,created_by) values(p_home,p_away,h,a,btrim(p_title),p_sport,p_mode,p_size,p_target,p_start,p_return,p_description,auth.uid()) returning id into rid;
 perform public.fh_dojo_insert_roster(rid,'home',p_players);
 insert into public.fh_dojo_battle_audit(battle_id,actor,action,revision) values(rid,auth.uid(),'create',0);
 return rid;
end$$;
create or replace function public.fh_dojo_battle_accept(p_id uuid,p_players uuid[],p_revision int) returns void
language plpgsql security definer set search_path='' as $$
declare b public.fh_dojo_battles%rowtype;home_players uuid[];
begin
 select * into b from public.fh_dojo_battles where id=p_id for update;
 if not found or auth.uid() is null or not public.can_manage(b.away_id) then raise exception '只有受邀道館管理員可接受';end if;
 if b.status<>'pending' or b.revision is distinct from p_revision then raise exception '邀請狀態已變更';end if;
 if not exists(select 1 from public.stores where id=b.home_id and active is true) or not exists(select 1 from public.stores where id=b.away_id and active is true) then raise exception '道館已移除';end if;
 select array_agg(player_id order by position) into home_players from public.fh_dojo_battle_roster where battle_id=p_id and side='home';
 perform public.fh_dojo_validate_roster(b.home_id,b.sport,home_players,b.team_size);
 perform public.fh_dojo_validate_roster(b.away_id,b.sport,p_players,b.team_size);
 perform public.fh_dojo_insert_roster(p_id,'away',p_players);
 if b.mode='gauntlet' then insert into public.fh_dojo_battle_games(battle_id,seq,home_pos,away_pos) values(p_id,1,1,1);
 else
  insert into public.fh_dojo_battle_games(battle_id,seq,leg,home_pos,away_pos)
  select p_id,n+ (l-1)*b.team_size,l,n,n from generate_series(1,b.team_size)n cross join generate_series(1,case when b.mode='homeaway' then 2 else 1 end)l;
 end if;
 update public.fh_dojo_battles set status='accepted',revision=revision+1 where id=p_id;
 insert into public.fh_dojo_battle_audit(battle_id,actor,action,revision) values(p_id,auth.uid(),'accept',b.revision+1);
end$$;
create or replace function public.fh_dojo_battle_score(p_id uuid,p_seq int,p_home int,p_away int,p_revision int) returns void
language plpgsql security definer set search_path='' as $$
declare b public.fh_dojo_battles%rowtype;g public.fh_dojo_battle_games%rowtype;h int;a int;nh int;na int;complete boolean;result text;
begin
 select * into b from public.fh_dojo_battles where id=p_id for update;
 if not found or auth.uid() is null or not (public.can_score(b.home_id) or public.can_score(b.away_id)) then raise exception '無權提交比分';end if;
 if exists(select 1 from public.fh_dojo_battle_roster where battle_id=p_id and player_id=auth.uid()) then raise exception '參賽選手不可同時擔任本場裁判';end if;
 if b.status<>'accepted' or b.revision is distinct from p_revision then raise exception '賽況已變更，請重新整理';end if;
 select * into g from public.fh_dojo_battle_games where battle_id=p_id and seq=p_seq and score_home is null;
 if not found or exists(select 1 from public.fh_dojo_battle_games where battle_id=p_id and seq<p_seq and score_home is null) then raise exception '請依順序提交未計分場次';end if;
 if p_home is null or p_away is null or least(p_home,p_away)<0 or least(p_home,p_away)>=b.target or greatest(p_home,p_away)<b.target or greatest(p_home,p_away)>(case when b.sport='戰鬥陀螺' then b.target+2 else b.target end) then raise exception '比分未達規定勝分或超出允許範圍';end if;
 update public.fh_dojo_battle_games set score_home=p_home,score_away=p_away,scored_by=auth.uid(),scored_at=now() where battle_id=p_id and seq=p_seq;
 if b.mode='gauntlet' then
  nh:=g.home_pos+case when p_home<p_away then 1 else 0 end;na:=g.away_pos+case when p_away<p_home then 1 else 0 end;
  if nh<=b.team_size and na<=b.team_size then insert into public.fh_dojo_battle_games(battle_id,seq,home_pos,away_pos) values(p_id,p_seq+1,nh,na);end if;
 end if;
 select coalesce(sum(case when b.mode='aggregate' then score_home when score_home>score_away then 1 else 0 end),0),coalesce(sum(case when b.mode='aggregate' then score_away when score_away>score_home then 1 else 0 end),0),not bool_or(score_home is null) into h,a,complete from public.fh_dojo_battle_games where battle_id=p_id;
 result:=case when h>a then 'home' when h<a then 'away' else 'draw' end;
 -- In gauntlet the total wins may not reflect the last survivor if equal; last elimination is authoritative.
 if b.mode='gauntlet' and complete then result:=case when nh>b.team_size then 'away' else 'home' end;end if;
 update public.fh_dojo_battles set home_total=h,away_total=a,status=case when complete then 'review' else 'accepted' end,winner=case when complete then result else null end,home_confirm=false,away_confirm=false,revision=revision+1 where id=p_id;
 insert into public.fh_dojo_battle_audit(battle_id,actor,action,revision,detail) values(p_id,auth.uid(),'score',b.revision+1,jsonb_build_object('seq',p_seq,'home',p_home,'away',p_away));
end$$;
-- A dispute (or an incorrect last score before review) clears the specified score and all later scores.
-- Gauntlet successor pairings are recomputed from the verified preceding matches.
create or replace function public.fh_dojo_battle_reopen(p_id uuid,p_seq int,p_revision int,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare b public.fh_dojo_battles%rowtype;h int;a int;
begin
 select * into b from public.fh_dojo_battles where id=p_id for update;
 if not found or auth.uid() is null or not (public.can_manage(b.home_id) or public.can_manage(b.away_id)) then raise exception '僅雙方管理員可提出異議';end if;
 if b.status not in('accepted','review') or b.revision is distinct from p_revision or p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 or not exists(select 1 from public.fh_dojo_battle_games where battle_id=p_id and seq=p_seq and score_home is not null) then raise exception '無法重開，請檢查場次與原因';end if;
 if b.mode='gauntlet' then delete from public.fh_dojo_battle_games where battle_id=p_id and seq>p_seq;end if;
 update public.fh_dojo_battle_games set score_home=null,score_away=null,scored_by=null,scored_at=null where battle_id=p_id and seq>=p_seq;
 select coalesce(sum(case when b.mode='aggregate' then score_home when score_home>score_away then 1 else 0 end),0),coalesce(sum(case when b.mode='aggregate' then score_away when score_away>score_home then 1 else 0 end),0) into h,a from public.fh_dojo_battle_games where battle_id=p_id;
 update public.fh_dojo_battles set status='accepted',home_confirm=false,away_confirm=false,winner=null,home_total=h,away_total=a,revision=revision+1 where id=p_id;
 insert into public.fh_dojo_battle_audit(battle_id,actor,action,revision,detail) values(p_id,auth.uid(),'reopen',b.revision+1,jsonb_build_object('seq',p_seq,'reason',btrim(p_reason)));
end$$;
create or replace function public.fh_dojo_battle_confirm(p_id uuid,p_side text,p_revision int) returns void
language plpgsql security definer set search_path='' as $$
declare b public.fh_dojo_battles%rowtype;hc boolean;ac boolean;prior_actor uuid;
begin
 select * into b from public.fh_dojo_battles where id=p_id for update;
 if not found or auth.uid() is null or p_side is null or p_side not in('home','away') or not public.can_manage(case when p_side='home' then b.home_id else b.away_id end) then raise exception '僅該方管理員可確認賽果';end if;
 if b.status<>'review' or b.revision is distinct from p_revision then raise exception '賽果已變更';end if;
 if (p_side='home' and b.home_confirm) or (p_side='away' and b.away_confirm) then raise exception '本站已確認';end if;
 -- Different people must confirm each side; platform owner is not an exception.
 if (p_side='home' and b.away_confirm) or (p_side='away' and b.home_confirm) then
  select actor into prior_actor from public.fh_dojo_battle_audit where battle_id=p_id and action='confirm' order by id desc limit 1;
  if prior_actor=auth.uid() then raise exception '請另一位管理員確認對方賽果';end if;
 end if;
 hc:=b.home_confirm or p_side='home';ac:=b.away_confirm or p_side='away';
 update public.fh_dojo_battles set home_confirm=hc,away_confirm=ac,status=case when hc and ac then 'finished' else 'review' end,finished_at=case when hc and ac then now() else null end,revision=revision+1 where id=p_id;
 insert into public.fh_dojo_battle_audit(battle_id,actor,action,revision,detail) values(p_id,auth.uid(),'confirm',b.revision+1,jsonb_build_object('side',p_side));
end$$;
create or replace function public.fh_dojo_battle_cancel(p_id uuid,p_revision int,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare b public.fh_dojo_battles%rowtype;
begin
 select * into b from public.fh_dojo_battles where id=p_id for update;
 if not found or auth.uid() is null or not(public.can_manage(b.home_id) or public.can_manage(b.away_id)) then raise exception '無權取消';end if;
 if b.revision is distinct from p_revision or b.status in('finished','cancelled') or p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception '不可取消或未填原因';end if;
 if b.status<>'pending' and not public.is_owner() then raise exception '已接受的比賽僅平台管理員可取消';end if;
 update public.fh_dojo_battles set status='cancelled',revision=revision+1,home_confirm=false,away_confirm=false,winner=null where id=p_id;
 insert into public.fh_dojo_battle_audit(battle_id,actor,action,revision,detail) values(p_id,auth.uid(),'cancel',b.revision+1,jsonb_build_object('reason',btrim(p_reason)));
end$$;
-- An active challenge must be completed/cancelled before either store can be archived.
create or replace function public.fh_dojo_battle_archive_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.active is false and old.active is distinct from new.active and exists(select 1 from public.fh_dojo_battles where (home_id=new.id or away_id=new.id) and status in('pending','accepted','review')) then raise exception '仍有未完成的道館對抗賽，請先完成或由平台管理員取消';end if;
 return new;
end$$;
drop trigger if exists fh_dojo_battle_archive_guard on public.stores;
create trigger fh_dojo_battle_archive_guard before update of active on public.stores for each row execute function public.fh_dojo_battle_archive_guard();
create or replace function public.fh_dojo_battle_list(p_store uuid,p_private boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_private and (auth.uid() is null or not public.can_score(p_store)) then raise exception '無權讀取未公開挑戰';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.starts_at desc,x.id) from (
 select b.id,b.home_id,b.away_id,b.home_name,b.away_name,b.title,b.sport,b.mode,b.team_size,b.target,b.starts_at,b.return_at,b.status,b.revision,b.home_total,b.away_total,b.winner,b.finished_at
 from public.fh_dojo_battles b where p_store in(b.home_id,b.away_id) and (p_private or b.status in('accepted','review','finished')) order by case when b.status in('pending','accepted','review') then 0 else 1 end,b.starts_at desc,b.id limit 100)x),'[]');
end$$;
create or replace function public.fh_dojo_battle_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b public.fh_dojo_battles%rowtype;staff_ok boolean;
begin
 select * into b from public.fh_dojo_battles where id=p_id;
 if not found then return null;end if;
 staff_ok:=auth.uid() is not null and (public.can_score(b.home_id) or public.can_score(b.away_id));
 if not staff_ok and b.status not in('accepted','review','finished') then return null;end if;
 return (to_jsonb(b)-'created_by')||jsonb_build_object(
 'roster',coalesce((select jsonb_agg(to_jsonb(r) order by r.side,r.position) from public.fh_dojo_battle_roster r where r.battle_id=p_id),'[]'),
 'games',coalesce((select jsonb_agg(to_jsonb(g)-'scored_by' order by g.seq) from public.fh_dojo_battle_games g where g.battle_id=p_id),'[]'),
 'audit',case when staff_ok then coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from(select a.id,a.action,a.revision,a.detail,a.at,coalesce(p.display_name,'管理人員') actor_name from public.fh_dojo_battle_audit a left join public.profiles p on p.id=a.actor where a.battle_id=p_id order by a.id desc limit 100)x),'[]') else '[]'::jsonb end);
end$$;
-- Sport-specific XP and league points derive from existing real completed formal events and mutually confirmed dojo battles.
-- Unlike player season points, this operational dojo system recalculates when the platform changes rules or removes records.
create or replace function public.fh_dojo_growth_totals(p_sport text)
returns table(store_id uuid,xp bigint,level bigint,xp_per_level int,win_points bigint,wins bigint,losses bigint,champions bigint,hosted bigint,big_hosted bigint,members bigint,battle_wins bigint,battle_losses bigint,battle_draws bigint,battle_streak bigint,battle_points bigint,rank bigint,battle_rank bigint)
language sql stable security definer set search_path='' as $$
 with rule as(select * from public.fh_dojo_growth_rules where sport=p_sport),
 old as(select * from public.fh_dojo_totals(p_sport,null)),
 big as(select e.store_id,count(*) n from public.events e where e.sport=p_sport and e.status='finished' and e.participant_mode='individual'
 and exists(select 1 from public.matches m where m.event_id=e.id and m.status='done' and m.b is not null and m.winner in(m.a,m.b))
 and (select count(*) from public.entries en where en.event_id=e.id and en.checked_in)>=32 group by e.store_id),
 results as(select b.id,b.finished_at,x.sid,case when b.winner='draw' then 'draw' when b.winner=x.side then 'win' else 'loss' end result
 from public.fh_dojo_battles b cross join lateral(values(b.home_id,'home'),(b.away_id,'away')) x(sid,side) where b.sport=p_sport and b.status='finished'),
 runs as(select *,sum(case when result<>'win' then 1 else 0 end) over(partition by sid order by finished_at,id) streak_group from results),
 streaks as(select sid,max(n) streak from (select sid,streak_group,count(*) n from runs where result='win' group by sid,streak_group)y group by sid),
 battle as(select sid,count(*) filter(where result='win') w,count(*) filter(where result='loss') l,count(*) filter(where result='draw') d from results group by sid),
 base as(select s.id sid,r.xp_per_level,coalesce(o.points,0) old_points,coalesce(o.wins,0) w,coalesce(o.losses,0) l,coalesce(o.champions,0) c,coalesce(o.hosted,0) h,coalesce(big.n,0) bh,
 (select count(*) from public.fh_dojo_memberships m where m.store_id=s.id and m.ended_at is null) mem,
 coalesce(b.w,0) bw,coalesce(b.l,0) bl,coalesce(b.d,0) bd,coalesce(st.streak,0) bs,
 coalesce(o.wins,0)*r.win_xp+coalesce(o.losses,0)*r.loss_xp+coalesce(o.champions,0)*r.champion_xp+coalesce(o.hosted,0)*r.host_xp+coalesce(big.n,0)*r.big_host_xp+
 coalesce(b.w,0)*r.battle_win_xp+coalesce(b.l,0)*r.battle_loss_xp+coalesce(b.d,0)*r.battle_draw_xp xp,
 coalesce(b.w,0)*r.battle_win_points+coalesce(b.l,0)*r.battle_loss_points+coalesce(b.d,0)*r.battle_draw_points bp
 from public.stores s cross join rule r left join old o on o.store_id=s.id left join big on big.store_id=s.id left join battle b on b.sid=s.id left join streaks st on st.sid=s.id where s.active is true)
 select sid,xp,1+xp/xp_per_level,xp_per_level,old_points,w,l,c,h,bh,mem,bw,bl,bd,bs,bp,rank() over(order by xp desc,bw desc,w desc),rank() over(order by bp desc,bw desc,bl asc) from base
$$;
create or replace function public.fh_dojo_growth_board(p_sport text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.rank,x.name,x.store_id),'[]') from(select t.*,s.name,s.region,p.logo_path from public.fh_dojo_growth_totals(p_sport)t join public.stores s on s.id=t.store_id left join public.fh_dojo_profiles p on p.store_id=s.id order by t.rank,s.name limit 200)x
$$;
create or replace function public.fh_dojo_growth_card(p_store uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 with t as(select r.sport,x.* from public.fh_dojo_growth_rules r cross join lateral public.fh_dojo_growth_totals(r.sport)x where x.store_id=p_store),badges as(
 select b.*,coalesce(case b.metric when 'xp' then t.xp when 'level' then t.level when 'wins' then t.wins when 'champions' then t.champions when 'hosted' then t.hosted when 'big_hosted' then t.big_hosted when 'members' then t.members when 'battle_wins' then t.battle_wins when 'battle_streak' then t.battle_streak when 'battle_points' then t.battle_points end,0) progress
 from public.fh_dojo_achievements b join t on t.sport=b.sport where b.enabled)
 select jsonb_build_object('stats',coalesce((select jsonb_object_agg(t.sport,to_jsonb(t)-'sport') from t),'{}'),'achievements',coalesce((select jsonb_agg(to_jsonb(badges)||jsonb_build_object('unlocked',progress>=threshold) order by sport,name,id) from badges),'[]'))
$$;
create or replace function public.fh_dojo_public(p_store uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select public.fh_dojo_card(p_store)||public.fh_dojo_growth_card(p_store)||jsonb_build_object('legacy_stats',public.fh_dojo_card(p_store)->'stats','address',s.address,'offices',public.fh_dojo_office_list(p_store)) from public.stores s where s.id=p_store and s.active is true
$$;
-- Calendar is bounded to at most 62 days; official events and accepted inter-dojo fixtures are included automatically.
create or replace function public.fh_dojo_calendar(p_store uuid,p_from timestamptz,p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_from is null or p_to is null or p_to<=p_from or p_to>p_from+interval '62 days' then raise exception '無效日曆範圍';end if;
 if not exists(select 1 from public.stores where id=p_store and active is true) then return '[]';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by starts_at,id) from (
 select a.id::text id,'activity' source,a.title,a.kind,a.starts_at,a.ends_at,a.description,'published' status,null::text sport,null::text event_id,null::text battle_id
 from public.fh_dojo_activities a where a.store_id=p_store and a.starts_at<p_to and a.ends_at>p_from
 union all
 select e.id::text,'event',e.name,'event',e.starts_at,e.starts_at+interval '1 hour',coalesce(e.description,''),e.status,e.sport,e.id::text,null::text
 from public.events e where e.store_id=p_store and e.starts_at>=p_from and e.starts_at<p_to
 union all
 select b.id::text||'-'||l.leg,'battle',b.title||case when b.mode='homeaway' then case when l.leg=1 then '（主場）' else '（客場）' end else '' end,'battle',l.at,l.at+interval '1 hour',b.description,b.status,b.sport,null::text,b.id::text
 from public.fh_dojo_battles b cross join lateral(values(1,b.starts_at),(2,b.return_at)) l(leg,at)
 where p_store in(b.home_id,b.away_id) and b.status in('accepted','review','finished') and l.at>=p_from and l.at<p_to
 )x),'[]');
end$$;
-- The personal public link includes the current honorary role; it never changes authentication privileges.
create or replace function public.fh_dojo_player(p_player uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('membership',(select jsonb_build_object('store_id',m.store_id,'name',s.name,'joined_at',m.joined_at,'logo_path',d.logo_path,'title',coalesce(o.title,'member'),'blade_rep',coalesce(o.blade_rep,false),'dice_rep',coalesce(o.dice_rep,false)) from public.fh_dojo_memberships m join public.stores s on s.id=m.store_id left join public.fh_dojo_profiles d on d.store_id=s.id left join public.fh_dojo_offices o on o.membership_id=m.id where m.player_id=p_player and m.ended_at is null and s.active is true),'pending',case when auth.uid()=p_player then (select to_jsonb(r) from public.fh_dojo_requests r where r.player_id=p_player and r.status='pending') end,'can_join',case when auth.uid()=p_player then public.fh_dojo_can_join(p_player) end)
$$;
-- Owner can only attach an uploaded storage object when it exists, not arbitrary paths.
create or replace function public.fh_dojo_achievement_art_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.image_path is not null and not exists(select 1 from storage.objects where bucket_id='fh-dojo-art' and name=new.image_path) then raise exception '徽章圖片尚未完成上傳';end if;
 return new;
end$$;
drop trigger if exists fh_dojo_achievement_art_guard on public.fh_dojo_achievements;
create trigger fh_dojo_achievement_art_guard before insert or update of image_path on public.fh_dojo_achievements for each row execute function public.fh_dojo_achievement_art_guard();
-- Multi-dojo cup: seeded single elimination. Each node reuses the reviewed physical battle workflow.
create table if not exists public.fh_dojo_cups(
 id uuid primary key default gen_random_uuid(),title text not null check(char_length(btrim(title)) between 1 and 100),
 sport text not null references public.fh_dojo_rules(sport),mode text not null check(mode in('fixed','gauntlet')),
 team_size int not null check(team_size in(3,5,7,10)),target int not null check(target between 1 and 99),
 bracket_size int not null check(bracket_size in(4,8,16)),starts_at timestamptz not null,
 status text not null default 'running' check(status in('running','finished','cancelled')),
 champion_id uuid,created_by uuid not null,created_at timestamptz not null default now(),finished_at timestamptz,cancel_reason text,
 check(mode='gauntlet' or team_size%2=1)
);
create table if not exists public.fh_dojo_cup_entries(
 cup_id uuid not null references public.fh_dojo_cups on delete cascade,seed int not null,
 store_id uuid not null references public.stores,store_name text not null,
 primary key(cup_id,seed),unique(cup_id,store_id)
);
create table if not exists public.fh_dojo_cup_nodes(
 id uuid primary key default gen_random_uuid(),cup_id uuid not null references public.fh_dojo_cups on delete cascade,
 round int not null,position int not null,home_id uuid,away_id uuid,
 battle_id uuid unique references public.fh_dojo_battles on delete set null,winner_id uuid,
 unique(cup_id,round,position)
);
do $$declare t text;begin
 foreach t in array array['fh_dojo_cups','fh_dojo_cup_entries','fh_dojo_cup_nodes'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end$$;
create or replace function public.fh_dojo_cup_create(p_title text,p_sport text,p_mode text,p_size int,p_target int,p_start timestamptz,p_stores uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare n int;rid uuid;r int:=1;k int;
begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員可建立聯合淘汰賽';end if;
 n:=cardinality(p_stores);
 if p_title is null or char_length(btrim(p_title)) not between 1 and 100 or p_sport is null or p_sport not in('戰鬥陀螺','PLAKORO寶可骰') or p_mode is null or p_mode not in('fixed','gauntlet') or p_size is null or p_size not in(3,5,7,10) or (p_mode='fixed' and p_size%2=0) or p_target is null or p_target not between 1 and 99 or (p_sport='PLAKORO寶可骰' and p_target not in(1,2,3)) or p_start is null or n is null or n not in(4,8,16) or (select count(distinct x) from unnest(p_stores)x)<>n then raise exception '聯合淘汰賽須有 4、8 或 16 間不重複的道館；固定配對須為奇數人';end if;
 perform 1 from public.stores where id=any(p_stores) order by id for update;
 if (select count(*) from public.stores where id=any(p_stores) and active is true)<>n then raise exception '包含已移除道館';end if;
 insert into public.fh_dojo_cups(title,sport,mode,team_size,target,bracket_size,starts_at,created_by) values(btrim(p_title),p_sport,p_mode,p_size,p_target,n,p_start,auth.uid()) returning id into rid;
 insert into public.fh_dojo_cup_entries(cup_id,seed,store_id,store_name) select rid,x.ord::int,x.id,s.name from unnest(p_stores) with ordinality x(id,ord) join public.stores s on s.id=x.id;
 k:=n/2;
 while k>=1 loop
  insert into public.fh_dojo_cup_nodes(cup_id,round,position,home_id,away_id)
  select rid,r,i,case when r=1 then p_stores[2*i-1] end,case when r=1 then p_stores[2*i] end from generate_series(1,k)i;
  r:=r+1;k:=k/2;
 end loop;return rid;
end$$;
create or replace function public.fh_dojo_cup_open(p_node uuid,p_start timestamptz,p_players uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare c public.fh_dojo_cups%rowtype;n public.fh_dojo_cup_nodes%rowtype;bid uuid;cid uuid;
begin
 select cup_id into cid from public.fh_dojo_cup_nodes where id=p_node;
 select * into c from public.fh_dojo_cups where id=cid for update;
 select * into n from public.fh_dojo_cup_nodes where id=p_node for update;
 if not found or auth.uid() is null or not public.can_manage(n.home_id) or n.home_id is null then raise exception '僅此場主隊道館管理員可安排挑戰';end if;
 if c.status<>'running' or n.away_id is null or n.battle_id is not null or n.winner_id is not null or p_start is null or p_start<c.starts_at then raise exception '配對尚未完成、已安排，或日期早於聯合賽開始';end if;
 bid:=public.fh_dojo_battle_create(n.home_id,n.away_id,left(c.title||' R'||n.round||'-'||n.position,100),c.sport,c.mode,c.team_size,c.target,p_start,null,'聯合淘汰賽 · 第 '||n.round||' 輪',p_players);
 update public.fh_dojo_cup_nodes set battle_id=bid where id=p_node;return bid;
end$$;
create or replace function public.fh_dojo_cup_advance() returns trigger language plpgsql security definer set search_path='' as $$
declare n public.fh_dojo_cup_nodes%rowtype;c public.fh_dojo_cups%rowtype;w uuid;cid uuid;
begin
 if new.status=old.status or new.status not in('finished','cancelled') then return new;end if;
 select cup_id into cid from public.fh_dojo_cup_nodes where battle_id=new.id;
 if not found then return new;end if;
 select * into c from public.fh_dojo_cups where id=cid for update;
 select * into n from public.fh_dojo_cup_nodes where cup_id=cid and battle_id=new.id for update;
 if not found or c.status<>'running' then return new;end if;
 if new.status='cancelled' then update public.fh_dojo_cup_nodes set battle_id=null where id=n.id;return new;end if;
 if new.winner not in('home','away') or new.winner is null then raise exception '聯合淘汰賽不可平局';end if;
 w:=case when new.winner='home' then new.home_id else new.away_id end;
 update public.fh_dojo_cup_nodes set winner_id=w where id=n.id;
 if exists(select 1 from public.fh_dojo_cup_nodes where cup_id=c.id and round=n.round+1) then
  if n.position%2=1 then update public.fh_dojo_cup_nodes set home_id=w where cup_id=c.id and round=n.round+1 and position=(n.position+1)/2;
  else update public.fh_dojo_cup_nodes set away_id=w where cup_id=c.id and round=n.round+1 and position=n.position/2;end if;
 else update public.fh_dojo_cups set status='finished',champion_id=w,finished_at=now() where id=c.id;end if;
 return new;
end$$;
drop trigger if exists fh_dojo_cup_advance on public.fh_dojo_battles;
create trigger fh_dojo_cup_advance after update of status on public.fh_dojo_battles for each row execute function public.fh_dojo_cup_advance();
create or replace function public.fh_dojo_cup_cancel(p_cup uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.fh_dojo_cups%rowtype;b record;
begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員可取消聯合賽';end if;
 select * into c from public.fh_dojo_cups where id=p_cup for update;
 if not found or c.status<>'running' or p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception '不可取消或未填原因';end if;
 update public.fh_dojo_cups set status='cancelled',cancel_reason=btrim(p_reason) where id=p_cup;
 for b in select x.id,x.revision from public.fh_dojo_cup_nodes n join public.fh_dojo_battles x on x.id=n.battle_id where n.cup_id=p_cup and x.status in('pending','accepted','review') order by x.id for update of x loop
  perform public.fh_dojo_battle_cancel(b.id,b.revision,btrim(p_reason));
 end loop;
end$$;
create or replace function public.fh_dojo_cup_list(p_store uuid default null) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)-'created_by' order by x.starts_at desc,x.id),'[]') from(select c.* from public.fh_dojo_cups c where p_store is null or exists(select 1 from public.fh_dojo_cup_entries e where e.cup_id=c.id and e.store_id=p_store) order by c.starts_at desc,c.id limit 100)x
$$;
create or replace function public.fh_dojo_cup_detail(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select (to_jsonb(c)-'created_by')||jsonb_build_object('entries',coalesce((select jsonb_agg(to_jsonb(e) order by e.seed) from public.fh_dojo_cup_entries e where e.cup_id=c.id),'[]'),
 'nodes',coalesce((select jsonb_agg(to_jsonb(x) order by x.round,x.position) from(select n.*,b.status battle_status,b.home_total,b.away_total from public.fh_dojo_cup_nodes n left join public.fh_dojo_battles b on b.id=n.battle_id where n.cup_id=c.id)x),'[]'))
 from public.fh_dojo_cups c where c.id=p_id
$$;
-- Archive guard includes unbeaten fixtures not yet opened. On a permanent purge, remove only cups that included that store.
create or replace function public.fh_dojo_cup_store_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.active is false and old.active is distinct from new.active and exists(select 1 from public.fh_dojo_cup_entries e join public.fh_dojo_cups c on c.id=e.cup_id where e.store_id=old.id and c.status='running') then raise exception '仍有進行中的多道館聯合淘汰賽';end if;return new;
 end if;
 if exists(select 1 from public.fh_dojo_cup_entries e join public.fh_dojo_cups c on c.id=e.cup_id where e.store_id=old.id and c.status='running') then raise exception '仍有進行中的多道館聯合淘汰賽';end if;
 delete from public.fh_dojo_cups where id in(select cup_id from public.fh_dojo_cup_entries where store_id=old.id);
 return old;
end$$;
drop trigger if exists fh_dojo_cup_store_archive on public.stores;
create trigger fh_dojo_cup_store_archive before update of active on public.stores for each row execute function public.fh_dojo_cup_store_guard();
drop trigger if exists fh_dojo_cup_store_delete on public.stores;
create trigger fh_dojo_cup_store_delete before delete on public.stores for each row execute function public.fh_dojo_cup_store_guard();
revoke all on function public.fh_dojo_cup_create(text,text,text,int,int,timestamptz,uuid[]),public.fh_dojo_cup_open(uuid,timestamptz,uuid[]),public.fh_dojo_cup_advance(),public.fh_dojo_cup_cancel(uuid,text),public.fh_dojo_cup_list(uuid),public.fh_dojo_cup_detail(uuid),public.fh_dojo_cup_store_guard() from public,anon,authenticated;
grant execute on function public.fh_dojo_cup_create(text,text,text,int,int,timestamptz,uuid[]),public.fh_dojo_cup_open(uuid,timestamptz,uuid[]),public.fh_dojo_cup_cancel(uuid,text) to authenticated;
grant execute on function public.fh_dojo_cup_list(uuid),public.fh_dojo_cup_detail(uuid) to anon,authenticated;

create or replace function public.fh_dojo_purge_preview(p_store uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d public.stores%rowtype; eids uuid[]; mids uuid[]; rids uuid[]; blocked text;
begin
 if auth.uid() is null or not public.is_owner() then raise exception '僅平台管理員可永久清除道館';end if;
 select * into d from public.stores where id=p_store;
 if not found or d.active is distinct from false then raise exception '道館不存在或尚未移除';end if;
 select coalesce(array_agg(id),'{}'::uuid[]) into eids from public.events where store_id=d.id;
 select coalesce(array_agg(id),'{}'::uuid[]) into mids from public.matches where event_id=any(eids);
 select coalesce(array_agg(room_id),'{}'::uuid[]) into rids from public.fh_event_duels where match_id=any(mids);
 if exists(select 1 from public.fh_dojo_cup_entries e join public.fh_dojo_cups c on c.id=e.cup_id where e.store_id=d.id and c.status='running') then blocked:='仍有進行中的多道館聯合淘汰賽';
 elsif exists(select 1 from public.fh_dojo_battles where d.id in(home_id,away_id) and status in('pending','accepted','review')) then blocked:='仍有未完成道館對抗賽';
 elsif exists(select 1 from public.events where id=any(eids) and status in('open','running')) then
  blocked:='仍有未開始或進行中賽事';
 elsif exists(select 1 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id where r.review_store_id=d.id and r.review_accepted and r.status='started' and b.phase in('action','replace')) then
  blocked:='仍有進行中且由本館裁判的決鬥';
 elsif exists(select 1 from public.fh_season_games g join public.fh_seasons s on s.sport=g.sport and g.game_at>=s.starts_at and g.game_at<s.ends_at where g.source='formal' and g.game_id=any(mids) and s.status='ended')
 or exists(select 1 from public.fh_competition_final_ledger f where (f.source='formal' and f.game_id=any(mids)) or (f.source='casual' and f.game_id=any(rids)))
 or exists(select 1 from public.duel_rooms r join public.duel_battles b on b.room_id=r.id join public.fh_seasons s on s.sport='PLAKORO寶可骰' and s.scope='both' and s.status='ended' and s.starts_at<((r.started_at at time zone 'Asia/Taipei')::date+1)::timestamp at time zone 'Asia/Taipei' and s.ends_at>((r.started_at at time zone 'Asia/Taipei')::date)::timestamp at time zone 'Asia/Taipei' where r.id=any(rids) and b.phase in('finished','draw')) then
  blocked:='含已結算賽季的成績，為保護歷史排名不可永久清除';
 end if;
 return jsonb_build_object('store_id',d.id,'name',d.name,'region',d.region,'blocked',blocked,
 'events',cardinality(eids),'matches',cardinality(mids),'official_rooms',cardinality(rids),
 'entries',(select count(*) from public.entries where event_id=any(eids)),
 'heats',(select count(*) from public.heats where event_id=any(eids)),
 'memberships',(select count(*) from public.fh_dojo_memberships where store_id=d.id),
 'requests',(select count(*) from public.fh_dojo_requests where store_id=d.id),
 'staff',(select count(*) from public.staff where store_id=d.id),
 'announcements',(select count(*) from public.fh_announcements where store_id=d.id),
 'dojo_cups',(select count(*) from public.fh_dojo_cup_entries where store_id=d.id),
 'dojo_battles',(select count(*) from public.fh_dojo_battles where d.id in(home_id,away_id)),
 'dojo_activities',(select count(*) from public.fh_dojo_activities where store_id=d.id),
 'review_rooms',(select count(*) from public.duel_rooms where review_store_id=d.id and not(id=any(rids))));
end$$;

-- Explicit function privileges; private helpers remain inaccessible to browser roles.
revoke all on function public.fh_dojo_office_set(uuid,uuid,text,boolean,boolean),public.fh_dojo_office_list(uuid),public.fh_dojo_activity_save(uuid,uuid,text,text,timestamptz,timestamptz,text),public.fh_dojo_activity_delete(uuid,uuid),public.fh_dojo_validate_roster(uuid,text,uuid[],int),public.fh_dojo_insert_roster(uuid,text,uuid[]),public.fh_dojo_battle_create(uuid,uuid,text,text,text,int,int,timestamptz,timestamptz,text,uuid[]),public.fh_dojo_battle_accept(uuid,uuid[],int),public.fh_dojo_battle_score(uuid,int,int,int,int),public.fh_dojo_battle_reopen(uuid,int,int,text),public.fh_dojo_battle_confirm(uuid,text,int),public.fh_dojo_battle_cancel(uuid,int,text),public.fh_dojo_battle_archive_guard(),public.fh_dojo_battle_list(uuid,boolean),public.fh_dojo_battle_detail(uuid),public.fh_dojo_growth_totals(text),public.fh_dojo_growth_board(text),public.fh_dojo_growth_card(uuid),public.fh_dojo_public(uuid),public.fh_dojo_calendar(uuid,timestamptz,timestamptz),public.fh_dojo_player(uuid),public.fh_dojo_achievement_art_guard(),public.fh_dojo_purge_preview(uuid) from public,anon,authenticated;
grant execute on function public.fh_dojo_office_set(uuid,uuid,text,boolean,boolean),public.fh_dojo_activity_save(uuid,uuid,text,text,timestamptz,timestamptz,text),public.fh_dojo_activity_delete(uuid,uuid),public.fh_dojo_battle_create(uuid,uuid,text,text,text,int,int,timestamptz,timestamptz,text,uuid[]),public.fh_dojo_battle_accept(uuid,uuid[],int),public.fh_dojo_battle_score(uuid,int,int,int,int),public.fh_dojo_battle_reopen(uuid,int,int,text),public.fh_dojo_battle_confirm(uuid,text,int),public.fh_dojo_battle_cancel(uuid,int,text),public.fh_dojo_purge_preview(uuid) to authenticated;
grant execute on function public.fh_dojo_office_list(uuid),public.fh_dojo_battle_list(uuid,boolean),public.fh_dojo_battle_detail(uuid),public.fh_dojo_growth_board(text),public.fh_dojo_growth_card(uuid),public.fh_dojo_public(uuid),public.fh_dojo_calendar(uuid,timestamptz,timestamptz),public.fh_dojo_player(uuid) to anon,authenticated;
commit;
