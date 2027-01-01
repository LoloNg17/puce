// Postgres local imitant ce que Supabase fournit d'office.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
export async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    grant usage on schema auth, storage, public to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, primary key (bucket_id, name));
    alter table storage.objects enable row level security;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
    create publication supabase_realtime;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  await db.exec(fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  // Exécute une requête avec l'identité d'un utilisateur (null = visiteur anonyme).
  const as = (uid, sql, args = []) => db.transaction(async t => {
    await t.query(`select set_config('request.jwt.sub', $1, true)`, [uid || '']);
    await t.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
    return (await t.query(sql, args)).rows;
  });
  return { db, as };
}
