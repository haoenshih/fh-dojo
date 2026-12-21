-- V2.69.3–2.69.9: unified cosmetic shop; no competitive point changes.
begin;
create table if not exists public.fh_shop_rules(
 id boolean primary key default true check(id), starts_at timestamptz not null default now(),
 settings jsonb not null default '{"login":10,"daily":50,"weekly":150,"weekly_games":5,"duel":10,"participation":100,"win":30,"champion":300,"runner_up":200,"third":100,"achievement":100,"season_game":5,"season_first":100,"season_top3":60,"season_other":20,"team_win":20,"team_loss":5,"daily_cap":1000}'::jsonb,
 revision int not null default 1);
insert into public.fh_shop_rules(id) values(true) on conflict do nothing;
create table if not exists public.fh_shop_products(
 id uuid primary key default gen_random_uuid(), reward_id uuid unique references public.fh_rewards(id),
 scope text not null check(scope in('fc','season','team')), name text not null check(length(trim(name)) between 1 and 80),
 description text not null default '' check(length(description)<=500), price int not null check(price between 1 and 1000000),
 active boolean not null default true, starts_at timestamptz, ends_at timestamptz,
 stock int check(stock between 1 and 1000000), season_id uuid references public.fh_seasons(id),
 decoration text check(decoration in('ice','flame','gold','forest','shadow','violet')),
 check((scope='team' and reward_id is null and decoration is not null) or (scope<>'team' and reward_id is not null and decoration is null)),
 check(ends_at is null or starts_at is null or starts_at<ends_at));
create table if not exists public.fh_shop_ledger(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, currency text not null check(currency in('fc','season','team')),
 delta int not null check(delta<>0), source text not null, reason text not null, actor uuid, created_at timestamptz default now() not null,
 unique(owner_id,currency,source));
create table if not exists public.fh_shop_purchases(
 owner_id uuid not null, product_id uuid references public.fh_shop_products(id), currency text not null,
 price int not null, purchased_at timestamptz not null default now(),primary key(owner_id,product_id));
create table if not exists public.fh_shop_rule_audit(id bigint generated always as identity primary key,actor uuid,settings jsonb,created_at timestamptz default now());
alter table public.fh_team_identity add column if not exists shop_decoration text;
alter table public.fh_shop_rules enable row level security;
alter table public.fh_shop_products enable row level security;
alter table public.fh_shop_ledger enable row level security;
alter table public.fh_shop_purchases enable row level security;
alter table public.fh_shop_rule_audit enable row level security;
revoke all on public.fh_shop_rules,public.fh_shop_products,public.fh_shop_ledger,public.fh_shop_purchases,public.fh_shop_rule_audit from public,anon,authenticated;
create or replace function public.fh_reward_owned(p_player uuid,p_reward uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.fh_achievement_awards a where a.player_id=p_player and not a.revoked and p_reward=any(a.reward_ids))
 or exists(select 1 from public.fh_shop_purchases p join public.fh_shop_products s on s.id=p.product_id where p.owner_id=p_player and s.reward_id=p_reward and p.currency<>'team')
$$;
create or replace function public.fh_shop_balance(w uuid,c text) returns bigint language sql stable security definer set search_path='' as $$
 select coalesce(sum(delta),0) from public.fh_shop_ledger where owner_id=w and currency=c
$$;
create or replace function public.fh_shop_lock(w uuid,c text) returns void language sql security definer set search_path='' as $$
 select pg_advisory_xact_lock(hashtextextended(w::text||':'||c,0))
$$;
create or replace function public.fh_shop_credit(w uuid,c text,n int,s text,r text,cap int default 0) returns void language plpgsql security definer set search_path='' as $$
begin
 if n<=0 then return;end if;
 perform public.fh_shop_lock(w,c);
 if cap>0 and n+(select coalesce(sum(delta),0) from public.fh_shop_ledger where owner_id=w and currency=c and delta>0 and source like 'earn:%' and (created_at at time zone 'Asia/Taipei')::date=(now() at time zone 'Asia/Taipei')::date)>cap then return;end if;
 insert into public.fh_shop_ledger(owner_id,currency,delta,source,reason,actor) values(w,c,n,s,r,auth.uid()) on conflict(owner_id,currency,source) do nothing;
end$$;
create or replace function public.fh_shop_claim(p_team uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); cfg jsonb; cutoff timestamptz; d date:=(now() at time zone 'Asia/Taipei')::date; week_start date:=date_trunc('week',now() at time zone 'Asia/Taipei')::date; x record; cap int;
begin
 if not exists(select 1 from public.profiles where id=u and event_bot_event_id is null) then raise exception '請先登入';end if;
 select settings,starts_at into cfg,cutoff from public.fh_shop_rules;
 cap:=(cfg->>'daily_cap')::int;
 perform public.fh_shop_lock(u,'fc');
 perform public.fh_shop_credit(u,'fc',(cfg->>'login')::int,'earn:login:'||d,'每日登入',cap);
 for x in select g.* from public.fh_season_games g where u in(g.player_a,g.player_b) and g.game_at>=cutoff and g.game_at<=now() and (g.source='casual' or exists(select 1 from public.matches m where m.id=g.game_id and not m.event_bot_match and m.forfeit_by is null)) order by g.game_at,g.game_id loop
 if x.source='casual' then perform public.fh_shop_credit(u,'fc',(cfg->>'duel')::int,'earn:duel:'||x.game_id,'有效決鬥',cap);
 elsif x.winner=u then perform public.fh_shop_credit(u,'fc',(cfg->>'win')::int,'earn:win:'||x.game_id,'正式賽事勝場',cap);end if;
 if (x.game_at at time zone 'Asia/Taipei')::date=d then perform public.fh_shop_credit(u,'fc',(cfg->>'daily')::int,'earn:daily:'||d,'每日任務：有效對戰',cap);end if;
 end loop;
 if (select count(*) from public.fh_season_games g where u in(g.player_a,g.player_b) and g.game_at>=cutoff and g.game_at<=now() and (g.game_at at time zone 'Asia/Taipei')::date>=week_start and (g.source='casual' or exists(select 1 from public.matches m where m.id=g.game_id and not m.event_bot_match and m.forfeit_by is null))) >= (cfg->>'weekly_games')::int then
 perform public.fh_shop_credit(u,'fc',(cfg->>'weekly')::int,'earn:weekly:'||week_start,'每週任務',cap);end if;
 for x in select distinct e.id,e.event_rank_awards from public.events e join public.matches m on m.event_id=e.id where e.status='finished' and e.participant_mode='individual' and m.status='done' and m.finished_at>=cutoff and m.b is not null and u in(m.a,m.b) and not m.event_bot_match and m.forfeit_by is null loop
 perform public.fh_shop_credit(u,'fc',(cfg->>'participation')::int,'earn:event:'||x.id,'完成正式賽事',cap);
 perform public.fh_shop_credit(u,'fc',coalesce((select (cfg->>(case (a->>'place')::int when 1 then 'champion' when 2 then 'runner_up' when 3 then 'third' end))::int from jsonb_array_elements(x.event_rank_awards) a where a->>'player_id'=u::text limit 1),0),'earn:podium:'||x.id,'正式賽事名次',cap);
 end loop;
 for x in select achievement_id from public.fh_achievement_awards where player_id=u and not revoked and earned_at>=cutoff loop
 perform public.fh_shop_credit(u,'fc',(cfg->>'achievement')::int,'earn:achievement:'||x.achievement_id,'解鎖成就',cap);end loop;
 perform public.fh_shop_lock(u,'season');
 for x in select s.id sid,g.game_id from public.fh_seasons s join public.fh_season_games g on s.sport=g.sport and g.game_at>=s.starts_at and g.game_at<s.ends_at where s.status in('active','ended') and u in(g.player_a,g.player_b) and g.game_at>=cutoff and g.game_at<=now() and (s.scope='both' or g.source='formal') and (g.source='casual' or exists(select 1 from public.matches m where m.id=g.game_id and not m.event_bot_match and m.forfeit_by is null)) loop
 perform public.fh_shop_credit(u,'season',(cfg->>'season_game')::int,'earn:season:'||x.sid||':'||x.game_id,'賽季有效對戰');end loop;
 for x in select r.* from public.fh_season_results r join public.fh_seasons s on s.id=r.season_id where r.player_id=u and s.status='ended' and s.ends_at>=cutoff and r.games>0 loop
 perform public.fh_shop_credit(u,'season',(cfg->>(case when x.rank=1 then 'season_first' when x.rank<=3 then 'season_top3' else 'season_other' end))::int,'earn:settle:'||x.season_id,'賽季結算');end loop;
 if p_team is not null then
 if not public.fh_team_member(p_team,u) then raise exception '非戰隊成員';end if;
 for x in select id,winner from public.fh_team_battles where p_team in(team_a,team_b) and status='finished' and rated and finished_at>=cutoff and finished_at<=now() loop
 perform public.fh_shop_credit(p_team,'team',(cfg->>(case when x.winner=p_team then 'team_win' else 'team_loss' end))::int,'earn:team:'||x.id,'戰隊正式對抗');end loop;
 end if;
end$$;
create or replace function public.fh_shop_available(p public.fh_shop_products) returns boolean language sql stable security definer set search_path='' as $$
 select p.active and (p.starts_at is null or p.starts_at<=now()) and (p.ends_at is null or p.ends_at>now()) and (p.scope<>'season' or exists(select 1 from public.fh_seasons s where s.status='active' and s.starts_at<=now() and s.ends_at>now() and (p.season_id is null or p.season_id=s.id)))
$$;
create or replace function public.fh_shop_view(p_team uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); t uuid;begin
 if p_team is not null and public.fh_team_member(p_team,u) then t:=p_team;end if;
 return jsonb_build_object('products',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('reward',to_jsonb(r),'available',public.fh_shop_available(p),'sold',(select count(*) from public.fh_shop_purchases q where q.product_id=p.id),'owned',exists(select 1 from public.fh_shop_purchases q where q.product_id=p.id and q.owner_id=case when p.scope='team' then t else u end)) order by p.price,p.name) from public.fh_shop_products p left join public.fh_rewards r on r.id=p.reward_id where p.active or exists(select 1 from public.fh_shop_purchases q where q.product_id=p.id and q.owner_id=case when p.scope='team' then t else u end)),'[]'),
 'wallet',jsonb_build_object('fc',public.fh_shop_balance(u,'fc'),'season',public.fh_shop_balance(u,'season'),'team',public.fh_shop_balance(t,'team')),
 'teams',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'captain',owner_id=u)) from public.teams where public.fh_team_member(id,u)),'[]'),
 'captain',exists(select 1 from public.teams where id=t and owner_id=u),
 'rules',(select settings from public.fh_shop_rules),
 'missions',jsonb_build_object('login',exists(select 1 from public.fh_shop_ledger where owner_id=u and currency='fc' and source='earn:login:'||(now() at time zone 'Asia/Taipei')::date),
 'daily',exists(select 1 from public.fh_shop_ledger where owner_id=u and currency='fc' and source='earn:daily:'||(now() at time zone 'Asia/Taipei')::date),
 'weekly',exists(select 1 from public.fh_shop_ledger where owner_id=u and currency='fc' and source='earn:weekly:'||date_trunc('week',now() at time zone 'Asia/Taipei')::date),
 'week_games',(select count(*) from public.fh_season_games g where u in(g.player_a,g.player_b) and g.game_at>=(select starts_at from public.fh_shop_rules) and g.game_at<=now() and (g.game_at at time zone 'Asia/Taipei')::date>=date_trunc('week',now() at time zone 'Asia/Taipei')::date and (g.source='casual' or exists(select 1 from public.matches m where m.id=g.game_id and not m.event_bot_match and m.forfeit_by is null)))),

 'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc) from (select currency,delta,reason,created_at from public.fh_shop_ledger where (owner_id=u and currency<>'team') or (owner_id=t and currency='team') order by created_at desc limit 50) h),'[]'));
end$$;
create or replace function public.fh_shop_buy(p_product uuid,p_team uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); w uuid; p public.fh_shop_products;begin
 if not exists(select 1 from public.profiles where id=u and event_bot_event_id is null) then raise exception '請先登入';end if;
 select * into p from public.fh_shop_products where id=p_product for update;
 if not found or not public.fh_shop_available(p) then raise exception '商品未開放';end if;
 w:=u;
 if p.scope='team' then
 if not exists(select 1 from public.teams where id=p_team and owner_id=u) then raise exception '僅隊長可購買';end if;w:=p_team;end if;
 perform public.fh_shop_lock(w,p.scope);
 if exists(select 1 from public.fh_shop_purchases where owner_id=w and product_id=p.id) then raise exception '已收藏此商品';end if;
 if p.stock is not null and (select count(*) from public.fh_shop_purchases where product_id=p.id)>=p.stock then raise exception '商品已售完';end if;
 if public.fh_shop_balance(w,p.scope)<p.price then raise exception '貨幣不足';end if;
 insert into public.fh_shop_purchases(owner_id,product_id,currency,price) values(w,p.id,p.scope,p.price);
 insert into public.fh_shop_ledger(owner_id,currency,delta,source,reason,actor) values(w,p.scope,-p.price,'buy:'||p.id,'兌換：'||p.name,u);
end$$;
create or replace function public.fh_shop_team_equip(p_team uuid,p_product uuid) returns void language plpgsql security definer set search_path='' as $$
declare deco text;begin
 if not exists(select 1 from public.teams where id=p_team and owner_id=auth.uid()) then raise exception '僅隊長可裝備';end if;
 if p_product is not null then select p.decoration into deco from public.fh_shop_products p join public.fh_shop_purchases q on q.product_id=p.id where q.owner_id=p_team and p.id=p_product and p.scope='team';if not found then raise exception '尚未收藏';end if;end if;
 insert into public.fh_team_identity(team_id,shop_decoration) values(p_team,deco) on conflict(team_id) do update set shop_decoration=excluded.shop_decoration;
end$$;
create or replace function public.fh_shop_admin() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 return jsonb_build_object('rule',(select to_jsonb(r) from public.fh_shop_rules r),'products',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('reward',to_jsonb(r),'sold',(select count(*) from public.fh_shop_purchases q where q.product_id=p.id)) order by p.scope,p.name) from public.fh_shop_products p left join public.fh_rewards r on r.id=p.reward_id),'[]'),
 'ledger',coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (select * from public.fh_shop_ledger order by created_at desc limit 100) l),'[]'),
 'audit',coalesce((select jsonb_agg(to_jsonb(a) order by a.id desc) from (select * from public.fh_shop_rule_audit order by id desc limit 20) a),'[]'));
end$$;
create or replace function public.fh_shop_rule_save(p_settings jsonb,p_revision int) returns void language plpgsql security definer set search_path='' as $$
declare old jsonb; k text; v jsonb;begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 select settings into old from public.fh_shop_rules where revision=p_revision for update;
 if not found then raise exception '設定已更新，請重新讀取';end if;
 if jsonb_typeof(p_settings)<>'object' or not (p_settings ?& array(select jsonb_object_keys(old))) then raise exception '設定不完整';end if;
 for k,v in select * from jsonb_each(p_settings) loop
 if not old?k or jsonb_typeof(v)<>'number' or v::text !~ '^[0-9]+$' or (v::text)::numeric>10000 or (k='weekly_games' and (v::text)::int<1) then raise exception '設定值無效：%',k;end if;
 end loop;
 update public.fh_shop_rules set settings=p_settings,revision=revision+1;
 insert into public.fh_shop_rule_audit(actor,settings) values(auth.uid(),p_settings);
end$$;
create or replace function public.fh_shop_adjust(p_owner uuid,p_currency text,p_delta int,p_reason text,p_request uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 if p_currency not in('fc','season','team') or p_delta=0 or abs(p_delta::bigint)>1000000 or length(trim(coalesce(p_reason,''))) not between 3 and 200 or p_request is null then raise exception '調整資料無效';end if;
 if (p_currency='team' and not exists(select 1 from public.teams where id=p_owner)) or (p_currency<>'team' and not exists(select 1 from public.profiles where id=p_owner and event_bot_event_id is null)) then raise exception '對象無效';end if;
 perform public.fh_shop_lock(p_owner,p_currency);
 if exists(select 1 from public.fh_shop_ledger where owner_id=p_owner and currency=p_currency and source='admin:'||p_request) then return;end if;
 if public.fh_shop_balance(p_owner,p_currency)+p_delta<0 then raise exception '餘額不足';end if;
 insert into public.fh_shop_ledger(owner_id,currency,delta,source,reason,actor) values(p_owner,p_currency,p_delta,'admin:'||p_request,p_reason,auth.uid());
end$$;
create or replace function public.fh_shop_product_save(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare p public.fh_shop_products; rid uuid; sc text:=p_data->>'scope'; n text:=trim(p_data->>'name');begin
 if not public.is_owner() then raise exception '僅平台管理員';end if;
 if p_id is not null then
 select * into p from public.fh_shop_products where id=p_id for update;
 if not found then raise exception '商品不存在';end if;
 if p.scope<>sc then raise exception '商城分類建立後不可變更';end if;
 update public.fh_shop_products set name=n,description=coalesce(p_data->>'description',''),price=(p_data->>'price')::int,active=(p_data->>'active')::boolean,starts_at=(p_data->>'starts_at')::timestamptz,ends_at=(p_data->>'ends_at')::timestamptz,stock=(p_data->>'stock')::int,season_id=case when sc='season' then (p_data->>'season_id')::uuid end where id=p_id;
 if p.reward_id is not null then update public.fh_rewards set name=n where id=p.reward_id;end if;
 return p_id;
 end if;
 if sc<>'team' then
 insert into public.fh_rewards(name,kind,rarity,emblem,palette,effect,animation) values(n,p_data->>'kind',p_data->>'rarity',p_data->>'emblem',p_data->>'palette',p_data->>'effect',true) returning id into rid;
 end if;
 insert into public.fh_shop_products(reward_id,scope,name,description,price,active,starts_at,ends_at,stock,season_id,decoration) values(rid,sc,n,coalesce(p_data->>'description',''),(p_data->>'price')::int,coalesce((p_data->>'active')::boolean,true),(p_data->>'starts_at')::timestamptz,(p_data->>'ends_at')::timestamptz,(p_data->>'stock')::int,case when sc='season' then (p_data->>'season_id')::uuid end,case when sc='team' then p_data->>'decoration' end) returning id into p_id;
 return p_id;
end$$;
-- Stable IDs on rerun; cosmetics never modify battle stats.
do $$declare i int; rid uuid; pid uuid; names text[]:=array['晨曦電路','碧海星砂','紫晶脈衝','赤焰齒輪','翠玉流星','月光方舟','星河信標','金耀齒輪','霓虹翼陣','玫瑰幻幕','雷光之冠','午夜星環','冰河之門','日輪聖印','虹彩天幕','翠影守衛','焰心戰紋','銀河徽記','星火勇者','月輪行者','蒼穹之盾','晶曜傳說','極地星芒','暗影領航','琥珀城牆','冰晶堡壘','熔岩軍旗','翡翠星陣','深空堡壘','紫電要塞'];
 fx text[]:=array['spark','ice','lightning','fire','jade','lunar','cosmic','gold','neon','rosefire'];
 pal text[]:=array['gold','ocean','violet','ember','mint','violet','ocean','gold','violet','rose'];
 kinds text[]:=array['avatar','frame','character_fx','badge','background','title'];
begin
 for i in 1..30 loop
 pid:=('26990000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
 rid:=null;
 if i<=24 then
 rid:=('26990001-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
 insert into public.fh_rewards(id,name,kind,rarity,emblem,palette,effect,animation) values(rid,names[i],kinds[1+((i-1)%6)],case when i>18 then 'limited' when i>10 then 'epic' else 'rare' end,'star',pal[1+((i-1)%10)],fx[1+((i-1)%10)],true) on conflict(id) do nothing;
 end if;
 insert into public.fh_shop_products(id,reward_id,scope,name,description,price,decoration) values(pid,rid,case when i>24 then 'team' when i>16 then 'season' else 'fc' end,names[i],'原創像素外觀・不影響競技能力',case when i>16 then 30+(i%6)*10 else 150+i*25 end,case when i>24 then (array['gold','ice','flame','forest','shadow','violet'])[i-24] end) on conflict(id) do nothing;
 end loop;
end$$;
revoke all on function public.fh_shop_balance(uuid,text),public.fh_shop_lock(uuid,text),public.fh_shop_credit(uuid,text,int,text,text,int),public.fh_shop_available(public.fh_shop_products),public.fh_shop_claim(uuid),public.fh_shop_view(uuid),public.fh_shop_buy(uuid,uuid),public.fh_shop_team_equip(uuid,uuid),public.fh_shop_admin(),public.fh_shop_rule_save(jsonb,int),public.fh_shop_adjust(uuid,text,int,text,uuid),public.fh_shop_product_save(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fh_shop_view(uuid) to anon,authenticated;
grant execute on function public.fh_shop_claim(uuid),public.fh_shop_buy(uuid,uuid),public.fh_shop_team_equip(uuid,uuid),public.fh_shop_admin(),public.fh_shop_rule_save(jsonb,int),public.fh_shop_adjust(uuid,text,int,text,uuid),public.fh_shop_product_save(uuid,jsonb) to authenticated;
commit;
