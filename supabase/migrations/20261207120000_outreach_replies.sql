-- What came back from outreach emails (run in the SupaOrganized Supabase SQL editor).
--
--   * attribution_sends.status_at: when a send's status (auto_reply, bounced,
--     replied, opted_out) last moved forward. Existing rows stay as they are.
--   * attribution_replies: one row per inbound email (a reply, an auto-reply, a
--     bounce or an opt-out). Keyed by the Gmail message id, so logging the same
--     email twice stores it once. Only the sender's domain is kept, never the address.
--
-- Safe to re-run ("if not exists"). Nothing existing is changed or deleted.
-- Run the whole file, then the CHECK block. UNDO is at the bottom, commented out.

alter table public.attribution_sends add column if not exists status_at timestamptz;

create table if not exists public.attribution_replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.attribution_workspaces(id) on delete cascade,
  org_code text not null,
  campaign text,
  in_reply_to_step text,
  received_at timestamptz not null,
  kind text not null,
  from_domain text,
  subject text,
  gmail_message_id text not null,
  notes text,
  source text not null default 'api',
  created_at timestamptz not null default now(),
  constraint attribution_replies_kind check (kind in ('human', 'auto_reply', 'bounce', 'opt_out')),
  constraint attribution_replies_code_format check (org_code ~ '^[a-z0-9][a-z0-9-]{0,40}$'),
  unique (workspace_id, gmail_message_id)
);

comment on table public.attribution_replies is
  'Inbound emails answering outreach: replies, auto-replies, bounces, opt-outs. Sender domain only, no addresses.';

create index if not exists attribution_replies_org_idx
  on public.attribution_replies (workspace_id, org_code, received_at);

alter table public.attribution_replies enable row level security;

drop policy if exists attribution_replies_select on public.attribution_replies;
create policy attribution_replies_select
  on public.attribution_replies
  for select
  to authenticated
  using (
    public.is_attribution_workspace_member(workspace_id)
    or not exists (
      select 1 from public.attribution_workspace_members m
      where m.workspace_id = attribution_replies.workspace_id
    )
  );
-- Writes come only from the service role (/api/attribution/replies).

-- CHECK (run after) ----------------------------------------------------------------
-- Expect: has_status_at = true, replies_table = true, replies = 0 until the agent logs some.
--
-- select
--   exists (select 1 from information_schema.columns
--           where table_schema = 'public' and table_name = 'attribution_sends' and column_name = 'status_at') as has_status_at,
--   to_regclass('public.attribution_replies') is not null as replies_table,
--   (select count(*) from public.attribution_replies) as replies;

-- UNDO (only to take this back out) ---------------------------------------------------
-- Removes the reply log and the status time. Send rows and visit rows are untouched.
--
-- drop table if exists public.attribution_replies;
-- alter table public.attribution_sends drop column if exists status_at;
