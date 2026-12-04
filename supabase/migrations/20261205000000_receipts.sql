-- Payment receipts attached to goal movements.
--
-- Files live in a private Storage bucket, laid out as
-- `{goal_id}/{transaction_id}/{uuid}.{ext}` so the storage policies can decide
-- access from the path alone. `transaction_receipts` indexes them for the app.
--
-- The owner and the guests of a goal may upload and view its receipts; only the
-- owner may delete, and a delete removes the file for real to free space on
-- the 1 GB free-tier quota. Storage objects are not part of database backups,
-- which is one more reason guests cannot delete.
--
-- Uploads never pass through the app server (Vercel caps request bodies at
-- 4.5 MB): the server signs an upload URL with the user's own session, so the
-- insert policy below is what authorises it, and the browser sends the file
-- straight to Storage.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts',
  'receipts',
  false,
  5242880,
  array['image/webp', 'image/jpeg', 'image/png', 'application/pdf']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- storage.objects policies for the receipts bucket. The goal is the first path
-- segment, compared as text so a malformed path is denied rather than raising.
-- ---------------------------------------------------------------------------

create policy receipts_owner_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and exists (
      select 1 from public.savings_goals g
      where g.id::text = (storage.foldername(name))[1]
        and g.user_id = (select auth.uid())
    )
  );

create policy receipts_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and exists (
      select 1 from public.savings_goals g
      where g.id::text = (storage.foldername(name))[1]
        and g.user_id = (select auth.uid())
    )
  );

create policy receipts_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'receipts'
    and exists (
      select 1 from public.savings_goals g
      where g.id::text = (storage.foldername(name))[1]
        and g.user_id = (select auth.uid())
    )
  );

create policy receipts_member_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and exists (
      select 1 from public.goal_shares s
      where s.goal_id::text = (storage.foldername(name))[1]
        and s.member_email = (select lower(auth.jwt() ->> 'email'))
    )
  );

create policy receipts_member_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and exists (
      select 1 from public.goal_shares s
      where s.goal_id::text = (storage.foldername(name))[1]
        and s.member_email = (select lower(auth.jwt() ->> 'email'))
    )
  );

-- ---------------------------------------------------------------------------
-- transaction_receipts
-- ---------------------------------------------------------------------------

create table public.transaction_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  goal_id uuid not null references public.savings_goals (id) on delete cascade,
  storage_path text not null unique,
  mime_type text not null,
  size_bytes integer not null,
  created_by_email text,
  created_by_name text,
  created_at timestamptz not null default now(),
  constraint transaction_receipts_path_matches
    check (storage_path like goal_id::text || '/' || transaction_id::text || '/%'),
  constraint transaction_receipts_mime
    check (mime_type in ('image/webp', 'image/jpeg', 'image/png', 'application/pdf')),
  constraint transaction_receipts_size check (size_bytes between 1 and 5242880)
);

create index transaction_receipts_goal_idx
  on public.transaction_receipts (goal_id, transaction_id, created_at);

comment on table public.transaction_receipts is
  'Index of receipt files in the receipts bucket, one row per file, attached to a goal movement.';

create or replace function public.set_receipt_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.transactions t
    where t.id = new.transaction_id
      and t.goal_id = new.goal_id
      and t.user_id = new.user_id
  ) then
    raise exception 'El movimiento no pertenece a esta meta' using errcode = '23514';
  end if;

  new.created_by_email := lower(auth.jwt() ->> 'email');
  new.created_by_name := null;

  if new.created_by_email is null then
    return new;
  end if;

  new.created_by_name := (
    select s.member_name
    from public.goal_shares s
    where s.goal_id = new.goal_id
      and s.member_email = new.created_by_email
  );

  if new.created_by_name is null then
    new.created_by_name := (
      select coalesce(u.raw_user_meta_data ->> 'full_name', u.email)
      from auth.users u
      where u.id = auth.uid()
        and u.id = new.user_id
    );
  end if;

  return new;
end;
$$;

comment on function public.set_receipt_audit is
  'Refuses a receipt whose movement is not on the given goal and owner, and stamps the uploader '
  'from the JWT the same way set_transaction_author does.';

create trigger transaction_receipts_set_audit
  before insert on public.transaction_receipts
  for each row execute function public.set_receipt_audit();

alter table public.transaction_receipts enable row level security;

create policy transaction_receipts_owner_all on public.transaction_receipts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy transaction_receipts_member_select on public.transaction_receipts
  for select to authenticated
  using (
    goal_id in (
      select s.goal_id
      from public.goal_shares s
      where s.member_email = (select lower(auth.jwt() ->> 'email'))
    )
  );

create policy transaction_receipts_member_insert on public.transaction_receipts
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.goal_shares s
      where s.goal_id = transaction_receipts.goal_id
        and s.user_id = transaction_receipts.user_id
        and s.member_email = (select lower(auth.jwt() ->> 'email'))
    )
  );
