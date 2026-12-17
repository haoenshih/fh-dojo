-- V2.34.1: make public dojo art readable and validate newly saved object references.
-- Keep all existing dojo profiles, members, results and stored images.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('fh-dojo-art','fh-dojo-art',true,5242880,array['image/png','image/jpeg','image/webp'])
on conflict(id) do update set public=true,
 file_size_limit=greatest(coalesce(storage.buckets.file_size_limit,5242880),5242880),
 allowed_mime_types=array(select distinct unnest(coalesce(storage.buckets.allowed_mime_types,array[]::text[])||array['image/png','image/jpeg','image/webp']));
drop policy if exists fh28_upload on storage.objects;
create policy fh28_upload on storage.objects for insert to authenticated with check(bucket_id='fh-dojo-art' and
 case when name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' then public.can_manage(split_part(objects.name,'/',1)::uuid) and exists(select 1 from public.stores s where s.id=split_part(objects.name,'/',1)::uuid and s.active is true)
 when name ~ '^badges/[0-9a-f-]{36}\.(png|jpg|webp)$' then public.is_owner() else false end);
create or replace function public.fh_dojo_save_profile(p_store uuid,p_desc text,p_logo text,p_cover text) returns void language plpgsql security definer set search_path='' as $$
declare old_logo text;old_cover text;
begin
 if auth.uid() is null or not public.can_manage(p_store) then raise exception '僅本道館管理員';end if;
 -- Serialize profile writes without changing existing store data.
 perform 1 from public.stores where id=p_store and active is true for update;
 if not found then raise exception '道館已移除';end if;
 if p_desc is null or char_length(p_desc)>1000 or (p_logo is not null and p_logo !~ ('^'||p_store::text||'/[0-9a-f-]{36}\.(png|jpg|webp)$')) or (p_cover is not null and p_cover !~ ('^'||p_store::text||'/[0-9a-f-]{36}\.(png|jpg|webp)$')) then raise exception '道館資料或圖片路徑無效';end if;
 select logo_path,cover_path into old_logo,old_cover from public.fh_dojo_profiles where store_id=p_store;
 if p_logo is not null and p_logo is distinct from old_logo and not exists(select 1 from storage.objects where bucket_id='fh-dojo-art' and name=p_logo) then raise exception '道館標誌尚未完成上傳，請重新選擇圖片';end if;
 if p_cover is not null and p_cover is distinct from old_cover and not exists(select 1 from storage.objects where bucket_id='fh-dojo-art' and name=p_cover) then raise exception '道館封面尚未完成上傳，請重新選擇圖片';end if;
 insert into public.fh_dojo_profiles values(p_store,p_desc,p_logo,p_cover,now()) on conflict(store_id) do update set description=excluded.description,logo_path=excluded.logo_path,cover_path=excluded.cover_path,updated_at=now();
end$$;
revoke all on function public.fh_dojo_save_profile(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.fh_dojo_save_profile(uuid,text,text,text) to authenticated;
-- Lightweight independent read-back, only the authorised management portal.
create or replace function public.fh_dojo_art_status(p_store uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.can_manage(p_store) then raise exception '無權管理道館圖片';end if;
 return (select jsonb_build_object('id',s.id,'description',coalesce(p.description,''),'logo_path',p.logo_path,'cover_path',p.cover_path,
 'bucket_public',coalesce((select b.public from storage.buckets b where b.id='fh-dojo-art'),false),
 'logo_exists',p.logo_path is not null and exists(select 1 from storage.objects o where o.bucket_id='fh-dojo-art' and o.name=p.logo_path),
 'cover_exists',p.cover_path is not null and exists(select 1 from storage.objects o where o.bucket_id='fh-dojo-art' and o.name=p.cover_path))
 from public.stores s left join public.fh_dojo_profiles p on p.store_id=s.id where s.id=p_store);
end$$;
revoke all on function public.fh_dojo_art_status(uuid) from public,anon,authenticated;
grant execute on function public.fh_dojo_art_status(uuid) to authenticated;
commit;
