# Muutosloki

Muoto: [Keep a Changelog](https://keepachangelog.com/fi/1.1.0/), versiointi: [SemVer](https://semver.org/lang/fi/).

## [Julkaisematon]

### Korjattu
- Workerin nimi `testi` → `cf-test` vastaamaan Cloudflaren Workers Builds -liitosta (osoite https://cf-test.rikman.workers.dev). Tietokantojen nimet ennallaan.

## [0.1.0] – 2026-12-19

### Lisätty
- Vieraskirja: lomake, viestilista, JSON-rajapinta `/api/messages`, terveystarkistus `/health`.
- D1-migraatio `0001_create_messages.sql`; erilliset kannat tuotannolle ja previewille (EU).
- Testit (21 kpl): validointi, XSS, SQL-injektio, CSRF, kokorajat, otsakkeet, reitit.
- CI (GitHub Actions): `npm ci`, `npm audit`, testit, koontitarkistus. Dependabot.
- Dokumentaatio: README, turvallisuustarkastus, CLAUDE.md.
