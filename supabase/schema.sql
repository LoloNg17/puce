-- Puce : notes synchronisées, privées, avec partage en lecture seule.

create schema if not exists private;
grant usage on schema private to anon, authenticated;

-- Une ligne par puce. « rev » augmente à chaque écriture : un appareil demande tout ce qui dépasse la dernière rev vue.
create sequence public.notes_rev_seq;
create table public.notes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  up text,
  data jsonb,
  deleted boolean not null default false,
  rev bigint not null,
  primary key (user_id, id)
);
create unique index notes_rev on public.notes (user_id, rev);
create index notes_up on public.notes (user_id, up);

alter table public.notes enable row level security;
revoke all on public.notes from anon, authenticated;
grant select, insert, update on public.notes to authenticated;
revoke all on sequence public.notes_rev_seq from anon, authenticated;
grant usage on sequence public.notes_rev_seq to authenticated;
create policy "lire ses notes" on public.notes for select to authenticated using (user_id = (select auth.uid()));
create policy "ajouter ses notes" on public.notes for insert to authenticated with check (user_id = (select auth.uid()));
create policy "modifier ses notes" on public.notes for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Envoi tout ou rien. Si une puce a changé depuis la version connue de l'appareil (« base »),
-- rien n'est écrit : l'appareil relit, fusionne et recommence.
create function public.push_notes(items jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  revs jsonb;
begin
  if me is null then raise exception 'connexion requise' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  if exists (
    select 1 from jsonb_to_recordset(items) as i (id text, base bigint)
    left join public.notes n on n.user_id = me and n.id = i.id
    where coalesce(n.rev, 0) <> coalesce(i.base, 0)
  ) then return jsonb_build_object('ok', false); end if;
  with saved as (
    insert into public.notes as n (user_id, id, up, data, deleted, rev)
    select me, i.id, i.up, i.data, coalesce(i.deleted, false), nextval('public.notes_rev_seq')
    from jsonb_to_recordset(items) as i (id text, up text, data jsonb, deleted boolean)
    on conflict (user_id, id) do update
      set up = excluded.up, data = excluded.data, deleted = excluded.deleted, rev = excluded.rev
    returning n.id, n.rev
  ) select jsonb_object_agg(saved.id, saved.rev) into revs from saved;
  return jsonb_build_object('ok', true, 'revs', coalesce(revs, '{}'::jsonb));
end $$;

create function public.pull_notes(since bigint) returns table (id text, up text, data jsonb, deleted boolean, rev bigint)
language sql stable security invoker set search_path = '' as $$
  select n.id, n.up, n.data, n.deleted, n.rev from public.notes n
  where n.user_id = (select auth.uid()) and n.rev > since order by n.rev limit 1000
$$;

-- Partage : un jeton secret donne la lecture d'une puce et de son contenu.
create table public.shares (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id text not null check (note_id <> 'root'),
  created_at timestamptz not null default now(),
  unique (user_id, note_id)
);
alter table public.shares enable row level security;
revoke all on public.shares from anon, authenticated;
grant select, delete on public.shares to authenticated;
grant insert (note_id) on public.shares to authenticated;
create policy "lire ses partages" on public.shares for select to authenticated using (user_id = (select auth.uid()));
create policy "partager ses notes" on public.shares for insert to authenticated with check (user_id = (select auth.uid()));
create policy "arrêter ses partages" on public.shares for delete to authenticated using (user_id = (select auth.uid()));

create function public.read_share(share text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with recursive tree as (
    select n.user_id, n.id, n.up, n.data, 0 as depth
    from public.shares s join public.notes n on n.user_id = s.user_id and n.id = s.note_id and not n.deleted
    where s.token = share
    union all
    select c.user_id, c.id, c.up, c.data, t.depth + 1
    from tree t join public.notes c on c.user_id = t.user_id and c.up = t.id and not c.deleted
    where t.depth < 200
  ) select jsonb_build_object(
      'owner', min(t.user_id::text),
      'top', min(t.id) filter (where t.depth = 0),
      'notes', jsonb_agg(jsonb_build_object('id', t.id, 'up', t.up, 'data', t.data)))
  from tree t having count(*) > 0
$$;

revoke execute on function public.push_notes(jsonb), public.pull_notes(bigint), public.read_share(text) from public, anon, authenticated;
grant execute on function public.push_notes(jsonb), public.pull_notes(bigint) to authenticated;
grant execute on function public.read_share(text) to anon, authenticated;

-- Images : un dossier par compte, lisible aussi si l'image se trouve dans une note partagée.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']);

create function private.image_shared(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive climb as (
    select n.user_id, n.id, n.up, 0 as depth from public.notes n
    where n.user_id::text = split_part(path, '/', 1) and not n.deleted
      and n.data -> 'imgs' ? split_part(path, '/', 2)
      and exists (select 1 from public.shares s where s.user_id = n.user_id)
    union all
    select p.user_id, p.id, p.up, c.depth + 1
    from climb c join public.notes p on p.user_id = c.user_id and p.id = c.up and not p.deleted
    where c.depth < 200
  ) select exists (select 1 from climb c join public.shares s on s.user_id = c.user_id and s.note_id = c.id)
$$;
revoke execute on function private.image_shared(text) from public;
grant execute on function private.image_shared(text) to anon, authenticated;

create policy "puce: lire ses images" on storage.objects for select to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "puce: ajouter ses images" on storage.objects for insert to authenticated
  with check (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "puce: lire les images partagées" on storage.objects for select to anon, authenticated
  using (bucket_id = 'images' and private.image_shared(name));

-- Outil personnel : le premier compte créé est le seul.
create function private.only_one_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users) then raise exception 'puce: compte unique'; end if;
  return new;
end $$;
revoke execute on function private.only_one_account() from public;
create trigger puce_only_one_account before insert on auth.users
  for each row execute function private.only_one_account();

-- Prévient les autres appareils dès qu'une note change.
alter publication supabase_realtime add table public.notes;
