import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';import {emptySkill} from '../lib/duel-catalog.mjs';
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;grant insert,select on storage.objects to authenticated,anon;`);
for(const f of ['schema.sql','upgrade-v2.sql','upgrade-v22.sql','upgrade-v23.sql','upgrade-v24.sql','upgrade-v26.sql'])await db.exec(fs.readFileSync(new URL('../supabase/'+f,import.meta.url),'utf8'));
const [o,a,b]=Array.from({length:3},(_,i)=>'00000000-0000-0000-0000-0000000000'+String(i+1).padStart(2,'0'));
await db.exec(`insert into auth.users values ('${o}','{}'),('${a}','{}'),('${b}','{}');insert into public.staff(user_id,role,store_id) values('${o}','owner',null);`);
const as=async id=>db.exec(`reset role;select set_config('request.jwt.claim.sub','${id||''}',false);set role ${id?'authenticated':'anon'};`);
const run=(sql,p=[])=>db.query(sql,p);
await as(o);const chars=[];
for(const [code,name,status] of [['A','角色 A','active'],['A2','角色 Ａ','active'],['B','角色 B','active'],['C','角色 C','active'],['D','角色 D','banned'],['E','角色 E','draft']]){const skills=Array.from({length:7},(_,i)=>({...emptySkill(),name:'技能'+i}));chars.push((await run('insert into public.duel_characters(code,name,max_hp,status,skills) values($1,$2,100,$3,$4::jsonb) returning *',[code,name,status,JSON.stringify(skills)])).rows[0])}
await db.exec('reset role');const sql=fs.readFileSync(new URL('../supabase/upgrade-v27.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);
const slot=c=>({character_id:c.id,character_revision:c.revision,skill_ids:c.skills.slice(0,4).map(s=>s.id)});
const valid=[chars[0],chars[2],chars[3]].map(slot);
const add=(name,slots=valid,starter=0)=>run('insert into public.duel_lineups(name,slots,starter) values($1,$2::jsonb,$3) returning *',[name,JSON.stringify(slots),starter]);
await as(a);const saved=(await add('常用',valid,2)).rows[0];assert.equal(saved.player_id,a);assert.equal(saved.starter,2);assert.equal(saved.slots[0].character_name,'角色 A');
await assert.rejects(add('不滿三隻',valid.slice(0,2)));await assert.rejects(add('同名',[slot(chars[0]),slot(chars[1]),valid[2]]),/同名/);await assert.rejects(add('重複',[valid[0],valid[0],valid[2]]));await assert.rejects(add('禁用',[valid[0],valid[1],slot(chars[4])]));await assert.rejects(add('草稿',[valid[0],valid[1],slot(chars[5])]));
let bad=structuredClone(valid);bad[0].skill_ids[0]=bad[1].skill_ids[0];await assert.rejects(add('借招',bad),/不屬於/);bad=structuredClone(valid);bad[0].skill_ids[0]=bad[0].skill_ids[1];await assert.rejects(add('重複招',bad));bad=structuredClone(valid);bad[0].skill_ids.pop();await assert.rejects(add('三招',bad));await assert.rejects(add('無效先發',valid,3));await assert.rejects(add('常用'));
await assert.rejects(run('insert into public.duel_lineups(player_id,name,slots,starter) values($1,$2,$3::jsonb,0)',[b,'偽造',JSON.stringify(valid)]));
for(const uid of [b,o]){await as(uid);assert.equal((await run('select * from public.duel_lineups')).rows.length,0);assert.equal((await run("update public.duel_lineups set name='竄改' where id=$1 returning id",[saved.id])).rows.length,0);assert.equal((await run('delete from public.duel_lineups where id=$1 returning id',[saved.id])).rows.length,0)}
await as(b);const mirror=(await add('對手可同名',valid)).rows[0];assert.equal(mirror.player_id,b);
await as(null);await assert.rejects(run('select * from public.duel_lineups'));await assert.rejects(add('匿名'));
await as(o);await run('update public.duel_characters set max_hp=120 where id=$1',[chars[0].id]);
await as(a);assert.equal((await run('select count(*)::int n from public.duel_lineups')).rows[0].n,1);await assert.rejects(add('過期',valid),/更新/);
const refreshed=structuredClone(valid);refreshed[0].character_revision=2;
const updated=(await run('update public.duel_lineups set slots=$1::jsonb where id=$2 and revision=1 returning revision',[JSON.stringify(refreshed),saved.id])).rows[0];assert.equal(updated.revision,2);
assert.equal((await run("update public.duel_lineups set name='覆蓋' where id=$1 and revision=1 returning id",[saved.id])).rows.length,0);
await as(o);await run("update public.duel_characters set status='disabled' where id=$1",[chars[2].id]);await as(a);await assert.rejects(add('停用',refreshed));assert.equal((await run('select count(*)::int n from public.duel_lineups')).rows[0].n,1);await run('delete from public.duel_lineups where id=$1',[saved.id]);assert.equal((await run('select * from public.duel_lineups')).rows.length,0);await as(b);assert.equal((await run('select * from public.duel_lineups')).rows.length,1);await db.exec('reset role');assert.equal((await run('select count(*)::int n from public.duel_characters')).rows[0].n,6);
console.log('V2.7 資料庫：三角色四招、同名限制、跨角色招式拒絕、對手同名允許、私有編隊、先發、版本衝突、角色停用與舊資料保留通過');await db.close();
