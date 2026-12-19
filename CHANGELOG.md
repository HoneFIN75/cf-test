# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning: [SemVer](https://semver.org/).

## [Unreleased]

## [0.4.0] – 2026-12-19

### Added
- **Sign-in:** the whole app is behind Cloudflare Access (production and previews). Identity from
  `src/auth.js` (same module as user-management: `ctx.access`, or the verified `Cf-Access-Jwt-Assertion`
  JWT on preview URLs; fail closed). Settings `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`.
- **Roles from user-management** (`src/access.js`, service binding `USER_MANAGEMENT` → `AccessApi`,
  `props.app = "cf-test"`): Viewer reads, Editor also writes, Administrator also deletes messages.
  No role → "No access" page. user-management unreachable → 503 (fail closed).
- Administrators can delete messages (`POST /messages/<id>/delete`, logged as `message.deleted` with the id).
- Signed-in name and role on the page, and a **Sign out** link (`/cdn-cgi/access/logout`).
- The language switch works on every page.

### Changed
- The name of a message comes from the sign-in (user-management's display name), not from the form:
  nobody can post in someone else's name. The name field and the honeypot are gone (no anonymous posting).
- Privacy notice: messages are visible only to users with access; Cloudflare Access processes the email
  for signing in, the guestbook does not store it.
- `/api/messages` needs a role too.

### Security
- 70 tests in total, 25 more than before (roles, identity incl. forged/expired JWTs, fail closed). Break-tested: write needs Editor,
  delete needs Administrator, read needs a role, fail closed when user-management is down, name from
  the sign-in, CSRF on delete.

## [0.3.0] – 2026-12-19

### Added
- Privacy notice `/privacy` in Finnish and English: controller, data stored, purpose, legal basis,
  public visibility, retention, location, rights. Linked under the form and in the footer.
- Notice under the form that names and messages are public.
- Retention: messages older than 12 months are deleted by a daily Cron Trigger (`17 3 * * *`).
- Settings `PRIVACY_CONTROLLER` and `PRIVACY_CONTACT`.
- 4 new tests (privacy page fi/en, front-page notice, retention clean-up).

## [0.2.0] – 2026-12-19

### Added
- UI in two languages: Finnish (default) and English. Language switch on the page,
  choice stored in an `HttpOnly; Secure; SameSite=Lax` cookie. Texts in `locales/fi.json` and `locales/en.json`.
- Dates shown in Helsinki time and formatted per language.
- 15 i18n tests: identical keys and placeholders in both languages, default language,
  cookie handling, translated validation errors.

### Changed
- All code, comments, documentation and CI in English (project language policy).
- `validateMessage()` returns translation keys with parameters instead of Finnish text.
- `docs/TURVALLISUUS.md` → `SECURITY.md`.
- CI job renamed `Testit ja tarkistukset` → `Tests and checks` (required status check in the ruleset must be updated).

### Security
- Preview URLs protected with Cloudflare Access (group *Ylläpitäjät*, OTP or passkey).

## [0.1.1] – 2026-12-19

### Fixed
- Form submission always returned "Pyyntö hylätty" (403) in the browser: `Referrer-Policy: no-referrer`
  made the browser send `Origin: null`. Policy changed to `same-origin`; the CSRF check also accepts
  `Sec-Fetch-Site: same-origin`. 5 regression tests.
- Worker name `testi` → `cf-test` to match the Cloudflare Workers Builds connection
  (URL https://cf-test.rikman.workers.dev). Database names unchanged.

## [0.1.0] – 2026-12-19

### Added
- Guestbook: form, message list, JSON API `/api/messages`, health check `/health`.
- D1 migration `0001_create_messages.sql`; separate databases for production and previews (EU).
- Tests (21): validation, XSS, SQL injection, CSRF, size limits, headers, routes.
- CI (GitHub Actions): `npm ci`, `npm audit`, tests, build check. Dependabot.
- Documentation: README, security review, CLAUDE.md.
