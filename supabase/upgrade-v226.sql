-- V2.26: opt-in rules locked to a new season; existing lifetime and legacy seasons unchanged.
begin;
create table if not exists public.fh_competition_rules(
 season_id uuid primary key references public.fh_seasons(id),
 algorithm text not null check(algorithm in('fixed','elo')),
 elo_k integer not null check(elo_k between 8 and 100),
 pair_limit integer not null check(pair_limit between 0 and 100),
 daily_gain_cap integer not null check(daily_gain_cap between 0 and 100000),
 min_account_days integer not null check(min_account_days between 0 and 365),
 casual_mode text not null check(casual_mode in('auto','review')),
 achievement_scope text not null check(achievement_scope in('ranked','eligible')),
 tiers jsonb not null,updated_at timestamptz not null default now()
);
create table if not exists public.fh_competition_reviews(
 season_id uuid references public.fh_seasons(id),source text check(source in('formal','casual','blade')),game_id uuid,
 decision text not null check(decision in('approve','exclude','reset')),reason text not null,actor uuid references public.profiles(id),updated_at timestamptz not null default now(),
 primary key(season_id,source,game_id)
);
create table if not exists public.fh_competition_audit(
 id bigint generated always as identity primary key,season_id uuid references public.fh_seasons(id),source text,game_id uuid,decision text not null,reason text not null,actor uuid references public.profiles(id),created_at timestamptz not null default now()
);
create table if not exists public.fh_competition_final_ledger(
 season_id uuid references public.fh_seasons(id),source text not null,game_id uuid not null,item jsonb not null,
 primary key(season_id,source,game_id)
);
do $$declare t text;begin
 foreach t in array array['fh_competition_rules','fh_competition_reviews','fh_competition_audit','fh_competition_final_ledger'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end$$;
create or replace function public.fh_competition_save(p_season uuid,p_rule jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare s public.fh_seasons%rowtype; t jsonb; n int:=0; prev int:=-1; low int;
begin
 if not public.is_owner() then raise exception '僅平台管理員可操作';end if;
 select * into s from public.fh_seasons where id=p_season for update;
 if not found or s.status<>'draft' then raise exception '只能修改尚未發布的賽季';end if;
 if jsonb_typeof(p_rule->'tiers') is distinct from 'array' or jsonb_array_length(p_rule->'tiers')<>8 then raise exception '必須設定八個段位';end if;
 for t in select value from jsonb_array_elements(p_rule->'tiers') loop
  n:=n+1;low:=(t->>'min')::int;
  if low is null or low>1000000 or low<0 or (n=1 and low<>0) or (n>1 and low-prev<3) or char_length(btrim(coalesce(t->>'name',''))) not between 1 and 16 or (t->>'image_path' is not null and t->>'image_path' !~ '^[0-9a-f-]{36}\.(png|jpg|webp)$') then raise exception '段位門檻必須從零開始並至少間隔三分，名稱與圖片需有效';end if;
  prev:=low;
 end loop;
 insert into public.fh_competition_rules(season_id,algorithm,elo_k,pair_limit,daily_gain_cap,min_account_days,casual_mode,achievement_scope,tiers)
 values(p_season,p_rule->>'algorithm',(p_rule->>'elo_k')::int,(p_rule->>'pair_limit')::int,(p_rule->>'daily_gain_cap')::int,(p_rule->>'min_account_days')::int,p_rule->>'casual_mode',p_rule->>'achievement_scope',
 (select jsonb_agg(jsonb_build_object('min',(x->>'min')::int,'name',btrim(x->>'name'),'image_path',x->>'image_path') order by ord) from jsonb_array_elements(p_rule->'tiers') with ordinality e(x,ord)))
 on conflict(season_id) do update set algorithm=excluded.algorithm,elo_k=excluded.elo_k,pair_limit=excluded.pair_limit,daily_gain_cap=excluded.daily_gain_cap,min_account_days=excluded.min_account_days,casual_mode=excluded.casual_mode,achievement_scope=excluded.achievement_scope,tiers=excluded.tiers,updated_at=now();
 insert into public.fh_competition_audit(season_id,decision,reason,actor) values(p_season,'rules','儲存賽季競技規則',auth.uid());
end$$;
create or replace function public.fh_competition_rule(p_season uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(r) from public.fh_competition_rules r join public.fh_seasons s on s.id=r.season_id where s.id=p_season and (s.status<>'draft' or public.is_owner())
$$;
-- Only completed blade friendly rooms can enter the new season, per-match admin approval required.
create or replace view public.fh_competition_candidates as
 select game_id,sport,game_at,player_a,player_b,winner,source from public.fh_season_games
 union all
 select m.id,'戰鬥陀螺',r.updated_at,m.a,m.b,m.winner,'blade'
 from public.fh_blade_matches m join public.fh_blade_rooms r on r.id=m.room_id where r.status='finished' and m.b is not null and m.winner in(m.a,m.b);
revoke all on public.fh_competition_candidates from public,anon,authenticated;
-- Deterministic chronological ledger. Each participant has their own point and daily-gain state.
-- Formal matches use final timestamp, eligible casual use original rating start, blade uses room completion.
create or replace function public.fh_competition_ledger(p_season uuid)
returns table(game_id uuid,source text,game_at timestamptz,player_a uuid,player_b uuid,winner uuid,decision text,reason text,before_a bigint,before_b bigint,after_a bigint,after_b bigint,delta_a bigint,delta_b bigint)
language plpgsql stable security definer set search_path='' as $$
declare s public.fh_seasons%rowtype;cfg public.fh_competition_rules%rowtype;prev uuid;g record;points jsonb:='{}';gains jsonb:='{}';pairs jsonb:='{}';a text;b text;d text;pairkey text;ak text;bk text;pairn int;ga bigint;gb bigint;exp_a numeric;actual numeric;da bigint;db bigint;pa bigint;pb bigint;review text;
begin
 select * into s from public.fh_seasons where id=p_season;select * into cfg from public.fh_competition_rules where season_id=p_season;if not found then return;end if;
 if s.status='ended' then return query select x.* from public.fh_competition_final_ledger f cross join lateral jsonb_to_record(f.item) as x(game_id uuid,source text,game_at timestamptz,player_a uuid,player_b uuid,winner uuid,decision text,reason text,before_a bigint,before_b bigint,after_a bigint,after_b bigint,delta_a bigint,delta_b bigint) where f.season_id=p_season;return;end if;
 select x.id into prev from public.fh_seasons x where x.sport=s.sport and x.status='ended' and x.ends_at<=s.starts_at and x.id<>s.id order by x.ends_at desc limit 1;
 for g in select c.*,r.decision review,ap.created_at age_a,bp.created_at age_b from public.fh_competition_candidates c
 join public.profiles ap on ap.id=c.player_a join public.profiles bp on bp.id=c.player_b
 left join public.fh_competition_reviews r on r.season_id=p_season and r.source=c.source and r.game_id=c.game_id
 where c.sport=s.sport and c.game_at>=s.starts_at and c.game_at<s.ends_at and c.game_at<=now() and c.player_a<>c.player_b and (s.scope='both' or c.source='formal')
 order by c.game_at,c.source,c.game_id loop
  game_id:=g.game_id;source:=g.source;game_at:=g.game_at;player_a:=g.player_a;player_b:=g.player_b;winner:=g.winner;decision:='ranked';reason:='';before_a:=null;before_b:=null;after_a:=null;after_b:=null;delta_a:=0;delta_b:=0;
  a:=g.player_a::text;b:=g.player_b::text;d:=(g.game_at at time zone 'Asia/Taipei')::date::text;pairkey:=d||'/'||least(a,b)||'/'||greatest(a,b);ak:=d||'/'||a;bk:=d||'/'||b;pairn:=coalesce((pairs->>pairkey)::int,0);
  if g.review='exclude' then decision:='excluded';reason:='管理員排除';
  elsif g.source='blade' and g.review is distinct from 'approve' then decision:='friendly';reason:='陀螺交流房須管理員確認';
  elsif g.source='casual' and cfg.casual_mode='review' and g.review is distinct from 'approve' then decision:='friendly';reason:='交流賽尚未確認計分';
  elsif cfg.min_account_days>0 and (g.age_a is null or g.age_b is null or g.game_at<g.age_a+make_interval(days=>cfg.min_account_days) or g.game_at<g.age_b+make_interval(days=>cfg.min_account_days)) then decision:='excluded';reason:='帳號年資不足';
  elsif cfg.pair_limit>0 and pairn>=cfg.pair_limit then decision:='excluded';reason:='同對手當日場次上限';
  end if;
  if decision<>'ranked' then return next;continue;end if;
  pa:=coalesce((points->>a)::bigint,greatest(0,s.initial_points+coalesce((select (r.points-s.initial_points)*s.carry_percent/100 from public.fh_season_results r where r.season_id=prev and r.player_id=g.player_a),0)));
  pb:=coalesce((points->>b)::bigint,greatest(0,s.initial_points+coalesce((select (r.points-s.initial_points)*s.carry_percent/100 from public.fh_season_results r where r.season_id=prev and r.player_id=g.player_b),0)));
  before_a:=pa;before_b:=pb;
  if cfg.algorithm='elo' then
   exp_a:=1/(1+power(10::numeric,greatest(-4000::numeric,least(4000::numeric,pb::numeric-pa::numeric))/400));
   actual:=case when g.winner is null then 0.5 when g.winner=g.player_a then 1 else 0 end;
   da:=round(cfg.elo_k*(actual-exp_a))::bigint;db:=-da;
  else da:=case when g.winner is null then 0 when g.winner=g.player_a then s.win_points else -s.loss_points end;db:=case when g.winner is null then 0 when g.winner=g.player_b then s.win_points else -s.loss_points end;end if;
  ga:=coalesce((gains->>ak)::bigint,0);gb:=coalesce((gains->>bk)::bigint,0);
  if cfg.daily_gain_cap>0 then
   if da>0 then da:=least(da,greatest(0,cfg.daily_gain_cap-ga));end if;
   if db>0 then db:=least(db,greatest(0,cfg.daily_gain_cap-gb));end if;
  end if;
  after_a:=greatest(0,pa+da);after_b:=greatest(0,pb+db);delta_a:=after_a-pa;delta_b:=after_b-pb;
  if (cfg.daily_gain_cap>0 and (ga+greatest(0,delta_a)>=cfg.daily_gain_cap or gb+greatest(0,delta_b)>=cfg.daily_gain_cap)) then reason:='每日正向加分上限適用';end if;
  points:=points||jsonb_build_object(a,after_a,b,after_b);gains:=gains||jsonb_build_object(ak,ga+greatest(0,delta_a),bk,gb+greatest(0,delta_b));pairs:=pairs||jsonb_build_object(pairkey,pairn+1);
  return next;
 end loop;
end$$;
create or replace function public.fh_season_calculate_legacy(p_season uuid)
returns table(player_id uuid,points bigint,games bigint,wins bigint,losses bigint,draws bigint,rank bigint,peak_points bigint)
language sql stable security definer set search_path='' as $$
 with s as(select * from public.fh_seasons where id=p_season),
 prev as(select p.id from public.fh_seasons p,s where p.sport=s.sport and p.status='ended' and p.ends_at<=s.starts_at and p.id<>s.id order by p.ends_at desc limit 1),
 games as(select g.* from public.fh_season_games g,s where g.sport=s.sport and g.game_at>=s.starts_at and g.game_at<s.ends_at and g.game_at<=now() and (s.scope='both' or g.source='formal')),
 pg as(select g.game_id,g.game_at,p.id player_id,case when g.winner is null then 0 when g.winner=p.id then 1 else -1 end outcome from games g cross join lateral(values(g.player_a),(g.player_b)) p(id)),
 seq as(select pg.*,greatest(0,s.initial_points+coalesce((r.points-s.initial_points)*s.carry_percent/100,0)) + sum(case when pg.outcome=1 then s.win_points when pg.outcome=-1 then -s.loss_points else 0 end) over(partition by pg.player_id order by pg.game_at,pg.game_id rows unbounded preceding) raw
 from pg cross join s left join public.fh_season_results r on r.season_id=(select id from prev) and r.player_id=pg.player_id),
 floored as(select seq.*,raw-least(0,min(raw) over(partition by seq.player_id order by game_at,game_id rows unbounded preceding)) adjusted from seq),
 totals as(select f.player_id,count(*) games,count(*) filter(where outcome=1) wins,count(*) filter(where outcome=-1) losses,count(*) filter(where outcome=0) draws,
 (array_agg(adjusted order by game_at desc,game_id desc))[1] points,max(adjusted) peak_points from floored f group by f.player_id)
 select t.player_id,t.points,t.games,t.wins,t.losses,t.draws,rank() over(order by t.points desc,t.wins desc,t.losses asc),t.peak_points from totals t
$$;
create or replace function public.fh_season_calculate(p_season uuid)
returns table(player_id uuid,points bigint,games bigint,wins bigint,losses bigint,draws bigint,rank bigint,peak_points bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.fh_competition_rules where season_id=p_season) then return query select * from public.fh_season_calculate_legacy(p_season);return;end if;
 return query with g as(select * from public.fh_competition_ledger(p_season) where decision='ranked'),
 p as(select x.id,x.pts,g.game_at,g.game_id,g.source,case when g.winner is null then 0 when g.winner=x.id then 1 else -1 end outcome from g cross join lateral(values(g.player_a,g.after_a),(g.player_b,g.after_b))x(id,pts)),
 t as(select p.id,(array_agg(pts order by p.game_at desc,p.source desc,p.game_id desc))[1] pts,count(*) games,count(*) filter(where outcome=1) wins,count(*) filter(where outcome=-1) losses,count(*) filter(where outcome=0) draws,max(pts) peak from p group by p.id)
 select t.id,t.pts,t.games,t.wins,t.losses,t.draws,rank() over(order by t.pts desc,t.wins desc,t.losses asc),t.peak from t;
end$$;
-- Approval/exclusion never changes lifetime scores, original records, or closed season snapshots.
create or replace function public.fh_competition_review(p_season uuid,p_source text,p_game uuid,p_decision text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.fh_seasons%rowtype;
begin
 if not public.is_owner() then raise exception '僅平台管理員可操作';end if;
 select * into s from public.fh_seasons where id=p_season for update;
 if not found or s.status<>'active' or not exists(select 1 from public.fh_competition_rules where season_id=p_season) then raise exception '僅可審查已發布未結算的新制賽季';end if;
 if p_decision is null or p_decision not in('approve','exclude','reset') or p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then raise exception '須設定有效狀態及原因';end if;
 if not exists(select 1 from public.fh_competition_candidates g where g.game_id=p_game and g.source=p_source and g.sport=s.sport and g.game_at>=s.starts_at and g.game_at<s.ends_at and g.game_at<=now() and (s.scope='both' or g.source='formal')) then raise exception '不是本季可審查對戰';end if;
 insert into public.fh_competition_reviews(season_id,source,game_id,decision,reason,actor) values(p_season,p_source,p_game,p_decision,btrim(p_reason),auth.uid()) on conflict(season_id,source,game_id) do update set decision=excluded.decision,reason=excluded.reason,actor=excluded.actor,updated_at=now();
 insert into public.fh_competition_audit(season_id,source,game_id,decision,reason,actor) values(p_season,p_source,p_game,p_decision,btrim(p_reason),auth.uid());
end$$;
create or replace function public.fh_competition_admin(p_season uuid,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_owner() then raise exception '僅平台管理員可操作';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception '無效頁碼';end if;
 return jsonb_build_object('games',coalesce((select jsonb_agg(to_jsonb(x) order by x.game_at desc,x.game_id desc) from(
 select l.*,a.display_name name_a,b.display_name name_b,r.decision review,r.reason review_reason from public.fh_competition_ledger(p_season)l join public.profiles a on a.id=l.player_a join public.profiles b on b.id=l.player_b left join public.fh_competition_reviews r on r.season_id=p_season and r.game_id=l.game_id and r.source=l.source order by l.game_at desc,l.game_id desc offset p_offset limit 50)x),'[]'),
 'audit',coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from(select * from public.fh_competition_audit where season_id=p_season order by id desc limit 50)x),'[]'));
end$$;
-- Head-to-head uses the existing verified competitive stream; no new public room identifiers.
create or replace function public.fh_head_to_head(p_other uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare who uuid:=auth.uid();
begin
 if who is null or p_other is null or who=p_other or not exists(select 1 from public.profiles where id=p_other) then raise exception '無效交手查詢';end if;
 return (with sports(sport) as(values('戰鬥陀螺'::text),('PLAKORO寶可骰'::text)),g as(select * from public.fh_competition_candidates where (player_a=who and player_b=p_other or player_b=who and player_a=p_other) and game_at<=now()),
 x as(select s.sport,(select count(*) from g where g.sport=s.sport) games,(select count(*) from g where g.sport=s.sport and winner=who) wins,(select count(*) from g where g.sport=s.sport and winner=p_other) losses,(select count(*) from g where g.sport=s.sport and winner is null) draws,
 coalesce((select jsonb_agg(to_jsonb(y) order by y.game_at desc) from(select game_at,source,case when winner=who then 'win' when winner is null then 'draw' else 'loss' end result from g where g.sport=s.sport order by game_at desc,game_id desc limit 10)y),'[]') recent from sports s)
 select jsonb_object_agg(sport,to_jsonb(x)-'sport') from x);
end$$;
create or replace function public.fh_dojo_honors(p_sport text,p_season uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_sport not in('戰鬥陀螺','PLAKORO寶可骰') or p_sport is null then raise exception '無效競技項目';end if;
 if p_season is not null and not exists(select 1 from public.fh_seasons where id=p_season and sport=p_sport and status<>'draft') then raise exception '無效賽季';end if;
 return coalesce((select jsonb_agg(to_jsonb(r) order by r.rank,r.name) from(
 select s.id,s.name,count(distinct e.id) events,count(distinct x.player_id) players,count(distinct e.id) filter(where e.champion is not null) champions,
 rank() over(order by count(distinct e.id) desc,count(distinct x.player_id) desc) rank
 from public.stores s join public.events e on e.store_id=s.id and e.sport=p_sport and e.status='finished' and e.participant_mode='individual'
 left join public.entries x on x.event_id=e.id and x.checked_in and x.seed>0 where p_season is null or exists(select 1 from public.fh_seasons h where h.id=p_season and e.starts_at>=h.starts_at and e.starts_at<h.ends_at) group by s.id,s.name)r),'[]');
end$$;
create or replace function public.fh_season_transition(p_id uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare s public.fh_seasons%rowtype;
begin
 if not public.is_owner() then raise exception '僅平台管理員可操作';end if;
 lock table public.fh_seasons in share row exclusive mode;
 select * into s from public.fh_seasons where id=p_id for update;
 if not found then raise exception '賽季不存在';end if;
 if p_action='activate' then
  if exists(select 1 from public.fh_competition_rules where season_id=p_id) and s.starts_at<now() then raise exception '新制賽季必須在開始時間前發布';end if;
  if s.status<>'draft' or s.ends_at<=now() or exists(select 1 from public.fh_seasons x where x.id<>s.id and x.sport=s.sport and (x.status='active' or (x.status='ended' and x.ends_at>s.starts_at))) then raise exception '同項目已有賽季、時間衝突或已逾期';end if;
  update public.fh_seasons set status='active' where id=p_id;
 elsif p_action='close' then
  if s.status<>'active' or now()<s.ends_at then raise exception '須在賽季結束時間後結算';end if;
  if exists(select 1 from public.fh_competition_rules where season_id=p_id) then
   insert into public.fh_competition_final_ledger select p_id,l.source,l.game_id,to_jsonb(l) from public.fh_competition_ledger(p_id)l;
   update public.fh_seasons set status='ended' where id=p_id;
   insert into public.fh_season_results select p_id,c.* from public.fh_season_calculate(p_id)c;
  else
   insert into public.fh_season_results select p_id,c.* from public.fh_season_calculate(p_id)c;
   update public.fh_seasons set status='ended' where id=p_id;
  end if;
 else raise exception '未知操作';end if;
end$$;
create or replace function public.fh_achievement_value(p_player uuid,p_achievement uuid) returns bigint
language plpgsql stable security definer set search_path='' as $$
declare a public.fh_achievements%rowtype;s public.fh_seasons%rowtype;lo timestamptz;hi timestamptz;scope text:='both';n bigint:=0;
begin
 select * into a from public.fh_achievements where id=p_achievement;if not found then return 0;end if;
 lo:=coalesce(a.starts_at,'-infinity');hi:=least(coalesce(a.ends_at,'infinity'),now());
 if a.season_id is not null then select * into s from public.fh_seasons where id=a.season_id;
 if s.status='draft' then return 0;end if;lo:=s.starts_at;hi:=least(s.ends_at,now());scope:=s.scope;end if;
 if a.metric in('games','wins','streak') and a.season_id is not null and exists(select 1 from public.fh_competition_rules r where r.season_id=a.season_id and r.achievement_scope='ranked') then
 with g as(select game_id,game_at,source,case when winner=p_player then 1 else 0 end won from public.fh_competition_ledger(a.season_id) where decision='ranked' and p_player in(player_a,player_b)),
 q as(select *,sum(case when won=0 then 1 else 0 end) over(order by game_at,source,game_id) grp from g)
 select case a.metric when 'games' then count(*) when 'wins' then count(*) filter(where won=1) else coalesce((select max(t.n) from(select sum(won) n from q group by grp)t),0) end into n from q;
 elsif a.metric in('games','wins','streak') then
 with g as(select game_id,game_at,winner,case when winner=p_player then 1 else 0 end won from public.fh_season_games where p_player in(player_a,player_b) and game_at>=lo and game_at<hi and (a.sport='all' or sport=a.sport) and (scope='both' or source='formal')),
 q as(select *,sum(case when won=0 then 1 else 0 end) over(order by game_at,game_id) grp from g)
 select case a.metric when 'games' then count(*) when 'wins' then count(*) filter(where won=1) else coalesce((select max(t.n) from(select sum(won) n from q group by grp)t),0) end into n from q;
 elsif a.metric in('points','season_rank') then
 if s.status='ended' then select case when a.metric='points' then r.points else case when r.rank<=a.target then a.target else 0 end end into n from public.fh_season_results r where r.season_id=s.id and r.player_id=p_player;
 elsif a.metric='points' and s.status='active' then select r.points into n from public.fh_season_calculate(s.id)r where r.player_id=p_player;end if;
 elsif a.metric in('champions','events','store_events','runner_up') then
 select count(*) into n from public.events e join public.entries x on x.event_id=e.id and x.player_id=p_player and x.checked_in and x.seed>0
 where e.status='finished' and e.participant_mode='individual' and e.starts_at>=lo and e.starts_at<hi and (a.sport='all' or e.sport=a.sport)
 and (a.metric<>'champions' or e.champion=p_player)
 and (a.metric<>'store_events' or e.store_id=a.subject_id)
 and (a.metric<>'runner_up' or (e.format='single' and e.champion<>p_player and exists(select 1 from public.matches m where m.event_id=e.id and m.status='done' and m.b is not null and m.winner=e.champion and p_player in(m.a,m.b) and m.round=(select max(round) from public.matches where event_id=e.id))));
 elsif a.metric='friends' then select count(distinct case when sender=p_player then receiver else sender end) into n from public.friends where status='accepted' and p_player in(sender,receiver);
 elsif a.metric='team' then select count(distinct id) into n from public.teams t where t.owner_id=p_player or exists(select 1 from public.team_requests r where r.team_id=t.id and r.player_id=p_player and r.status='accepted');
 elsif a.metric in('character_games','character_wins','skill_success') then
 -- Only completed, unpaused, server-validated rated rooms; official rooms need approved match.
 with eligible as(select r.id,b.winner from public.duel_rooms r join public.duel_battles b on b.room_id=r.id where p_player in(r.player_a,r.player_b) and r.started_at>=lo and r.started_at<hi and b.phase in('finished','draw') and not b.referee_paused and
 (exists(select 1 from public.fh_event_duels x join public.matches m on m.id=x.match_id where x.room_id=r.id and x.active and m.status='done')
 or (scope='both' and not exists(select 1 from public.fh_event_duels x where x.room_id=r.id) and exists(select 1 from public.duel_rating_matches x where x.room_id=r.id)))),
 roster as(select e.id,e.winner,rr.starter,q.ord-1 slot,q.c from eligible e join public.duel_room_rosters rr on rr.room_id=e.id and rr.player_id=p_player cross join lateral jsonb_array_elements(rr.roster) with ordinality q(c,ord)),
 acts as(select b.* from public.duel_battle_actions b join eligible e on e.id=b.room_id where b.player_id=p_player and not exists(select 1 from public.duel_review_audit u where u.room_id=b.room_id and u.action='undo' and u.target_revision=b.revision))
 select case when a.metric='skill_success' then (select count(*) from acts where action='attack' and detail->>'success'='true' and detail->>'skill_id'=a.subject_id::text)
 else (select count(distinct r.id) from roster r where r.c->>'character_id'=a.subject_id::text and (a.metric<>'character_wins' or r.winner=p_player) and (r.slot=r.starter or exists(select 1 from acts x where x.room_id=r.id and x.action in('swap','forced_swap') and x.detail->>'slot'=r.slot::text))) end into n;
 end if;
 return coalesce(n,0);
end$$;

create or replace function public.fh_current_competition(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=p_player) then raise exception '無效玩家';end if;
 return coalesce((select jsonb_object_agg(x.sport,to_jsonb(x)-'sport') from(
 select s.sport,s.id season_id,s.name,r.tiers,c.points,c.rank,c.games,
 (select case when l.player_a=p_player then l.before_a else l.before_b end from public.fh_competition_ledger(s.id)l where l.decision='ranked' and p_player in(l.player_a,l.player_b) order by l.game_at desc,l.source desc,l.game_id desc limit 1) previous_points
 from public.fh_seasons s join public.fh_competition_rules r on r.season_id=s.id cross join lateral public.fh_season_calculate(s.id)c where s.status='active' and c.player_id=p_player)x),'{}');
end$$;
revoke all on function public.fh_current_competition(uuid) from public,anon,authenticated;
grant execute on function public.fh_current_competition(uuid) to authenticated;
revoke all on function public.fh_competition_ledger(uuid),public.fh_season_calculate_legacy(uuid),public.fh_competition_save(uuid,jsonb),public.fh_competition_rule(uuid),public.fh_competition_review(uuid,text,uuid,text,text),public.fh_competition_admin(uuid,integer),public.fh_head_to_head(uuid),public.fh_dojo_honors(text,uuid) from public,anon,authenticated;
grant execute on function public.fh_competition_save(uuid,jsonb),public.fh_competition_review(uuid,text,uuid,text,text),public.fh_competition_admin(uuid,integer),public.fh_head_to_head(uuid) to authenticated;
grant execute on function public.fh_competition_rule(uuid),public.fh_dojo_honors(text,uuid) to anon,authenticated;
commit;
