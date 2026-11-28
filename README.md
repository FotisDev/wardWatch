# WardWatch

[![CI](https://github.com/FotisDev/wardWatch/actions/workflows/ci.yml/badge.svg)](https://github.com/FotisDev/wardWatch/actions/workflows/ci.yml)

**Early warning for hospital wards.** WardWatch scores every set of vital signs with NEWS2, raises an alert when a patient starts to deteriorate, and makes sure somebody acts on it: it tells nurses when observations are due, escalates alerts nobody acknowledges, and drafts the shift handover. Available in English and Danish.

![Ward board](docs/screenshots/board.png)

## A shift with WardWatch

Maria is the night nurse on Cardiology with six beds.

1. Two patients are on bedside monitors, so their vitals stream in every few seconds. The others are on **spot checks**, and the board shows when each one's next observation is due under NEWS2 (12-hourly, 4-hourly, hourly or continuous, depending on the last score).
2. At 03:10 Mr Jensen's oxygen saturation drops and his heart rate climbs. His NEWS2 reaches 7 and a **critical alert** appears on the board and as a push notification on Maria's phone.
3. Maria is with another patient. After 5 minutes without an acknowledgement, the alert **escalates to the charge nurse**; after 10, to the on-call team.
4. She opens Mr Jensen's page, sees from the **trend charts** that his SpO₂ fell before his heart rate rose, records a manual set of observations including **supplemental oxygen** and **level of consciousness**, and acknowledges the alert.
5. At 07:00 she opens **Handover**, presses *Draft with AI*, checks the SBAR note Claude wrote from the shift's data, and hands over.

Every one of those steps is in the **audit log**, which nobody can edit.

| Patient trends | Danish interface |
|---|---|
| ![Patient trend charts with a shared crosshair](docs/screenshots/patient-trends.png) | ![The board in Danish](docs/screenshots/board-danish.png) |

## Features

**Monitoring**
- Live board of every bed, occupied or empty, updated through Supabase Realtime
- NEWS2 scoring in Postgres, including supplemental oxygen and ACVPU consciousness
- Patient page with trend charts for score and each vital over 1, 6 or 24 hours: the NEWS2 normal range is shaded, alerts are marked, and one crosshair moves across all charts
- Manual observation entry with a live NEWS2 preview that shows which parameters add points

**Making sure someone acts**
- Observation schedule from the NEWS2 clinical response table, with overdue patients flagged
- Alerts escalate automatically when nobody acknowledges them in time (critical 5 min, high 15, medium 30): first to the ward's charge nurses, then to the on-call team. A `pg_cron` job checks every 30 seconds, so it works with no browser open.
- Web push notifications (installable PWA), showing bed and score but never the patient's name, since lock screens are public

**Running the ward**
- Admit, move, transfer between wards and discharge, with readmission reusing the patient's record
- Shift handover summary for the last 8 or 12 hours, copyable or printable
- AI-drafted SBAR handover from Claude, built from pseudonymised data
- Append-only audit log of every alert, observation, admission and access change
- Role-based access: nurses see their ward, charge nurses manage it, admins see everything
- English and Danish, including Danish date and number formats

## Architecture

```mermaid
flowchart LR
  SIM["Simulator<br/>(bedside monitors)"]

  subgraph Client["Nurse's browser or phone"]
    UI["Next.js app<br/>(PWA)"]
    SW["Service worker"]
  end

  subgraph Supabase
    DB[("Postgres<br/>NEWS2 triggers · RLS · RPCs<br/>audit log")]
    CRON["pg_cron<br/>escalation every 30 s"]
    RT["Realtime"]
    FN["Edge function<br/>push-alert"]
  end

  CLAUDE["Claude API"]
  PUSH["Web Push service"]

  SIM -- "insert vitals" --> DB
  UI -- "queries and RPCs<br/>(as the signed-in user)" --> DB
  DB -- "row changes" --> RT
  RT -- "live updates" --> UI
  CRON -- "escalate overdue alerts" --> DB
  DB -- "new or escalated alert<br/>(pg_net)" --> FN
  FN --> PUSH --> SW
  UI -- "server action:<br/>pseudonymised shift data" --> CLAUDE
```

What happens to one reading:

```mermaid
sequenceDiagram
  participant M as Monitor or nurse
  participant DB as Postgres
  participant B as Board (Realtime)
  participant P as Push
  participant C as pg_cron

  M->>DB: insert vitals (or record_vitals RPC)
  DB->>DB: trigger scores NEWS2
  alt score 5+ or a single parameter scores 3
    DB->>DB: open or escalate the patient's alert, write audit entry
    DB-->>B: alert row changed
    DB-->>P: push to ward staff
  end
  loop every 30 seconds
    C->>DB: escalate open alerts past their deadline
    DB-->>P: "Not acknowledged" push to charge nurse, then on-call team
  end
```

## Design decisions

- **The clinical rules live in the database.** Scoring, alerting, escalation, permissions and auditing are Postgres triggers, row-level security policies and RPCs. A reading from the simulator, a nurse's form or any future integration gets exactly the same treatment, and the web app stays a thin client. A TypeScript copy of the NEWS2 table drives the live preview and the observation schedule; it has its own unit tests, and the database remains the source of truth for the stored score.
- **Writes go through RPCs.** Recording observations, admitting, moving and discharging are single database functions that check the caller's ward and role, change everything together and write the audit entry. The client never sets fields like `recorded_by` or `source` itself.
- **The audit log can't be changed.** It is written only by triggers, has no foreign keys so history outlives the rows it describes, and rejects `UPDATE`, `DELETE` and `TRUNCATE`, even from the service role.
- **Escalation doesn't depend on anyone being logged in.** It runs in `pg_cron` next to the data, not in a browser tab or a separate worker.
- **Patient data stays in WardWatch.** The AI handover sends Claude bed labels, vitals, scores, alerts and observation status, but no names or MRNs. Names are added back on our server after the response. Push notifications show the bed and score only.
- **The AI writes a draft, not the record.** The handover note uses structured output (an SBAR object per bed) and is labelled as a draft to check. The model is told to use only the data it was given.

## Tech stack

| Layer | Choice |
|---|---|
| Web | Next.js 15 (App Router, server actions), React 19, Tailwind CSS 4, hand-written SVG charts |
| Data | Supabase: Postgres 17, Auth, Realtime, `pg_cron`, `pg_net`, Vault, Edge Functions (Deno) |
| AI | Claude (Anthropic TypeScript SDK) with structured output |
| Shared | TypeScript package with Zod schemas, NEWS2, handover and i18n logic |
| Monorepo | pnpm workspaces, Turborepo |
| Tests | Vitest (73 unit tests), Playwright (desktop and mobile) |
| Delivery | GitHub Actions, Docker (images published to Docker Hub) |

## Project structure

```
apps/
  web/          Next.js app: board, patient pages, handover, audit log, i18n
  simulator/    Fake bedside monitors that stream vitals for monitored patients
packages/
  shared/       Schemas, API wrapper, NEWS2 and observation schedule, escalation,
                handover and AI input builder, audit and Danish text, with unit tests
supabase/
  migrations/   Schema, triggers, RLS, RPCs, pg_cron job
  functions/    push-alert edge function
  seed.sql      Two wards, twelve beds, eight demo patients
```

## Running it locally

Needs Node 20+ and pnpm 9.

```bash
pnpm install
pnpm exec supabase login
pnpm exec supabase link --project-ref <your-project-ref>
pnpm exec supabase db push --include-seed
```

Copy `.env.example` to `.env.local` in `apps/web` and to `.env` in `apps/simulator`, then fill in your project URL and keys. The simulator uses the secret key, so keep it out of the browser app.

```bash
pnpm dev        # http://localhost:3000
pnpm simulate   # readings every 5 s for patients on monitors
```

Sign up, then make yourself an admin in the SQL editor:

```sql
update public.profiles set role = 'admin' where id = '<your user id>';
```

### AI handover draft

Set `ANTHROPIC_API_KEY` in `apps/web/.env.local`. It is read on the server only. Without it, everything else works and the button explains that AI drafting isn't set up.

### Push notifications

Generate a VAPID key pair (`npx web-push generate-vapid-keys`), put the public key in `apps/web/.env.local` as `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, and fill `supabase/functions/.env` from its `.env.example`. Then:

```bash
pnpm exec supabase db push
pnpm exec supabase secrets set --env-file supabase/functions/.env
pnpm exec supabase functions deploy push-alert
```

Tell the database where the function lives, in the SQL editor:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<PUSH_WEBHOOK_SECRET from supabase/functions/.env>', 'push_webhook_secret');
```

Until both secrets exist the trigger does nothing, so setups without push still work. On iPhone, push works only after "Add to Home Screen".

### Docker

```bash
pnpm docker:up     # web on http://localhost:3000 plus the simulator
pnpm docker:down
```

Or pull the published images: `fotisdev/wardwatch-web` and `fotisdev/wardwatch-simulator`. Build args come from `apps/web/.env.local` and the simulator reads `apps/simulator/.env`. The web image uses Next.js standalone output and runs as a non-root user.

## Tests and CI

```bash
pnpm test                      # Vitest
pnpm build && pnpm test:e2e    # Playwright against the production build
```

The first e2e run needs `pnpm --filter @wardwatch/web exec playwright install chromium`. The e2e tests cover signed-out behaviour, the language switch and the PWA files, so they run without a database.

On every push, GitHub Actions runs typecheck, lint, unit tests and the build, then Playwright against that build, builds both Docker images and checks that the web container serves the login page. On `main` it publishes the images to Docker Hub. CI uses placeholder Supabase values and never touches a real project.

## Clinical rules

| NEWS2 | Alert | Minimum observations | Acknowledge within |
|---|---|---|---|
| 0 | none | every 12 hours | |
| 1–4 | none | every 4 hours | |
| a single parameter scores 3 | medium | hourly | 30 min |
| 5–6 | high | hourly | 15 min |
| 7 or more | critical | continuous | 5 min |

Each patient has at most one active alert, and a higher score escalates it. Supplemental oxygen adds 2 points and any level of consciousness other than *alert* adds 3. SpO₂ scale 2 (for patients with hypercapnic respiratory failure) is not modelled.

WardWatch is a portfolio project. It is not a medical device and has not been clinically validated.
