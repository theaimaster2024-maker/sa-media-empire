-- Library: shared asset collections (e.g. the RenderFit main 3D character clips) for the whole team.
create table if not exists public.library_collections (
  id uuid primary key default gen_random_uuid(),
  tab text not null default 'assets',
  name text not null,
  subtitle text,
  channel text,
  cover_drive_url text,
  drive_folder_url text,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.library_assets (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references public.library_collections(id) on delete cascade,
  category text not null default 'Other',
  name text not null,
  drive_url text not null check (drive_url ~* '^https://'),
  file_name text,
  notes text,
  position int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists library_assets_collection_idx on public.library_assets(collection_id, category, position);
alter table public.library_collections enable row level security;
alter table public.library_assets enable row level security;
create policy library_collections_read on public.library_collections for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid())));
create policy library_collections_manage on public.library_collections for all to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager'))) with check (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')));
create policy library_assets_read on public.library_assets for select to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid())));
create policy library_assets_manage on public.library_assets for all to authenticated using (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager'))) with check (exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role in ('owner','manager')));
