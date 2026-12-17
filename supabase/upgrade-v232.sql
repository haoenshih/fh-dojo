-- V2.32 Optional referee-confirmed match results, with an immutable decision history.
begin;
alter table public.events add column if not exists score_confirmation boolean not null default false;
create table if not exists public.fh_score_reviews(
 match_id uuid primary key references public.matches(id) on delete cascade,
 revision int not null check(revision>0),score_a int not null,score_b int not null,
 state text not null check(state in('awaiting','disputed','finalized')),
 confirmed_a boolean not null default false,confirmed_b boolean not null default false,
 reason text not null default '',updated_at timestamptz not null default now()
);
create table if not exists public.fh_score_review_audit(
 id bigint generated always as identity primary key,match_id uuid not null references public.matches(id) on delete cascade,
 actor uuid references public.profiles(id) on delete set null,action text not null check(action in('propose','revise','confirm','dispute','finalize','override')),
 revision int not null,score_a int not null,score_b int not null,reason text not null default '',created_at timestamptz not null default now()
);
create index if not exists fh_score_review_audit_match on public.fh_score_review_audit(match_id,id);
alter table public.fh_score_reviews enable row level security;
alter table public.fh_score_review_audit enable row level security;
revoke all on public.fh_score_reviews,public.fh_score_review_audit from public,anon,authenticated;
create or replace function public.fh_review_supported(e public.events) returns boolean language sql immutable set search_path='' as $$
 select e.participant_mode in('individual','team') and not(e.sport='PLAKORO寶可骰' and e.participant_mode='individual' and e.score_rule='bo1' and e.target_score=1)
$$;
create or replace function public.fh_review_mode_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.score_confirmation and not public.fh_review_supported(new) then raise exception '此賽制沿用原多人／正式寶可骰裁判流程';end if;
 if TG_OP='UPDATE' and new.score_confirmation is distinct from old.score_confirmation and (old.status<>'open' or new.status<>'open') then raise exception '開賽後不得變更賽果確認模式';end if;
 return new;
end$$;
drop trigger if exists fh_review_mode_guard on public.events;
create trigger fh_review_mode_guard before insert or update on public.events for each row execute function public.fh_review_mode_guard();
create or replace function public.fh_review_mode(p_event uuid,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;begin
 select * into e from public.events where id=p_event for update;
 if not found or auth.uid() is null or not public.can_manage(e.store_id) or e.status<>'open' or p_enabled is null then raise exception '僅本館管理員可在開賽前設定';end if;
 update public.events set score_confirmation=p_enabled where id=e.id;
end$$;
-- Keep the existing score/advancement functions authoritative; reject bypass at the row boundary.
create or replace function public.fh_review_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare e public.events;r public.fh_score_reviews;begin
 if old.status<>'pending' then return new;end if;
 select * into e from public.events where id=new.event_id;
 if not e.score_confirmation or new.b is null then return new;end if;
 select * into r from public.fh_score_reviews where match_id=new.id;
 if new.status='done' then
  if new.forfeit_by is not null and r.match_id is null then return new;end if;
  if r.match_id is null or r.state<>'finalized' or new.forfeit_by is not null or (new.score_a,new.score_b) is distinct from (r.score_a,r.score_b) then raise exception '請先完成比分確認或裁判判決';end if;
 elsif r.match_id is not null and (new.score_a,new.score_b) is distinct from (old.score_a,old.score_b) then raise exception '已送確認，請至裁判審查修正比分';end if;
 return new;
end$$;
drop trigger if exists fh_review_guard on public.matches;
create trigger fh_review_guard before update on public.matches for each row execute function public.fh_review_guard();
create or replace function public.fh_review_staff_ok(e public.events,m public.matches) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.can_score(e.store_id) and auth.uid() not in(m.a,m.b) and not exists(select 1 from public.event_team_members x where x.event_id=e.id and x.captain_id in(m.a,m.b) and x.player_id=auth.uid())
$$;
create or replace function public.fh_review_log(r public.fh_score_reviews,p_action text,p_reason text) returns void language sql security definer set search_path='' as $$
 insert into public.fh_score_review_audit(match_id,actor,action,revision,score_a,score_b,reason) values(r.match_id,auth.uid(),p_action,r.revision,r.score_a,r.score_b,p_reason)
$$;
create or replace function public.fh_review_propose(p_match uuid,p_a int,p_b int,p_revision int,p_reason text default '') returns int language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;r public.fh_score_reviews;why text:=btrim(coalesce(p_reason,''));begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;select * into m from public.matches where id=p_match for update;
 if not found or not e.score_confirmation or not public.fh_review_staff_ok(e,m) or e.status<>'running' or m.status<>'pending' or m.b is null then raise exception '此場次無法送出確認';end if;
 if p_a is null or p_b is null or p_a<0 or p_b<0 or p_a=p_b or greatest(p_a,p_b)>1000000000 then raise exception '分數無效或平手';end if;
 if e.score_rule='points' and (greatest(p_a,p_b)<e.target_score or least(p_a,p_b)>=e.target_score or greatest(p_a,p_b)>e.target_score+3) then raise exception '比分不符合勝分規則';end if;
 if e.score_rule in('bo1','bo3','bo5') and (greatest(p_a,p_b)<>e.target_score or least(p_a,p_b)>=e.target_score) then raise exception '勝局數不符合 BO 賽制';end if;
 if exists(select 1 from public.matches where event_id=m.event_id and station=m.station and status='pending' and (round,position)<(m.round,m.position)) then raise exception '此場地仍有更早的比賽';end if;
 select * into r from public.fh_score_reviews where match_id=m.id;
 if p_revision is distinct from coalesce(r.revision,0) then raise exception '版本已更新，請重新整理';end if;
 if length(why)>500 or (p_revision>0 and why='') then raise exception '重新提案須填寫原因（1–500 字）';end if;
 insert into public.fh_score_reviews(match_id,revision,score_a,score_b,state,reason) values(m.id,p_revision+1,p_a,p_b,'awaiting',why)
 on conflict(match_id) do update set revision=excluded.revision,score_a=excluded.score_a,score_b=excluded.score_b,state='awaiting',confirmed_a=false,confirmed_b=false,reason=excluded.reason,updated_at=now() returning * into r;
 perform public.fh_review_log(r,case when p_revision=0 then 'propose' else 'revise' end,why);
 perform public.fh_notice_entry(e.id,m.a,'result','比分待確認',e.name||' · 請至個人／賽果確認查看第 '||m.round||' 輪比分。','review:'||m.id||':'||r.revision);
 perform public.fh_notice_entry(e.id,m.b,'result','比分待確認',e.name||' · 請至個人／賽果確認查看第 '||m.round||' 輪比分。','review:'||m.id||':'||r.revision);
 return r.revision;
end$$;
create or replace function public.fh_review_respond(p_match uuid,p_revision int,p_action text,p_reason text default '') returns void language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;r public.fh_score_reviews;u uuid:=auth.uid();why text:=btrim(coalesce(p_reason,''));begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;select * into m from public.matches where id=p_match for update;
 select * into r from public.fh_score_reviews where match_id=p_match;
 if not found or u is null or u not in(m.a,m.b) or m.b is null or e.status<>'running' or m.status<>'pending' or r.revision is distinct from p_revision or r.state<>'awaiting' then raise exception '無權限或比分已更新／處理中';end if;
 if p_action='confirm' then
  why:='';
  if (u=m.a and r.confirmed_a) or (u=m.b and r.confirmed_b) then raise exception '已確認';end if;
  update public.fh_score_reviews set confirmed_a=confirmed_a or u=m.a,confirmed_b=confirmed_b or u=m.b,updated_at=now() where match_id=p_match returning * into r;
 elsif p_action='dispute' and length(why) between 1 and 500 then
  update public.fh_score_reviews set state='disputed',reason=why,updated_at=now() where match_id=p_match returning * into r;
 else raise exception '無效操作或缺少異議原因';end if;
 perform public.fh_review_log(r,p_action,why);
end$$;
create or replace function public.fh_review_finalize(p_match uuid,p_revision int,p_override boolean,p_reason text default '') returns void language plpgsql security definer set search_path='' as $$
declare m public.matches;e public.events;r public.fh_score_reviews;why text:=btrim(coalesce(p_reason,''));begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id for update;select * into m from public.matches where id=p_match for update;
 select * into r from public.fh_score_reviews where match_id=p_match;
 if not found or not public.fh_review_staff_ok(e,m) or e.status<>'running' or m.status<>'pending' or r.revision is distinct from p_revision or r.state='finalized' then raise exception '無權限或比分已更新／結束';end if;
 if p_override is true then if length(why) not between 1 and 500 then raise exception '裁判判決須填寫原因';end if;
 elsif p_override is false then if r.state<>'awaiting' or not(r.confirmed_a and r.confirmed_b) then raise exception '尚未獲得雙方確認';end if;why:='';
 else raise exception '未知操作';end if;
 update public.fh_score_reviews set state='finalized',reason=why,updated_at=now() where match_id=p_match returning * into r;
 perform public.submit_score(p_match,r.score_a,r.score_b);
 perform public.fh_review_log(r,case when p_override then 'override' else 'finalize' end,why);
end$$;
create or replace function public.fh_review_list(p_store uuid default null,p_offset int default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();begin
 if u is null or (p_store is not null and not public.can_score(p_store)) then raise exception '無審查權限';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception '無效頁碼';end if;
 return (with allowed as (
 select r.*,m.event_id,m.round,m.position,m.station,m.a,m.b,e.name event_name,e.score_rule,e.target_score,e.score_direction,pa.display_name name_a,pb.display_name name_b,
 case when u=m.a then 'a' when u=m.b then 'b' else null end side,
 public.fh_review_staff_ok(e,m) may_judge
 from public.fh_score_reviews r join public.matches m on m.id=r.match_id join public.events e on e.id=m.event_id join public.profiles pa on pa.id=m.a join public.profiles pb on pb.id=m.b
 where (p_store is null and u in(m.a,m.b)) or (p_store is not null and e.store_id=p_store)
 ), page as(select * from allowed order by (state='finalized'),(state='disputed') desc,updated_at desc,match_id limit 30 offset p_offset)
 select jsonb_build_object('total',(select count(*) from allowed),'rows',coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('audit',(select coalesce(jsonb_agg(jsonb_build_object('action',q.action,'revision',q.revision,'score_a',q.score_a,'score_b',q.score_b,'reason',q.reason,'created_at',q.created_at,'actor',coalesce(a.display_name,'已移除使用者')) order by q.id desc),'[]') from (select * from public.fh_score_review_audit where match_id=p.match_id order by id desc limit 50) q left join public.profiles a on a.id=q.actor)) order by (p.state='finalized'),(p.state='disputed') desc,p.updated_at desc,p.match_id) from page p),'[]')));
end$$;
create or replace function public.fh_review_status(p_match uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m public.matches;e public.events;begin
 select * into m from public.matches where id=p_match;if not found then raise exception '場次不存在';end if;
 select * into e from public.events where id=m.event_id;
 if auth.uid() is null or not public.can_score(e.store_id) then raise exception '無審查權限';end if;
 return (select to_jsonb(r) from public.fh_score_reviews r where match_id=p_match);
end$$;
revoke all on function public.fh_review_status(uuid) from public,anon,authenticated;
grant execute on function public.fh_review_status(uuid) to authenticated;
revoke all on function public.fh_review_supported(public.events),public.fh_review_mode_guard(),public.fh_review_guard(),public.fh_review_staff_ok(public.events,public.matches),public.fh_review_log(public.fh_score_reviews,text,text),public.fh_review_mode(uuid,boolean),public.fh_review_propose(uuid,int,int,int,text),public.fh_review_respond(uuid,int,text,text),public.fh_review_finalize(uuid,int,boolean,text),public.fh_review_list(uuid,int) from public,anon,authenticated;
grant execute on function public.fh_review_mode(uuid,boolean),public.fh_review_propose(uuid,int,int,int,text),public.fh_review_respond(uuid,int,text,text),public.fh_review_finalize(uuid,int,boolean,text),public.fh_review_list(uuid,int) to authenticated;
commit;
