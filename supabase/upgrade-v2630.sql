-- V2.63.0: first-round byes, all actual competitors exactly once.
begin;
create or replace function public.fh_first_knockout_pairs(ids uuid[],g text) returns jsonb
language plpgsql immutable set search_path='' as $$
declare n int:=cardinality(ids);size int:=2; ranks int[]:=array[1,2]; expanded int[]; slots uuid[]:='{}'; r int; cursor_pos int:=1;i int; result jsonb:='[]';
begin
 if n is null or n<2 or n>256 then raise exception '參賽人數無效';end if;
 while size<n loop
  size:=size*2;expanded:='{}';
  foreach r in array ranks loop expanded:=expanded||array[r,size+1-r];end loop;
  ranks:=expanded;
 end loop;
 foreach r in array ranks loop
  if r<=n then slots:=array_append(slots,ids[cursor_pos]);cursor_pos:=cursor_pos+1;
  else slots:=array_append(slots,null::uuid);end if;
 end loop;
 for i in 1..size by 2 loop
  result:=result||jsonb_build_array(jsonb_build_object('a',coalesce(slots[i],slots[i+1]),'b',case when slots[i] is null then null else slots[i+1] end,'group',g));
 end loop;
 return result;
end$$;
revoke all on function public.fh_first_knockout_pairs(uuid[],text) from public,anon,authenticated;
create or replace function public.add_round(p_event uuid,p_round int,p_pairs jsonb) returns void language plpgsql security definer set search_path='' as $$
declare e public.events; x jsonb; a_id uuid; b_id uuid; used uuid[]:='{}'; pos int:=0;n int;size int:=2;
begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'running' or e.participant_mode='multi' then raise exception '無權限或狀態不符';end if;
 if exists(select 1 from public.matches where event_id=p_event and status='pending') or p_round<>(select coalesce(max(round),0)+1 from public.matches where event_id=p_event) then raise exception '輪次已變更，請重新整理';end if;
 if jsonb_array_length(p_pairs)<1 or jsonb_array_length(p_pairs)>e.capacity then raise exception '無效配對';end if;
 if p_round=1 and e.format in ('single','double') then
  select count(*) into n from public.entries where event_id=p_event and seed>0;
  while size<n loop size:=size*2;end loop;
  if n<>size and (n<2 or jsonb_array_length(p_pairs)<>size/2 or (select count(*) from jsonb_array_elements(p_pairs) v where v->>'b' is null)<>size-n) then raise exception '首輪須一次安排所有輪空，請重新整理新版籤表';end if;
 end if;
 for x in select * from jsonb_array_elements(p_pairs) loop
  a_id=(x->>'a')::uuid;b_id=(x->>'b')::uuid;
  if a_id is null or a_id=any(used) or b_id=any(used) or a_id=b_id or not exists(select 1 from public.entries where event_id=p_event and player_id=a_id and seed>0) or (b_id is not null and not exists(select 1 from public.entries where event_id=p_event and player_id=b_id and seed>0)) then raise exception '選手重複或不存在';end if;
  used=array_append(used,a_id);if b_id is not null then used=array_append(used,b_id);end if;
  pos=pos+1;
  insert into public.matches(event_id,round,position,station,group_name,a,b,winner,status,finished_at) values(p_event,p_round,pos,1+(pos-1)%e.stations,coalesce(x->>'group',''),a_id,b_id,case when b_id is null then a_id end,case when b_id is null then 'done' else 'pending' end,case when b_id is null then now() end);
 end loop;
end$$;
create or replace function public.fh_start_draw(p_event uuid,p_expected int) returns void
language plpgsql security definer set search_path='' as $$
declare e public.events; d public.fh_event_draws; p jsonb;begin
 select * into e from public.events where id=p_event for update;
 if not found or not public.can_manage(e.store_id) or e.status<>'open' or e.format<>'single' or e.participant_mode='multi' then raise exception '無權限或已開賽';end if;
 select * into d from public.fh_event_draws where event_id=p_event;
 if not found or d.revision is distinct from p_expected then raise exception '請先公開最新籤表';end if;
 perform public.fh_validate_draw(p_event,d.slots,d.seeds);
 if exists(select 1 from public.matches where event_id=p_event) then raise exception '賽事已有對戰';end if;
 update public.entries set seed=0 where event_id=p_event;
 update public.entries x set seed=s.n from unnest(d.slots) with ordinality as s(id,n) where x.event_id=p_event and x.player_id=s.id;
 update public.events set status='running' where id=p_event;
 p:=public.fh_first_knockout_pairs(d.slots,'淘汰賽');
 perform public.add_round(p_event,1,p);
end$$;
commit;
