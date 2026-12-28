-- Things we did to grow (a post, an email, a game-day flyer), so Press Box can set them beside new sign-ups.
-- Press Box's own database. Read and written only through /api/command/notes.
create table if not exists public.growth_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.attribution_workspaces(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  kind text not null default 'other' check (kind in ('post', 'ad', 'email', 'event', 'release', 'other')),
  campaign text check (campaign is null or char_length(campaign) <= 60),
  happened_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists growth_notes_workspace_idx on public.growth_notes (workspace_id, happened_at desc);
alter table public.growth_notes enable row level security;
revoke all on public.growth_notes from public, anon, authenticated;
grant select, insert, update, delete on public.growth_notes to service_role;
