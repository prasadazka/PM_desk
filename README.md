# PM Desk

AZKASHINE's internal project management and maintenance tracker. Tracks delivery
progress, interim deadlines, budgets, tickets and AMC upkeep across client
projects.

Internal tool, invite-only: **there is no public signup and no self-service
password reset.** Accounts are created from inside the app by an admin or a
manager, who hands over a one-time temporary password.

## Stack

| | |
|---|---|
| API | NestJS · Prisma · SQLite (WAL) · REST at `/api/v1` |
| Web | Vite · React · TypeScript · TanStack Query · Tailwind |
| Auth | JWT access token (15 min, in memory) + rotating refresh token (httpOnly cookie) |
| Jobs | `node-cron` in the API process — no Redis, no queue |

Chosen for ~50–100 users and a few dozen writes a day. The database is one
file; everything runs on one box.

## Layout

```
apps/api/        NestJS API
  prisma/        schema, migrations, seed
  scripts/       database backup
apps/web/        React SPA
packages/types/  roles, capabilities and DTO types shared by both
```

`packages/types` is the single definition of roles and capabilities. The API
validates against it and the UI reads the same list, so the two cannot drift.

## Getting started

```bash
pnpm install

# API config — generate a JWT secret, then review the file
cp apps/api/.env.example apps/api/.env
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

pnpm --filter @pm-desk/types build   # both apps import this
pnpm db:migrate                      # creates the SQLite file
pnpm db:seed                         # creates the first admin, prints its password

pnpm dev                             # API on :3000, web on :5173
```

The seed prints the bootstrap admin's temporary password **once**. Sign in with
it at <http://localhost:5173> and set a real password; every other account is
created from the People screen.

In development the web app proxies `/api` to the API, so the two are same-origin
and the refresh cookie behaves exactly as it will in production.

API docs (development only): <http://localhost:3000/api/v1/docs>

## Scripts

| Command | Does |
|---|---|
| `pnpm dev` | Both apps, watch mode |
| `pnpm build` | types → API → web |
| `pnpm typecheck` | Every package |
| `pnpm db:migrate` | Create and apply a migration |
| `pnpm db:seed` | Bootstrap admin and starter teams (safe to re-run) |
| `pnpm db:studio` | Browse the database |
| `pnpm db:backup` | `VACUUM INTO` snapshot, prunes past 30 days |
| `pnpm test:e2e` | Browser tests against the running app |

## Tests

`apps/web/e2e/` drives the real app in Chromium — 42 tests covering sign-in,
the forced password change, people, teams, what each role is shown, and the
phone and desktop layouts.

```bash
pnpm --filter @pm-desk/web exec playwright install chromium   # once

# The suite signs in as the seeded admin. The password is read from the
# environment and deliberately not committed.
PMDESK_ADMIN_PASSWORD='your-admin-password' pnpm test:e2e
PMDESK_ADMIN_PASSWORD='your-admin-password' pnpm --filter @pm-desk/web test:e2e:ui
```

On Windows PowerShell:

```powershell
$env:PMDESK_ADMIN_PASSWORD = 'your-admin-password'; pnpm test:e2e
```

It reuses the dev servers if they are up and starts them if not. Selectors are
roles, labels and accessible names rather than CSS, so the suite doubles as an
accessibility check: if Playwright cannot find a control by its name, a screen
reader could not announce it either.

Two things to know:

- The specs share one SQLite database and run single-file, in order. They create
  accounts with unique emails (`member.<stamp>@…`), which are safe to delete
  afterwards.
- Sign-in is throttled to 10 per minute by default, which a browser suite blows
  through. `apps/api/.env` raises `LOGIN_RATE_LIMIT` for local runs only —
  `.env.example` keeps the production values.

## Roles

Guards check **capabilities**, never roles, so a role can be re-pointed without
touching a controller. `packages/types/src/rbac.ts` holds the mapping.

| Role | Can |
|---|---|
| **Admin** | Everything, including creating admins, managers and finance logins, and deactivating accounts |
| **Manager** | Create and manage **team member** logins, manage teams and clients, run projects, view budgets, log client tickets |
| **Finance** | Read the portfolio, manage budgets and invoices, no project edits |
| **Member** | Their own projects: update progress, close out milestones, raise and work tickets, add notes |

Two rules sit above the capability check:

- **Role escalation** — `user.create` lets a manager add members, not peers.
  `ASSIGNABLE_ROLES` decides who can hand out which role, enforced in
  `UsersService`.
- **Last admin** — the only active admin cannot be demoted or deactivated, and
  nobody can deactivate themselves.

## How sessions work

1. **Login** returns a short-lived access token in the body and sets a rotating
   refresh token as an httpOnly cookie scoped to `/api/v1/auth`.
2. The access token lives **in memory only** — never `localStorage` — so an XSS
   bug cannot walk off with a long-lived credential. A page reload recovers the
   session from the cookie.
3. **Every refresh rotates.** Presenting an already-rotated token means the
   cookie leaked, so all of that user's sessions are revoked and the attempt is
   logged.
4. **`tokenVersion`** on the user row is bumped on deactivate, password reset
   and role change. The JWT carries it, so those actions kill live tokens on the
   next request instead of up to 15 minutes later.
5. **`mustChangePassword`** blocks every route but `/auth/me`, `/auth/password`
   and `/auth/logout`, so a temporary password cannot be used to do work.
6. Five failed attempts lock the account for 15 minutes. A manager can clear the
   lock without touching the password.

## Backups

The database is a single file, so this is the one real operational risk. The
backup script uses `VACUUM INTO`, which takes a consistent copy while the app
keeps running — a plain file copy cannot promise that with WAL active.

```cron
0 2 * * *  cd /srv/pm-desk/apps/api && pnpm db:backup
```

## SQLite constraints worth knowing

These shape the schema, and new models should follow the same rules:

- **No native enums.** Roles, statuses and actions are plain strings validated
  against the constants in `packages/types`.
- **Money is integers in the minor unit** (paise), never floats.
- **No `mode: 'insensitive'`** on Prisma filters. Not needed — SQLite's `LIKE`
  is already case-insensitive for ASCII.
- **Soft deletes** via `deletedAt`, so history still resolves.
- Writes serialise. At this volume that is invisible; `busy_timeout` makes a
  concurrent write wait rather than fail.

## Built so far

- [x] Sign-in, sessions, lockout, forced password change
- [x] Capability-based access control
- [x] People: create logins, edit, deactivate, reset password, clear lockout
- [x] Teams with leads and membership
- [x] Append-only audit log
- [ ] Clients, projects, milestones, progress
- [ ] Budget, invoices
- [ ] Tickets (team + manually logged client requests)
- [ ] Notes, links, file attachments
- [ ] Maintenance contracts, recurring checks, nightly sweep
- [ ] Dashboards and reports
