# Command Center

`/command` is where the app opens (`/` redirects there, and login lands there): who is signing in, what they are
doing, which tools get used, new signups and payments, for UniteHQ and every
Modern Day Coach app that signs in through it.

The menu has five pages; every older page is on **Other reports** (`/command/more`) with a line saying what it is for.

| Page | Route | Answers |
| --- | --- | --- |
| Retention | `/command` | Do new people come back? By week joined |
| Marketing | `/command/marketing` | Which links bring people who stay; makes tagged links |
| Apps | `/command/apps` | iPhone app use, builds, games, errors, teams |
| People | `/command/people` | Every account, searchable; tap one for their full timeline |
| Revenue | `/command/revenue` | Stripe charges, MRR, new / at-risk / canceled subscriptions |

The range can be one day (step back up to 89 days; drawn by the hour, and today is compared with yesterday up to the same time) or the last 7, 30 or 90 days.

**What moved growth** (`lib/command/pushes.ts`): each tagged link, on the day it first brought someone, and each written note (`growth_notes`, Press Box's own database, migration `20261228170000`). A push is judged on its day and the next against the middle day of the 14 before it. Organic = a saved source but no tagged link.

Rules live in `lib/command/growth.ts`. "Came back" is any use on a later day than sign-up; people who joined today are left out until tomorrow. App use comes from UniteHQ `app_use_days`; the source of an account from its `signup_from` / `signup_campaign`.

## Where the data comes from

Nothing new is tracked and nothing is written to UniteHQ. `lib/command/collect.ts`
reads rows that already exist (an Arcade round, a chat message, a clip sent to a
coach, a finished drill) with the saved UniteHQ connection and turns each into
`{ person, time, tool, action }`. The Tools page lists every table it reads.

Only profile id, timestamp and a generic action are selected. Message bodies,
video titles and player names are never read.

- `GET /api/command/overview` — people, sign-ins, activity (180 days)
- `GET /api/command/payments` — every live charge ever (lifetime), live-mode Stripe only (test-mode charges, test keys and team-account payments are never counted) (`STRIPE_SECRET_KEY`, plus
  `STRIPE_PLATFORM_SECRET_KEY` for coach Connect accounts when set)

The browser does the aggregation (`lib/command/aggregate.ts`), so changing the
range or the team filter never refetches.

## Known limits

- **Sign-in history.** Supabase keeps only each account's latest sign-in, so
  "Signed in" counts people, not logins, and has no previous-period comparison.
- **Viewing is invisible.** Someone who opens a page and creates nothing leaves
  no row. Only UniteHQ's own `user_activity` log records opens, and it covers a
  few screens.
- **Team accounts** (`platform_admins`, `to_delete_test_users`) are hidden by
  default; the header toggle shows them.
- Adding a tool: add a source to `SOURCES` in `collect.ts` and point it at one
  of the eight tools in `lib/command/types.ts`. Do not add a ninth colour.

## One frame for every page

`components/Sidebar.tsx` exports the single sidebar and `AppFrame` (sidebar +
sticky title bar + content column). Command Center, Marketing (`/attribution/*`)
and Admin (`/dashboard?view=*`) all render inside it. Colours come from one
token set in `tailwind.config.js`: `gray` and `slate` share a neutral ramp,
`primary` is the Command Center blue, and chart series use the palette in
`lib/command/types.ts` (UniteHQ = blue, MDC website = aqua on every page).

## Revenue periods

The Revenue page shows lifetime, this year, this month, this week and today,
plus a Daily / Weekly / Monthly / Yearly chart (`revenueSummary` in
`lib/command/aggregate.ts`). Totals are net of refunds, in the viewer's time
zone, with weeks starting Monday. Each period is compared with the same stretch
of the previous period (e.g. Dec 1–4 against Nov 1–4), and the whole previous
period is shown beside it. The payments route reads every charge, with a safety
stop at 10,000 that is reported if hit.

## Where revenue comes from

Every payment gets a source from the ordered rules in
`lib/command/revenue-sources.ts`: Memberships → Next Level Swings → invoices
(league invoices are Leagues, any other invoice is Programs, e.g. Town of Cary)
→ direct payments from a league's invoice email are Leagues → Other. The
Revenue page shows the mix per period, who paid within each source, and the
chart is stacked by source.

Invoices are read once per load (`indexInvoices` in `lib/command/payments.ts`)
to link card payments to what they paid for, to count invoices marked "paid
outside of Stripe" (check, bank transfer) as revenue, and to list sent invoices
that are still unpaid. Unpaid invoices are never counted as revenue.

Stripe dates an out-of-Stripe payment to the moment it was marked paid. To date
it to the day the money actually arrived, add `paid_on` = `YYYY-MM-DD` to the
invoice's metadata.
