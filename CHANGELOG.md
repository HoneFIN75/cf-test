# Muutosloki

Muoto: [Keep a Changelog](https://keepachangelog.com/fi/1.1.0/), versiointi: [SemVer](https://semver.org/lang/fi/).

## [Julkaisematon]

## [0.1.1] – 2026-12-19

### Korjattu
- Lomakkeen lähetys palautti selaimessa aina "Pyyntö hylätty" (403): `Referrer-Policy: no-referrer` sai selaimen lähettämään `Origin: null`. Politiikaksi `same-origin`; CSRF-tarkistus hyväksyy lisäksi `Sec-Fetch-Site: same-origin`. 5 regressiotestiä.
- Workerin nimi `testi` → `cf-test` vastaamaan Cloudflaren Workers Builds -liitosta (osoite https://cf-test.rikman.workers.dev). Tietokantojen nimet ennallaan.

## [0.1.0] – 2026-12-19

### Lisätty
- Vieraskirja: lomake, viestilista, JSON-rajapinta `/api/messages`, terveystarkistus `/health`.
- D1-migraatio `0001_create_messages.sql`; erilliset kannat tuotannolle ja previewille (EU).
- Testit (21 kpl): validointi, XSS, SQL-injektio, CSRF, kokorajat, otsakkeet, reitit.
- CI (GitHub Actions): `npm ci`, `npm audit`, testit, koontitarkistus. Dependabot.
- Dokumentaatio: README, turvallisuustarkastus, CLAUDE.md.
