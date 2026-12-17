-- FH V2.7: private saved team configurations. Existing event/catalog rows unchanged.
begin;
create table if not exists public.duel_lineups (
 id uuid primary key default gen_random_uuid(),
 player_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 name text not null check(name=btrim(name) and char_length(name) between 1 and 60),
 slots jsonb not null,
 starter integer not null check(starter between 0 and 2),
 revision integer not null default 1,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(player_id,name)
);
create index if not exists duel_lineups_player_updated on public.duel_lineups(player_id,updated_at desc,id);
create or replace function public.duel_validate_lineup() returns trigger
language plpgsql security definer set search_path='' as $$
declare item jsonb; sid jsonb; ch public.duel_characters%rowtype;
 ids uuid[]:='{}'; keys text[]:='{}'; selected text[]; k text; cleaned jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or new.player_id<>auth.uid() then raise exception '只能管理自己的編隊'; end if;
 if tg_op='UPDATE' and new.player_id<>old.player_id then raise exception '不能轉移編隊'; end if;
 if jsonb_typeof(new.slots) is distinct from 'array' then raise exception '編隊格式錯誤'; end if;
 if jsonb_array_length(new.slots)<>3 then raise exception '必須選擇三隻角色'; end if;
 if new.starter is null or new.starter not between 0 and 2 then raise exception '必須指定初始上場角色'; end if;
 -- Acquire shared row locks in fixed order so catalogs cannot change during validation.
 for item in select value from jsonb_array_elements(new.slots) loop
  if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'character_id') is distinct from 'string' or (item->>'character_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception '角色識別碼無效'; end if;
  if (item->>'character_id')::uuid=any(ids) then raise exception '不可重複選角'; end if;
  ids:=array_append(ids,(item->>'character_id')::uuid);
 end loop;
 perform id from public.duel_characters where id=any(ids) order by id for share;
 for item in select value from jsonb_array_elements(new.slots) loop
  select * into ch from public.duel_characters where id=(item->>'character_id')::uuid and status='active';
  if not found then raise exception '角色不存在或目前不開放使用'; end if;
  k:=lower(regexp_replace(normalize(ch.name,NFKC),'[[:space:]]+','','g'));
  if k=any(keys) then raise exception '同名角色不可同隊'; end if;
  keys:=array_append(keys,k);
  if jsonb_typeof(item->'character_revision') is distinct from 'number' or (item->>'character_revision') !~ '^[0-9]+$' or (item->>'character_revision')::numeric<>ch.revision then raise exception '角色已更新，請重新確認招式'; end if;
  if jsonb_typeof(item->'skill_ids') is distinct from 'array' then raise exception '技能格式錯誤'; end if;
  if jsonb_array_length(item->'skill_ids')<>4 then raise exception '每隻角色必須選擇四項招式'; end if;
  selected:='{}';
  for sid in select value from jsonb_array_elements(item->'skill_ids') loop
   if jsonb_typeof(sid) is distinct from 'string' or (sid#>>'{}')=any(selected) then raise exception '招式不可重複'; end if;
   if not exists(select 1 from jsonb_array_elements(ch.skills) s where s->>'id'=sid#>>'{}') then raise exception '招式不屬於所選角色'; end if;
   selected:=array_append(selected,sid#>>'{}');
  end loop;
  cleaned:=cleaned||jsonb_build_array(jsonb_build_object('character_id',ch.id,'character_revision',ch.revision,'character_name',ch.name,'character_code',ch.code,'skill_ids',to_jsonb(selected)));
 end loop;
 new.slots:=cleaned;
 if tg_op='UPDATE' then new.revision:=old.revision+1;else new.revision:=1;end if;
 new.updated_at:=now();
 return new;
end $$;
drop trigger if exists duel_lineup_validate on public.duel_lineups;
create trigger duel_lineup_validate before insert or update on public.duel_lineups for each row execute function public.duel_validate_lineup();
revoke all on function public.duel_validate_lineup() from public,anon,authenticated;
alter table public.duel_lineups enable row level security;
revoke all on public.duel_lineups from anon,authenticated;
grant select,delete on public.duel_lineups to authenticated;
grant insert(name,slots,starter),update(name,slots,starter) on public.duel_lineups to authenticated;
drop policy if exists duel_lineup_self on public.duel_lineups;
create policy duel_lineup_self on public.duel_lineups for all to authenticated using(player_id=auth.uid()) with check(player_id=auth.uid());
commit;
