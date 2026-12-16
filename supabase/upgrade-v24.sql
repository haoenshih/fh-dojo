-- FH V2.4: apply after V2.3. No existing team or tournament snapshots are deleted.
begin;
alter table public.teams add column tag text not null default '' check(char_length(trim(tag))<=12);
alter table public.teams add column recruiting boolean not null default true;
alter table public.team_requests add column updated_at timestamptz not null default now();
alter table public.team_requests drop constraint team_requests_status_check;
alter table public.team_requests add constraint team_requests_status_check check(status in ('pending','accepted','rejected','invited','left','removed','cancelled'));
grant update(tag,recruiting) on public.teams to authenticated;
-- Legacy V2.3 UI can still submit an application / approve a pending one, but it
-- cannot alter an invitation, active roster, or its own membership.
drop policy team_req_create on public.team_requests;
drop policy team_req_edit on public.team_requests;
revoke insert on public.team_requests from authenticated;
grant insert(team_id,player_id,status) on public.team_requests to authenticated;
create policy team_req_create on public.team_requests for insert to authenticated with check(
 player_id=auth.uid() and status='pending' and exists(select 1 from public.teams t where t.id=team_id and t.recruiting and t.owner_id<>auth.uid())
);
create policy team_req_edit on public.team_requests for update to authenticated
 using(status='pending' and exists(select 1 from public.teams t where t.id=team_id and t.owner_id=auth.uid() and t.owner_id<>player_id))
 with check(status in ('accepted','rejected') and exists(select 1 from public.teams t where t.id=team_id and t.owner_id=auth.uid() and t.owner_id<>player_id));

create table public.team_activity(
 id bigint generated always as identity primary key,
 team_id uuid not null references public.teams(id) on delete cascade,
 player_id uuid not null, actor_id uuid, old_status text,new_status text,
 at timestamptz not null default now()
);
create index fh_team_activity_recent on public.team_activity(team_id,at desc,id desc);
alter table public.team_activity enable row level security;
revoke all on public.team_activity from anon,authenticated;
grant select on public.team_activity to authenticated;
create policy fh_team_activity_read on public.team_activity for select to authenticated
 using(player_id=auth.uid() or exists(select 1 from public.teams t where t.id=team_id and t.owner_id=auth.uid()));
create function public.fh_team_membership_stamp() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then new.updated_at=now();elsif new.status is distinct from old.status then new.updated_at=now();end if;
 return new;
end $$;
create function public.fh_team_membership_audit() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then insert into public.team_activity(team_id,player_id,actor_id,new_status) values(new.team_id,new.player_id,auth.uid(),new.status);return new;
 elsif new.status is distinct from old.status then insert into public.team_activity(team_id,player_id,actor_id,old_status,new_status) values(new.team_id,new.player_id,auth.uid(),old.status,new.status);
 end if;return new;
end $$;
revoke execute on function public.fh_team_membership_stamp(),public.fh_team_membership_audit() from public,anon,authenticated;
create trigger fh_team_membership_stamp before insert or update on public.team_requests for each row execute function public.fh_team_membership_stamp();
create trigger fh_team_membership_audit after insert or update on public.team_requests for each row execute function public.fh_team_membership_audit();

-- A single state machine per team/player. Multiple teams are allowed, as in V2.3.
create function public.transition_team_member(p_team uuid,p_player uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare t public.teams; cur text; nxt text; captain boolean; self boolean;
begin
 if auth.uid() is null or p_team is null or p_player is null then raise exception '請登入並選擇戰隊與玩家';end if;
 select * into t from public.teams where id=p_team for update;
 if not found then raise exception '戰隊不存在';end if;
 if p_player=t.owner_id then raise exception '不能變更隊長的成員身分';end if;
 captain:=t.owner_id=auth.uid();self:=p_player=auth.uid();
 select status into cur from public.team_requests where team_id=p_team and player_id=p_player for update;
 case p_action
  when 'apply' then if not self or not t.recruiting or coalesce(cur,'') in ('pending','invited','accepted') then raise exception '目前無法申請加入';end if;nxt:='pending';
  when 'invite' then if not captain or coalesce(cur,'') in ('pending','invited','accepted') then raise exception '無法邀請此玩家';end if;nxt:='invited';
  when 'accept_invite' then if not self or cur is distinct from 'invited' then raise exception '無法接受邀請';end if;nxt:='accepted';
  when 'reject_invite' then if not self or cur is distinct from 'invited' then raise exception '無法拒絕邀請';end if;nxt:='rejected';
  when 'approve' then if not captain or cur is distinct from 'pending' then raise exception '無待審核申請或無權限';end if;nxt:='accepted';
  when 'reject' then if not captain or cur is distinct from 'pending' then raise exception '無待審核申請或無權限';end if;nxt:='rejected';
  when 'withdraw' then if not self or cur is distinct from 'pending' then raise exception '無法取消申請';end if;nxt:='cancelled';
  when 'revoke_invite' then if not captain or cur is distinct from 'invited' then raise exception '無法撤回邀請';end if;nxt:='cancelled';
  when 'leave' then if not self or cur is distinct from 'accepted' then raise exception '尚未加入戰隊';end if;nxt:='left';
  when 'remove' then if not captain or cur is distinct from 'accepted' then raise exception '無法移除成員';end if;nxt:='removed';
  else raise exception '無效的戰隊操作';
 end case;
 -- Existing rows remain for history and reapplication. The WHERE guards any race
 -- with legacy clients issuing an application or reviewing a pending row.
 insert into public.team_requests(team_id,player_id,status) values(p_team,p_player,nxt)
 on conflict(team_id,player_id) do update set status=excluded.status where team_requests.status is not distinct from cur;
 if not found then raise exception '狀態已變更，請重新整理';end if;
end $$;
revoke execute on function public.transition_team_member(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.transition_team_member(uuid,uuid,text) to authenticated;

-- Serialize new roster selection with team membership changes. Existing snapshots stay unchanged.
create or replace function public.register_team(p_event uuid,p_team uuid,p_members uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare e public.events;t public.teams; member_id uuid;
begin
 if auth.uid() is null then raise exception '請登入';end if;
 select * into e from public.events where id=p_event for update;
 if not found or e.status<>'open' or e.participant_mode<>'team' then raise exception '不是開放報名的團體賽';end if;
 select * into t from public.teams where id=p_team and owner_id=auth.uid() for share;
 if not found then raise exception '僅隊長可報名自己的戰隊';end if;
 if p_members is null or cardinality(p_members)<>e.team_size or not auth.uid()=any(p_members) or (select count(distinct x) from unnest(p_members) x)<>e.team_size then raise exception '名單必須含隊長且人數正確、不重複';end if;
 if (select count(*) from public.entries where event_id=p_event)>=e.capacity then raise exception '已額滿';end if;
 foreach member_id in array p_members loop
  if member_id<>auth.uid() and not exists(select 1 from public.team_requests where team_id=p_team and player_id=member_id and status='accepted') then raise exception '僅可選擇已加入戰隊的成員';end if;
  if e.premium_only and not exists(select 1 from public.memberships where player_id=member_id and premium_until>now()) then raise exception '所有參賽成員必須是有效付費會員';end if;
  if exists(select 1 from public.event_team_members where event_id=p_event and player_id=member_id) then raise exception '有成員已參加其他隊伍';end if;
 end loop;
 insert into public.entries(event_id,player_id) values(p_event,auth.uid());
 insert into public.event_teams values(p_event,auth.uid(),p_team,t.name);
 insert into public.event_team_members select p_event,auth.uid(),x from unnest(p_members) x;
end$$;
commit;
