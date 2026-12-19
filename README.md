# cf-test – Guestbook

Practice and template project for building Cloudflare apps "by the book":
version control, tests, security review, automatic deployment, documentation and i18n.

| | |
|---|---|
| Production | https://cf-test.rikman.workers.dev (public) |
| Preview | one URL per branch (shown in the build log / PR), **protected by Cloudflare Access** |
| Platform | Cloudflare Workers (free plan) + D1 (SQLite) |
| Databases | `testi-db` (production), `testi-db-preview` (previews) – both in the EU jurisdiction |
| UI languages | Finnish (default), English |

## What the app does

A guestbook: a form (name + message) and a list of the 20 latest messages.

| Route | Method | Description |
|---|---|---|
| `/` | GET | Messages; the form for Editors, delete buttons for Administrators. `?lang=fi\|en` on any page sets the language |
| `/messages` | POST | Stores a message (form), redirects to the front page (303) |
| `/messages/<id>/delete` | POST | Deletes a message (Administrator) |
| `/api/messages` | GET | Messages as JSON (any role) |
| `/privacy` | GET | Privacy notice (fi/en) |
| `/health` | GET | Health check `{"status":"ok"}` |
| `/style.css` | GET | Styles |

Limits: name 1–50 characters, message 1–500 characters, request at most 4 KB.
Retention: messages are deleted after 12 months by a daily Cron Trigger (uses 1 of the 5 free cron triggers).

## Sign-in and roles

The whole app is behind Cloudflare Access. Who may do what is managed in
[user-management](https://user-management.rikman.workers.dev) (app `cf-test`):

| Role | Can |
|---|---|
| Viewer (*Katselija*) | read messages |
| Editor (*Muokkaaja*) | read and write |
| Administrator (*Ylläpitäjä*) | read, write and delete |

`src/auth.js` (identity) and `src/access.js` (roles) are the template modules for new apps.
Previews call the production user-management (Cloudflare limitation): real roles.

## Languages (i18n)

- Everything in code, docs, commits and the database schema is **English**.
- The **UI defaults to Finnish**; users can switch to English. The choice is stored in an
  `HttpOnly; Secure; SameSite=Lax` cookie `lang`. `Accept-Language` is deliberately ignored.
- All UI texts live in `locales/fi.json` and `locales/en.json`. No UI text is hard-coded.
- `t(locale, key, params)` throws on a missing key; tests check that both files have the same keys
  and placeholders, so a missing translation fails CI.
- Dates are shown in Helsinki time and formatted per language (`19.12.2026 klo 12.05` / `19 Dec 2026, 12:05`).
- User-entered data (names, messages) is never translated.

## Data model

`migrations/0001_create_messages.sql` (its comment is in Finnish; applied migrations are never edited)

| Column | Type | Notes |
|---|---|---|
| id | INTEGER | primary key |
| name | TEXT | 1–50 characters (CHECK) |
| message | TEXT | 1–500 characters (CHECK) |
| created_at | TEXT | ISO 8601, UTC |

Schema changes are **always a new migration file** (`0002_…sql`).

## Workflow

```
branch → push → Cloudflare Preview + GitHub CI (tests, audit) → pull request → review → merge to main → production deploy
```

1. `git switch -c descriptive-name`
2. Change + tests → `npm test`
3. Push → PR. CI must be green; check the Preview URL in a real browser.
4. Merge to main → Cloudflare runs migrations and deploys.

`main` is protected (ruleset `main-suojaus`): PR required, required status check **Tests and checks**, no force pushes or deletion.

## Local development

Requires Node 22. Use npm 11 for installing or updating dependencies (`npm install -g npm@11`).

```sh
npm ci                     # install from lockfile
npm test                   # tests (local D1, never touches the cloud)
npm run db:migrate:local   # local database for wrangler dev
npm run dev                # http://localhost:8787
```

## Deployment (Cloudflare Workers Builds)

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `npm test` |
| Deploy command | `npm run deploy` (migrations → `wrangler deploy`) |
| Preview command | `npm run preview` (preview DB migrations → `wrangler preview`) |

If a test fails, the deployment stops and the previous version stays live.

**Rollback:** Cloudflare → Workers & Pages → cf-test → Deployments → previous version → Rollback,
or *Revert* the PR on GitHub. Note: a rollback does not undo database migrations.

## Documents

- [SECURITY.md](SECURITY.md) – security requirements and review results
- [CHANGELOG.md](CHANGELOG.md) – change log
- [CLAUDE.md](CLAUDE.md) – instructions for the AI assistant in this repo
