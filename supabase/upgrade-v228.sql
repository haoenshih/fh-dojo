-- V2.28 dojo affiliations, configurable independent sport honor, branding and badges.
begin;
create table if not exists public.fh_dojo_profiles(
 store_id uuid primary key references public.stores(id) on delete cascade,
 description text not null default '' check(char_length(description)<=1000),
 logo_path text, cover_path text, updated_at timestamptz not null default now()
);
create table if not exists public.fh_dojo_memberships(
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores(id),
 player_id uuid not null references public.profiles(id),joined_at timestamptz not null default now(),
 ended_at timestamptz,end_reason text check(end_reason in('leave','removed','dojo_removed')),
 check(ended_at is null or ended_at>=joined_at)
);
create unique index if not exists fh_dojo_one_membership on public.fh_dojo_memberships(player_id) where ended_at is null;
create index if not exists fh_dojo_member_time on public.fh_dojo_memberships(player_id,joined_at,ended_at);
create table if not exists public.fh_dojo_requests(
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores(id),player_id uuid not null references public.profiles(id),
 status text not null default 'pending' check(status in('pending','accepted','rejected','cancelled')),
 created_at timestamptz not null default now(),decided_at timestamptz,decided_by uuid references public.profiles(id)
);
create unique index if not exists fh_dojo_one_request on public.fh_dojo_requests(player_id) where status='pending';
create table if not exists public.fh_dojo_rules(
 sport text primary key check(sport in('戰鬥陀螺','PLAKORO寶可骰')),
 win_points int not null default 10 check(win_points between 0 and 10000),
 loss_points int not null default 2 check(loss_points between 0 and 10000),
 champion_points int not null default 30 check(champion_points between 0 and 10000),
 host_points int not null default 5 check(host_points between 0 and 10000),
 xp_per_level int not null default 100 check(xp_per_level between 1 and 1000000)
);
insert into public.fh_dojo_rules(sport) values('戰鬥陀螺'),('PLAKORO寶可骰') on conflict do nothing;
create table if not exists public.fh_dojo_config(singleton boolean primary key default true check(singleton),transfer_days int not null default 7 check(transfer_days between 0 and 365));
insert into public.fh_dojo_config(singleton) values(true) on conflict do nothing;
create table if not exists public.fh_dojo_badges(
 id uuid primary key default gen_random_uuid(),name text not null check(char_length(btrim(name)) between 1 and 60),
 sport text not null references public.fh_dojo_rules(sport),metric text not null check(metric in('points','wins','champions','hosted')),
 target int not null check(target between 1 and 1000000),
 emblem text not null check(emblem in('crown','flame','shield','star')),image_path text check(image_path is null or image_path ~ '^badges/[0-9a-f-]{36}\.(png|jpg|webp)$'),
 active boolean not null default true
);
insert into public.fh_dojo_badges(id,name,sport,metric,target,emblem) values
 ('28000000-0000-4000-8000-000000000001','陀螺先鋒','戰鬥陀螺','wins',10,'flame'),
 ('28000000-0000-4000-8000-000000000002','寶可骰精英','PLAKORO寶可骰','wins',10,'star'),
 ('28000000-0000-4000-8000-000000000003','冠軍道館','戰鬥陀螺','champions',3,'crown'),
 ('28000000-0000-4000-8000-000000000004','骰界冠軍','PLAKORO寶可骰','champions',3,'crown') on conflict do nothing;
do $$declare t text;begin
 foreach t in array array['fh_dojo_profiles','fh_dojo_memberships','fh_dojo_requests','fh_dojo_rules','fh_dojo_config','fh_dojo_badges'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end$$;
-- Only owner edits rule/badge tables; public/private data exposed via filtered RPC.
grant select,update on public.fh_dojo_rules,public.fh_dojo_config to authenticated;
grant select,insert,update on public.fh_dojo_badges to authenticated;
do $$declare t text;begin
 foreach t in array array['fh_dojo_rules','fh_dojo_config','fh_dojo_badges'] loop
 execute format('drop policy if exists fh28_owner on public.%I',t);
 execute format('create policy fh28_owner on public.%I for all to authenticated using(public.is_owner()) with check(public.is_owner())',t);
 end loop;
end$$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('fh-dojo-art','fh-dojo-art',true,5242880,array['image/png','image/jpeg','image/webp']) on conflict(id) do nothing;
drop policy if exists fh28_upload on storage.objects;
create policy fh28_upload on storage.objects for insert to authenticated with check(bucket_id='fh-dojo-art' and
 case when name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' then public.can_manage(split_part(name,'/',1)::uuid) and exists(select 1 from public.stores where id=split_part(name,'/',1)::uuid and active is true)
 when name ~ '^badges/[0-9a-f-]{36}\.(png|jpg|webp)$' then public.is_owner() else false end);
create or replace function public.fh_dojo_save_profile(p_store uuid,p_desc text,p_logo text,p_cover text) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.can_manage(p_store) then raise exception '僅本道館管理員';end if;
 perform 1 from public.stores where id=p_store and active is true for share;
 if not found then raise exception '道館已移除';end if;
 if p_desc is null or char_length(p_desc)>1000 or (p_logo is not null and p_logo !~ ('^'||p_store::text||'/[0-9a-f-]{36}\.(png|jpg|webp)$')) or (p_cover is not null and p_cover !~ ('^'||p_store::text||'/[0-9a-f-]{36}\.(png|jpg|webp)$')) then raise exception '道館資料或圖片路徑無效';end if;
 insert into public.fh_dojo_profiles values(p_store,p_desc,p_logo,p_cover,now()) on conflict(store_id) do update set description=excluded.description,logo_path=excluded.logo_path,cover_path=excluded.cover_path,updated_at=now();
end$$;
create or replace function public.fh_dojo_can_join(p_player uuid) returns boolean language sql stable security definer set search_path='' as $$
 select not exists(select 1 from public.fh_dojo_memberships where player_id=p_player and ended_at is null)
 and not exists(select 1 from public.fh_dojo_memberships m cross join public.fh_dojo_config c where m.player_id=p_player and m.ended_at is not null and m.end_reason<>'dojo_removed' and m.ended_at+make_interval(days=>c.transfer_days)>now())
$$;
create or replace function public.fh_dojo_apply(p_store uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 perform 1 from public.stores where id=p_store and active is true for share;
 if not found then raise exception '道館已移除或不存在';end if;
 perform 1 from public.profiles where id=auth.uid() for update;
 if not public.fh_dojo_can_join(auth.uid()) then raise exception '已加入道館或尚未解除轉籍冷卻';end if;
 insert into public.fh_dojo_requests(store_id,player_id) values(p_store,auth.uid()) returning id into rid;return rid;
end$$;
create or replace function public.fh_dojo_decide(p_request uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare r public.fh_dojo_requests%rowtype;
begin
 if auth.uid() is null or p_action not in('accepted','rejected','cancelled') or p_action is null then raise exception '無效操作';end if;
 select * into r from public.fh_dojo_requests where id=p_request;
 if not found or (p_action='cancelled' and r.player_id<>auth.uid()) or (p_action<>'cancelled' and not public.can_manage(r.store_id)) then raise exception '無權處理申請';end if;
 perform 1 from public.stores where id=r.store_id and active is true for share;
 if not found then raise exception '道館已移除';end if;
 perform 1 from public.profiles where id=r.player_id for update;
 select * into r from public.fh_dojo_requests where id=p_request for update;
 if r.status<>'pending' then raise exception '申請已處理';end if;
 if p_action='accepted' then
  if not public.fh_dojo_can_join(r.player_id) then raise exception '玩家已屬其他館或轉籍冷卻中';end if;
  insert into public.fh_dojo_memberships(store_id,player_id) values(r.store_id,r.player_id);
 end if;
 update public.fh_dojo_requests set status=p_action,decided_at=now(),decided_by=auth.uid() where id=r.id;
end$$;
create or replace function public.fh_dojo_leave(p_player uuid) returns void language plpgsql security definer set search_path='' as $$
declare m public.fh_dojo_memberships%rowtype;
begin
 if auth.uid() is null then raise exception '請登入';end if;
 select * into m from public.fh_dojo_memberships where player_id=p_player and ended_at is null;
 if not found or (p_player<>auth.uid() and not public.can_manage(m.store_id)) then raise exception '無權操作或未加入';end if;
 perform 1 from public.stores where id=m.store_id for share;
 perform 1 from public.profiles where id=p_player for update;
 update public.fh_dojo_memberships set ended_at=now(),end_reason=case when p_player=auth.uid() then 'leave' else 'removed' end where id=m.id and ended_at is null;
 if not found then raise exception '成員狀態已更新';end if;
end$$;
create or replace function public.fh_dojo_archive_members() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.active is false and old.active is distinct from new.active then
  update public.fh_dojo_memberships set ended_at=now(),end_reason='dojo_removed' where store_id=new.id and ended_at is null;
  update public.fh_dojo_requests set status='cancelled',decided_at=now(),decided_by=auth.uid() where store_id=new.id and status='pending';
 end if;return new;
end$$;
drop trigger if exists fh_dojo_archive_members on public.stores;
create trigger fh_dojo_archive_members after update of active on public.stores for each row execute function public.fh_dojo_archive_members();
-- Count only finished official individual events and verified final match outcomes.
-- Membership attribution uses the match timestamp, not the player's current dojo.
create or replace function public.fh_dojo_totals(p_sport text,p_season uuid default null)
returns table(store_id uuid,points bigint,wins bigint,losses bigint,champions bigint,hosted bigint,level bigint,members bigint,rank bigint)
language sql stable security definer set search_path='' as $$
 with r as(select * from public.fh_dojo_rules where sport=p_sport),
 period as(select coalesce((select starts_at from public.fh_seasons where id=p_season and sport=p_sport and status<>'draft'),'-infinity') lo,coalesce((select ends_at from public.fh_seasons where id=p_season and sport=p_sport and status<>'draft'),'infinity') hi where p_season is null or exists(select 1 from public.fh_seasons where id=p_season and sport=p_sport and status<>'draft')),
 games as(select m.* from public.matches m join public.events e on e.id=m.event_id cross join period p where e.sport=p_sport and e.status='finished' and e.participant_mode='individual' and m.status='done' and m.b is not null and m.winner in(m.a,m.b) and m.finished_at>=p.lo and m.finished_at<p.hi),
 outcomes as(select a.store_id,count(*) filter(where g.winner=x.pid) wins,count(*) filter(where g.winner<>x.pid) losses from games g cross join lateral(values(g.a),(g.b)) x(pid) join public.fh_dojo_memberships a on a.player_id=x.pid and a.joined_at<=g.finished_at and (a.ended_at is null or a.ended_at>g.finished_at) group by a.store_id),
 completed as(select e.id,e.store_id,e.champion,e.sport,max(m.finished_at) at from public.events e join public.matches m on m.event_id=e.id and m.status='done' and m.b is not null where e.sport=p_sport and e.status='finished' and e.participant_mode='individual' group by e.id),
 hosts as(select c.store_id,count(*) hosted from completed c cross join period p where c.at>=p.lo and c.at<p.hi group by c.store_id),
 champs as(select a.store_id,count(*) champions from completed c cross join period p join public.fh_dojo_memberships a on a.player_id=c.champion and a.joined_at<=c.at and (a.ended_at is null or a.ended_at>c.at) where c.at>=p.lo and c.at<p.hi group by a.store_id),
 t as(select s.id,coalesce(o.wins,0) wins,coalesce(o.losses,0) losses,coalesce(c.champions,0) champions,coalesce(h.hosted,0) hosted,r.xp_per_level,
 (select count(*) from public.fh_dojo_memberships m where m.store_id=s.id and m.ended_at is null) members,
 coalesce(o.wins,0)*r.win_points+coalesce(o.losses,0)*r.loss_points+coalesce(c.champions,0)*r.champion_points+coalesce(h.hosted,0)*r.host_points points
 from public.stores s cross join r cross join period p left join outcomes o on o.store_id=s.id left join hosts h on h.store_id=s.id left join champs c on c.store_id=s.id where s.active or o.store_id is not null or h.store_id is not null or c.store_id is not null)
 select t.id,t.points,t.wins,t.losses,t.champions,t.hosted,1+t.points/t.xp_per_level,t.members,rank() over(order by t.points desc,t.wins desc,t.champions desc) from t
$$;
create or replace function public.fh_dojo_board(p_sport text,p_season uuid default null) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.rank,x.name),'[]') from(select t.*,s.name,s.active,d.logo_path from public.fh_dojo_totals(p_sport,p_season)t join public.stores s on s.id=t.store_id left join public.fh_dojo_profiles d on d.store_id=s.id order by t.rank,s.name limit 100)x
$$;
create or replace function public.fh_dojo_card(p_store uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',s.id,'name',s.name,'region',s.region,'active',s.active,'description',coalesce(d.description,''),'logo_path',d.logo_path,'cover_path',d.cover_path,
 'members',coalesce((select jsonb_agg(to_jsonb(x)) from (select m.player_id,p.display_name,m.joined_at from public.fh_dojo_memberships m join public.profiles p on p.id=m.player_id where m.store_id=s.id and m.ended_at is null order by m.joined_at limit 100)x),'[]'),
 'stats',coalesce((select jsonb_object_agg(r.sport,to_jsonb(t)||jsonb_build_object('xp_per_level',r.xp_per_level)) from public.fh_dojo_rules r cross join lateral public.fh_dojo_totals(r.sport,null)t where t.store_id=s.id),'{}'),
 'badges',coalesce((select jsonb_agg(to_jsonb(b)) from public.fh_dojo_badges b cross join lateral public.fh_dojo_totals(b.sport,null)t where b.active and t.store_id=s.id and (case b.metric when 'points' then t.points when 'wins' then t.wins when 'champions' then t.champions else t.hosted end)>=b.target),'[]'),
 'history',coalesce((select jsonb_agg(to_jsonb(x)) from (select e.id,e.name,e.sport,e.starts_at,p.display_name champion from public.events e left join public.profiles p on p.id=e.champion where e.store_id=s.id and e.status='finished' order by e.starts_at desc limit 30)x),'[]'))
 from public.stores s left join public.fh_dojo_profiles d on d.store_id=s.id where s.id=p_store and (s.active or public.can_manage(s.id) or exists(select 1 from public.events where store_id=s.id and status='finished') or exists(select 1 from public.fh_dojo_memberships where store_id=s.id))
$$;
create or replace function public.fh_dojo_player(p_player uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('membership',(select jsonb_build_object('store_id',m.store_id,'name',s.name,'joined_at',m.joined_at,'logo_path',d.logo_path) from public.fh_dojo_memberships m join public.stores s on s.id=m.store_id left join public.fh_dojo_profiles d on d.store_id=s.id where m.player_id=p_player and m.ended_at is null),'pending',case when auth.uid()=p_player then (select to_jsonb(r) from public.fh_dojo_requests r where r.player_id=p_player and r.status='pending') end,'can_join',case when auth.uid()=p_player then public.fh_dojo_can_join(p_player) end)
$$;
create or replace function public.fh_dojo_requests_list(p_store uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin if auth.uid() is null or not public.can_manage(p_store) then raise exception '無權查看申請';end if;
 return coalesce((select jsonb_agg(to_jsonb(x)) from(select r.id,r.player_id,p.display_name,r.created_at from public.fh_dojo_requests r join public.profiles p on p.id=r.player_id where r.store_id=p_store and r.status='pending' order by r.created_at limit 100)x),'[]');end$$;
revoke all on function public.fh_dojo_save_profile(uuid,text,text,text),public.fh_dojo_can_join(uuid),public.fh_dojo_apply(uuid),public.fh_dojo_decide(uuid,text),public.fh_dojo_leave(uuid),public.fh_dojo_archive_members(),public.fh_dojo_totals(text,uuid),public.fh_dojo_board(text,uuid),public.fh_dojo_card(uuid),public.fh_dojo_player(uuid),public.fh_dojo_requests_list(uuid) from public,anon,authenticated;
grant execute on function public.fh_dojo_save_profile(uuid,text,text,text),public.fh_dojo_apply(uuid),public.fh_dojo_decide(uuid,text),public.fh_dojo_leave(uuid),public.fh_dojo_requests_list(uuid) to authenticated;
grant execute on function public.fh_dojo_board(text,uuid),public.fh_dojo_card(uuid),public.fh_dojo_player(uuid) to anon,authenticated;
commit;
