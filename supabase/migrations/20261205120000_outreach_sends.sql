-- Outreach send log for Press Box (run in the SupaOrganized Supabase SQL editor).
--
-- What this does
--   * Adds attribution_sends: one row per email sent to an org, so a second email
--     no longer overwrites the first. attribution_orgs stays one row per org.
--   * Backfills every send from Nov 23 to Dec 5, 2026 (116 sends, 88 orgs),
--     taken from registry-backfill.csv. 30 of them had a plain link with no
--     league code (the Nov 23/26/27 Email 1s), so visits from them can't be tied to a league.
--   * Adds orgs that were emailed but never registered. The orgs already registered
--     keep their name, type, batch and campaign; only an empty recipient email is filled.
--   * PUBLIC COPY: recipient emails are left out because this repo is public. The copy
--     Tim runs (outreach_sends_with_emails.sql, not committed) fills them in.
--
-- Safe to re-run: "if not exists", "on conflict", and no website visit rows are
-- touched. Run the whole file, then the CHECK block. UNDO is at the bottom, commented out.

-- 1. The table ------------------------------------------------------------------

create table if not exists public.attribution_sends (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.attribution_workspaces(id) on delete cascade,
  org_code text not null,
  -- The ?c= on the link. Empty string = plain link with no code.
  campaign text not null default '',
  step text not null default 'E1',
  sent_at timestamptz not null,
  sender text,
  link_tracked boolean not null default true,
  landing_path text,
  -- bounced / auto_reply / replied, when known.
  status text,
  notes text,
  source text not null default 'api',
  created_at timestamptz not null default now(),
  constraint attribution_sends_code_format check (org_code ~ '^[a-z0-9][a-z0-9-]{0,40}$'),
  unique (workspace_id, org_code, campaign, step)
);

comment on table public.attribution_sends is
  'Every outreach email sent to an org (many per org). The recipient inbox lives on attribution_orgs.email.';

create index if not exists attribution_sends_workspace_sent_idx
  on public.attribution_sends (workspace_id, sent_at);
create index if not exists attribution_sends_org_idx
  on public.attribution_sends (workspace_id, org_code);

alter table public.attribution_sends enable row level security;

drop policy if exists attribution_sends_select on public.attribution_sends;
create policy attribution_sends_select
  on public.attribution_sends
  for select
  to authenticated
  using (
    public.is_attribution_workspace_member(workspace_id)
    or not exists (
      select 1 from public.attribution_workspace_members m
      where m.workspace_id = attribution_sends.workspace_id
    )
  );
-- Writes come only from the service role (/api/attribution/sends and /api/attribution/orgs).

-- Read-only indexes that keep the funnel queries fast. No data changes.
create index if not exists attribution_events_ws_type_created_idx
  on public.attribution_events (workspace_id, event_type, created_at);
create index if not exists attribution_events_ws_session_idx
  on public.attribution_events (workspace_id, session_id);

-- 2. Orgs -------------------------------------------------------------------------
-- New orgs are added. Existing orgs are left as they are, except a missing
-- recipient email is filled in.

insert into public.attribution_orgs (workspace_id, code, name, org_type, email, batch_date, campaign, path)
select w.id, v.code, v.name, v.org_type, v.email, v.batch_date, v.campaign, v.path
from public.attribution_workspaces w
cross join (values
  ('ll-aberdeen-youth-baseball-league', 'Aberdeen Youth Baseball League', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-annandale-north-springfield-litt', 'Annandale-North Springfield Little League', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-aragona-pembroke-little-league', 'Aragona Pembroke Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-arlington-little-league', 'Arlington Little League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-atlee-little-league', 'Atlee Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-azalea-little-league', 'Azalea Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-bennetts-creek-little-league', 'Bennett''s Creek Little League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-central-accomack-little-league', 'Central Accomack Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-central-chesterfield-little-leag', 'Central Chesterfield Little League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-central-little-league-charlottes', 'Central Little League (Charlottesville)', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-central-springfield-little-leagu', 'Central Springfield Little League', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-chamberlayne-little-league', 'Chamberlayne Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-charlotte-youth-baseball-league', 'Charlotte Youth Baseball League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-chesterfield-little-league', 'Chesterfield Little League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-churchland-little-league', 'Churchland Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-coles-little-league', 'Coles Little League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-corinth-holders-community-recrea', 'Corinth-Holders Community Recreation', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-culpeper-little-league', 'Culpeper Little League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-deep-river-northview-optimist-ba', 'Deep River-Northview Optimist Baseball', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-denbigh-youth-baseball-league', 'Denbigh Youth Baseball League', 'little_league', null, date '2026-11-27', null, '/leagues'),
  ('ll-dilworth-little-league', 'Dilworth Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-dulles-little-league', 'Dulles Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-dumfries-triangle-quantico-littl', 'Dumfries Triangle Quantico Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-fairfax-little-league', 'Fairfax Little League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-falls-church-kiwanis-little-leag', 'Falls Church Kiwanis Little League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-fleet-park-little-league', 'Fleet Park Little League', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-gainesville-haymarket-baseball-l', 'Gainesville Haymarket Baseball League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-glen-allen-youth-athletic-associ', 'Glen Allen Youth Athletic Association', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-great-neck-baseball-league', 'Great Neck Baseball League', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-greater-fauquier-little-league', 'Greater Fauquier Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-greater-loudoun-babe-ruth', 'Greater Loudoun Babe Ruth', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-greenville-little-leagues', 'Greenville Little Leagues', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-hampton-wythe-little-league', 'Hampton Wythe Little League', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-herndon-reston-youth-baseball', 'Herndon-Reston Youth Baseball', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-hickory-baseball-and-softball', 'Hickory Baseball & Softball', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-high-point-pony-baseball-and-sof', 'High Point Pony Baseball & Softball', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-kempsville-pony-baseball', 'Kempsville PONY Baseball', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-kernersville-little-league', 'Kernersville Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-lake-norman-little-league', 'Lake Norman Little League', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-loudoun-south-little-league', 'Loudoun South Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-lower-loudoun-little-league', 'Lower Loudoun Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-lynchburg-little-league', 'Lynchburg Little League', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-lynnhaven-baseball', 'Lynnhaven Baseball', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-mason-district-little-league', 'Mason District Little League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-matthews-athletic-and-recreation', 'Matthews Athletic and Recreation Association', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-mcintire-little-league', 'McIntire Little League', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-mclean-little-league', 'McLean Little League', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-mint-hill-athletic-association', 'Mint Hill Athletic Association', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-monticello-little-league', 'Monticello Little League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-mooresville-youth-baseball-assoc', 'Mooresville Youth Baseball Association', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-north-accomack-little-league', 'North Accomack Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-north-asheville-little-league', 'North Asheville Little League', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-northwest-recreation-league', 'Northwest Recreation League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-obx-baseball-league', 'OBX Baseball League', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-ocean-view-little-league', 'Ocean View Little League', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-plaza-little-league', 'Plaza Little League', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-powhatan-little-league', 'Powhatan Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-princess-anne-little-league', 'Princess Anne Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-reston-herndon-little-league', 'Reston Herndon Little League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-richmond-little-league', 'Richmond Little League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-rowan-little-league', 'Rowan Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-shore-little-league', 'Shore Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-southern-chesapeake-athletic-ass', 'Southern Chesapeake Athletic Association', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-spotsylvania-county-little-leagu', 'Spotsylvania County Little League', 'little_league', null, date '2026-12-01', 'll-2026-12-01', '/leagues'),
  ('ll-stafford-little-league', 'Stafford Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-twin-city-baseball-little-league', 'Twin City Baseball Little League', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-upper-loudoun-little-league', 'Upper Loudoun Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-03', '/leagues'),
  ('ll-vienna-little-league', 'Vienna Little League', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-virginia-beach-little-league', 'Virginia Beach Little League', 'little_league', null, date '2026-11-23', 'll-2026-11-23-e2', '/leagues'),
  ('ll-waxhaw-athletic-association-base', 'Waxhaw Athletic Association (baseball)', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-weddington-baseball-wcwaa', 'Weddington Baseball / WCWAA', 'little_league', null, date '2026-12-02', 'll-2026-12-02', '/leagues'),
  ('ll-west-springfield-little-league', 'West Springfield Little League', 'little_league', null, date '2026-11-30', 'll-2026-11-30', '/leagues'),
  ('ll-western-branch-little-league', 'Western Branch Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-williamsburg-youth-baseball-leag', 'Williamsburg Youth Baseball League', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-wilmington-little-league', 'Wilmington Little League', 'little_league', null, date '2026-11-26', 'll-2026-11-26-e2', '/leagues'),
  ('ll-wilson-little-league-portsmouth', 'Wilson Little League Portsmouth', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-winchester-little-league', 'Winchester Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-winston-salem-national-little-le', 'Winston-Salem National Little League', 'little_league', null, date '2026-11-27', 'll-2026-11-27-e2', '/leagues'),
  ('ll-woodbridge-little-league', 'Woodbridge Little League', 'little_league', null, date '2026-12-05', 'll-2026-12-04', '/leagues'),
  ('ll-york-county-little-league', 'York County Little League', 'little_league', null, date '2026-11-27', null, '/leagues'),
  ('org-direct', 'Direct (one-off)', 'other', null, date '2026-12-04', 'direct-dec-2026-e1', '/leagues'),
  ('tb-carolina-aces', 'Carolina Aces', 'travel', null, date '2026-11-30', 'travel-2026-11', '/'),
  ('tb-carolina-spartans', 'Carolina Spartans Baseball Club', 'travel', null, date '2026-11-30', 'travel-2026-11', '/'),
  ('tb-carolina-thunder-of-clayton', 'Carolina Thunder Baseball of Clayton', 'travel', null, date '2026-11-30', 'travel-2026-11', '/'),
  ('tb-eagles-elite', 'Eagles Elite', 'travel', null, date '2026-11-30', 'travel-2026-11', '/'),
  ('tb-east-coast-icons', 'East Coast Icons', 'travel', null, date '2026-11-30', 'travel-2026-11', '/'),
  ('tb-nc-revolution', 'NC Revolution Baseball', 'travel', null, date '2026-11-30', 'travel-2026-11', '/'),
  ('tb-raleigh-blackhawks', 'Raleigh Blackhawks Baseball', 'travel', null, date '2026-11-30', 'travel-2026-11', '/')
) as v(code, name, org_type, email, batch_date, campaign, path)
where w.slug = 'mdc'
on conflict (workspace_id, code) do update
  set email = coalesce(public.attribution_orgs.email, excluded.email);

-- 3. Every send -------------------------------------------------------------------

insert into public.attribution_sends
  (workspace_id, org_code, campaign, step, sent_at, sender, link_tracked, landing_path, status, notes, source)
select w.id, v.org_code, v.campaign, v.step, v.sent_at, v.sender, v.link_tracked, v.landing_path, v.status, v.notes,
       'backfill-2026-12-05'
from public.attribution_workspaces w
cross join (values
  ('ll-corinth-holders-community-recrea', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-deep-river-northview-optimist-ba', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-fleet-park-little-league', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-great-neck-baseball-league', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-kempsville-pony-baseball', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-lynnhaven-baseball', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-ocean-view-little-league', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-southern-chesapeake-athletic-ass', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-virginia-beach-little-league', '', 'E1', timestamptz '2026-11-23T12:20:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-plaza-little-league', '', 'E1', timestamptz '2026-11-23T12:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-aragona-pembroke-little-league', '', 'E1', timestamptz '2026-11-26T09:33:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-azalea-little-league', '', 'E1', timestamptz '2026-11-26T09:33:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-hickory-baseball-and-softball', '', 'E1', timestamptz '2026-11-26T09:33:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-princess-anne-little-league', '', 'E1', timestamptz '2026-11-26T09:33:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-shore-little-league', '', 'E1', timestamptz '2026-11-26T09:33:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-wilmington-little-league', '', 'E1', timestamptz '2026-11-26T09:33:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-central-accomack-little-league', '', 'E1', timestamptz '2026-11-26T09:34:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-dilworth-little-league', '', 'E1', timestamptz '2026-11-26T09:34:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-mooresville-youth-baseball-assoc', '', 'E1', timestamptz '2026-11-26T09:34:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-north-accomack-little-league', '', 'E1', timestamptz '2026-11-26T09:34:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-aberdeen-youth-baseball-league', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-denbigh-youth-baseball-league', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', 'bounced', 'No o code minted. Bounced (550) - delivery failed'),
  ('ll-glen-allen-youth-athletic-associ', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-hampton-wythe-little-league', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-mcintire-little-league', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-north-asheville-little-league', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-twin-city-baseball-little-league', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-williamsburg-youth-baseball-leag', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-winston-salem-national-little-le', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', null, 'Email 1 had a plain /leagues link (no o/c); visits cannot be tied to this league. Code minted later for Email 2.'),
  ('ll-york-county-little-league', '', 'E1', timestamptz '2026-11-27T09:21:00-05:00', 'tim', false, '/leagues', 'auto_reply', 'No o code minted. Auto-reply only'),
  ('ll-annandale-north-springfield-litt', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-central-springfield-little-leagu', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-herndon-reston-youth-baseball', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-high-point-pony-baseball-and-sof', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-lake-norman-little-league', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-lynchburg-little-league', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-mclean-little-league', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-mint-hill-athletic-association', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-obx-baseball-league', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-west-springfield-little-league', 'll-2026-11-30', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/leagues', null, null),
  ('tb-carolina-aces', 'travel-2026-11', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/', null, 'Travel E1 linked the homepage via signature link, not /leagues'),
  ('tb-carolina-spartans', 'travel-2026-11', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/', null, 'Travel E1 linked the homepage via signature link, not /leagues'),
  ('tb-carolina-thunder-of-clayton', 'travel-2026-11', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/', null, 'Travel E1 linked the homepage via signature link, not /leagues'),
  ('tb-eagles-elite', 'travel-2026-11', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/', null, 'Travel E1 linked the homepage via signature link, not /leagues'),
  ('tb-east-coast-icons', 'travel-2026-11', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/', null, 'Travel E1 linked the homepage via signature link, not /leagues'),
  ('tb-nc-revolution', 'travel-2026-11', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/', null, 'Travel E1 linked the homepage via signature link, not /leagues'),
  ('tb-raleigh-blackhawks', 'travel-2026-11', 'E1', timestamptz '2026-11-30T10:42:00-05:00', 'tim', true, '/', null, 'Travel E1 linked the homepage via signature link, not /leagues'),
  ('ll-bennetts-creek-little-league', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-central-chesterfield-little-leag', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-central-little-league-charlottes', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-charlotte-youth-baseball-league', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-chesterfield-little-league', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-culpeper-little-league', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-greater-loudoun-babe-ruth', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-monticello-little-league', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', 'auto_reply', 'Auto-reply received'),
  ('ll-richmond-little-league', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-spotsylvania-county-little-leagu', 'll-2026-12-01', 'E1', timestamptz '2026-12-01T11:58:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-arlington-little-league', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-coles-little-league', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', 'replied', 'Replied (Tim answered)'),
  ('ll-fairfax-little-league', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-falls-church-kiwanis-little-leag', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-mason-district-little-league', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-northwest-recreation-league', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-reston-herndon-little-league', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-vienna-little-league', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-waxhaw-athletic-association-base', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-weddington-baseball-wcwaa', 'll-2026-12-02', 'E1', timestamptz '2026-12-02T13:17:00-05:00', 'tim', true, '/leagues', null, null),
  ('ll-corinth-holders-community-recrea', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:42:39-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-deep-river-northview-optimist-ba', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:42:39-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-fleet-park-little-league', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:42:40-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-great-neck-baseball-league', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:42:40-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-kempsville-pony-baseball', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:42:41-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-lynnhaven-baseball', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:42:45-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-ocean-view-little-league', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:43:03-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-plaza-little-league', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:43:04-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-virginia-beach-little-league', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:43:04-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-southern-chesapeake-athletic-ass', 'll-2026-11-23-e2', 'E2', timestamptz '2026-12-04T15:43:11-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-aragona-pembroke-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:12-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-azalea-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:13-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-central-accomack-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:28-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-dilworth-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:31-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-hickory-baseball-and-softball', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:32-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-mooresville-youth-baseball-assoc', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:33-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-princess-anne-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:34-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-north-accomack-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:43:42-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-shore-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:44:01-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-wilmington-little-league', 'll-2026-11-26-e2', 'E2', timestamptz '2026-12-04T15:44:02-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-aberdeen-youth-baseball-league', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:04-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-glen-allen-youth-athletic-associ', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:05-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-mcintire-little-league', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:06-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-hampton-wythe-little-league', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:10-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-north-asheville-little-league', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:24-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-twin-city-baseball-little-league', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:25-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-williamsburg-youth-baseball-leag', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:25-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('ll-winston-salem-national-little-le', 'll-2026-11-27-e2', 'E2', timestamptz '2026-12-04T15:44:29-05:00', 'tim', true, '/leagues#free-trial', null, 'Reply in the E1 thread; button + text links carry utm_content'),
  ('org-direct', 'direct-dec-2026-e1', 'E1 (visual)', timestamptz '2026-12-04T18:50:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Single person; not a league batch'),
  ('ll-atlee-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-chamberlayne-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-churchland-little-league', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-dulles-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-dumfries-triangle-quantico-littl', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-gainesville-haymarket-baseball-l', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-greater-fauquier-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-greenville-little-leagues', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-kernersville-little-league', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-loudoun-south-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-lower-loudoun-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-matthews-athletic-and-recreation', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-powhatan-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-rowan-little-league', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-stafford-little-league', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-upper-loudoun-little-league', 'll-2026-12-03', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-western-branch-little-league', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-wilson-little-league-portsmouth', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-winchester-little-league', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.'),
  ('ll-woodbridge-little-league', 'll-2026-12-04', 'E1 (visual)', timestamptz '2026-12-05T09:33:00-05:00', 'tim', true, '/leagues#free-trial', null, 'Visual Email 1; the plain drafts for this batch were never sent. Campaign is the batch code, not an -e1 suffix.')
) as v(org_code, campaign, step, sent_at, sender, link_tracked, landing_path, status, notes)
where w.slug = 'mdc'
on conflict (workspace_id, org_code, campaign, step) do nothing;

-- CHECK (run after) -------------------------------------------------------------------
-- Expect backfilled_sends = 116, untracked_sends = 30, orgs_with_sends = 88.
--
-- select
--   (select count(*) from public.attribution_orgs) as orgs,
--   (select count(*) from public.attribution_sends where source = 'backfill-2026-12-05') as backfilled_sends,
--   (select count(*) from public.attribution_sends where source = 'backfill-2026-12-05' and not link_tracked) as untracked_sends,
--   (select count(distinct org_code) from public.attribution_sends) as orgs_with_sends,
--   (select count(*) from public.attribution_orgs o
--      where not exists (select 1 from public.attribution_sends s
--                        where s.workspace_id = o.workspace_id and s.org_code = o.code)) as orgs_without_a_send;
--
-- select campaign, step, count(*), min(sent_at at time zone 'America/New_York') as first_sent_et
-- from public.attribution_sends group by 1, 2 order by 4;

-- UNDO (only to take this back out) ------------------------------------------------------
-- Removes the send log and the indexes. Orgs this file added stay in the registry
-- (harmless; delete them by hand from the Table Editor if you want). Visit rows are never touched.
--
-- drop table if exists public.attribution_sends;
-- drop index if exists public.attribution_events_ws_type_created_idx;
-- drop index if exists public.attribution_events_ws_session_idx;
