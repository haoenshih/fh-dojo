-- FH V2.6: independent physical duel catalog; no changes to existing tournaments.
begin;
create table if not exists public.duel_characters (
 id uuid primary key default gen_random_uuid(),
 code text not null unique check(code ~ '^[A-Z0-9_-]{1,32}$'),
 name text not null check(char_length(btrim(name)) between 1 and 80 and name=btrim(name)),
 name_key text generated always as (lower(btrim(name))) stored,
 edition text not null default '' check(char_length(edition)<=80),
 max_hp integer not null check(max_hp between 1 and 1000000),
 description text not null default '' check(char_length(description)<=2000),
 status text not null default 'draft' check(status in ('draft','active','disabled','banned')),
 image_path text check(image_path ~ '^[0-9a-f-]{36}\.(png|jpg|webp)$'),
 skills jsonb not null default '[]'::jsonb,
 revision integer not null default 1,
 updated_at timestamptz not null default now()
);
create index if not exists duel_characters_name_key on public.duel_characters(name_key);
create or replace function public.duel_validate_character() returns trigger language plpgsql set search_path='' as $$
declare s jsonb; e jsonb; section_name text; ids text[] := '{}'; 
begin
 if jsonb_typeof(new.skills) is distinct from 'array' then raise exception '招式必須是陣列'; end if;
 if jsonb_array_length(new.skills)>10 or (new.status in ('active','banned') and jsonb_array_length(new.skills)<7) then raise exception '公開角色必須有 7～10 個招式，草稿最多 10 個'; end if;
 for s in select value from jsonb_array_elements(new.skills) loop
  if jsonb_typeof(s) is distinct from 'object' or jsonb_typeof(s->'id') is distinct from 'string' or (s->>'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or s->>'id'=any(ids) then raise exception '招式識別碼無效或重複'; end if;
  ids:=array_append(ids,s->>'id');
  if jsonb_typeof(s->'name') is distinct from 'string' or char_length(btrim(s->>'name')) not between 1 and 80 then raise exception '請輸入招式名稱'; end if;
  if jsonb_typeof(s->'damage') is distinct from 'number' or (s->>'damage') !~ '^[0-9]{1,7}$' or (s->>'damage')::numeric>1000000 then raise exception '招式傷害須為非負整數'; end if;
  if jsonb_typeof(s->'description') is distinct from 'string' or char_length(s->>'description')>1000 or jsonb_typeof(s->'dice_condition') is distinct from 'string' or char_length(s->>'dice_condition')>500 then raise exception '招式說明或骰子條件不合法'; end if;
  foreach section_name in array array['base_effects','extra_effects'] loop
   if jsonb_typeof(s->section_name) is distinct from 'array' then raise exception '效果格式錯誤'; end if;
   if jsonb_array_length(s->section_name)>10 then raise exception '每類效果最多 10 項'; end if;
   for e in select value from jsonb_array_elements(s->section_name) loop
    if jsonb_typeof(e) is distinct from 'object' or coalesce(e->>'type','') not in ('damage','heal','shield','reduce','lock_skill','lock_swap','skip_turn','ongoing_damage','ongoing_heal','reflect','force_swap','reset_cooldown','extend_cooldown','custom') or coalesce(e->>'target','') not in ('self','opponent','own_reserve','opponent_reserve','own_team','opponent_team') then raise exception '效果類型或目標無效'; end if;
    if jsonb_typeof(e->'amount') is distinct from 'number' or (e->>'amount') !~ '^[0-9]{1,7}$' or (e->>'amount')::numeric>1000000 or jsonb_typeof(e->'duration') is distinct from 'number' or (e->>'duration') !~ '^[0-9]{1,2}$' or (e->>'duration')::numeric>99 then raise exception '效果數值或回合錯誤'; end if;
    if jsonb_typeof(e->'condition') is distinct from 'string' or char_length(e->>'condition')>1000 then raise exception '效果條件無效'; end if;
   end loop;
  end loop;
  if jsonb_array_length(s->'extra_effects')>0 and btrim(s->>'dice_condition')='' then raise exception '追加效果需設定實體骰子判定條件'; end if;
 end loop;
 if tg_op='UPDATE' then new.revision:=old.revision+1; else new.revision:=1; end if;
 new.updated_at:=now();
 return new;
end $$;
drop trigger if exists duel_character_validate on public.duel_characters;
create trigger duel_character_validate before insert or update on public.duel_characters for each row execute function public.duel_validate_character();
alter table public.duel_characters enable row level security;
revoke all on public.duel_characters from anon,authenticated;
grant select on public.duel_characters to anon,authenticated;
grant insert(code,name,edition,max_hp,description,status,image_path,skills),update(code,name,edition,max_hp,description,status,image_path,skills) on public.duel_characters to authenticated;
drop policy if exists duel_public_read on public.duel_characters;
create policy duel_public_read on public.duel_characters for select to anon,authenticated using(status in ('active','banned') or public.is_owner());
drop policy if exists duel_owner_insert on public.duel_characters;
create policy duel_owner_insert on public.duel_characters for insert to authenticated with check(public.is_owner());
drop policy if exists duel_owner_update on public.duel_characters;
create policy duel_owner_update on public.duel_characters for update to authenticated using(public.is_owner()) with check(public.is_owner());
-- Public card artwork only; never upload personal or confidential files.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('fh-duel-art','fh-duel-art',true,5242880,array['image/png','image/jpeg','image/webp'])
on conflict(id) do nothing;
drop policy if exists duel_art_owner_upload on storage.objects;
create policy duel_art_owner_upload on storage.objects for insert to authenticated with check(bucket_id='fh-duel-art' and public.is_owner() and name ~ '^[0-9a-f-]{36}\.(png|jpg|webp)$');
commit;
