# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning: [SemVer](https://semver.org/).

## [Unreleased]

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
