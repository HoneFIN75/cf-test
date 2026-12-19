# Security

The review is done with this checklist for every significant change.
Status: ✅ in place · ⚠️ known gap · ➖ not applicable to this app.

## Review 2026-12-19 (version 0.3.0)

| # | Area | Requirement | Implementation | Test | Status |
|---|---|---|---|---|---|
| 1 | Input validation | Everything validated on the server: type, length, forbidden characters | `validateMessage()` (returns translation keys); CHECK constraints in the database | 6 unit tests + 400 test | ✅ |
| 2 | SQL injection | Parameterised queries only | `prepare().bind()` everywhere | `SQL injection…` | ✅ |
| 3 | XSS | All output escaped; CSP blocks inline scripts | `escapeHtml()` incl. translated texts; CSP `default-src 'none'` | `XSS…`, `escapeHtml` | ✅ |
| 4 | CSRF | POST only from a same-origin form | `Origin` matches, or Origin missing/`null` and `Sec-Fetch-Site: same-origin` (`same-site` is not enough) | 6 CSRF tests | ✅ |
| 5 | Security headers | CSP, nosniff, Referrer-Policy `same-origin`, frame-ancestors, Permissions-Policy, COOP | `SECURITY_HEADERS` on every response, errors included | `GET /`, 404 test | ✅ |
| 6 | Request size | Limited | 4 KB, 413 | 413 test | ✅ |
| 7 | Content type | Form data only for POST | 415 otherwise | 415 test | ✅ |
| 8 | Error messages | No internal details to users | Generic 500 message, details to the log | – | ✅ |
| 9 | Secrets | Not in code or repo | No secrets; `.gitignore` blocks `.dev.vars`/`.env` | – | ✅ |
| 10 | Dependencies | No known vulnerabilities; updates tracked | `npm audit` in CI, weekly Dependabot | CI | ✅ |
| 11 | Supply chain | Install scripts only for approved packages; Actions pinned to SHA | `allowScripts` (esbuild, workerd); SHA pinning | – | ✅ |
| 12 | Least privilege | CI read-only | `permissions: contents: read`, `persist-credentials: false` | – | ✅ |
| 13 | Environment separation | Previews never touch production data | Separate `testi-db-preview` | – | ✅ |
| 14 | Spam / load | Bots and mass posting blocked | Honeypot field only | honeypot test | ⚠️ |
| 15 | Preview URLs | Not public while unfinished | **Cloudflare Access** on preview URLs: group *Ylläpitäjät*, OTP or passkey, 24 h session | verified manually 2026-12-19 | ✅ |
| 16 | Personal data (GDPR) | Users told what is stored; retention; deletion on request | Privacy notice `/privacy` (fi/en) linked under the form and in the footer; messages deleted automatically after 12 months (daily cron); deletion requests by email to the controller | privacy + retention tests (break-tested) | ✅ |
| 17 | Authentication | – | No login or admin functions in the app itself | – | ➖ |
| 18 | Data location | Data in the EU | D1 `jurisdiction: eu` | – | ✅ |
| 19 | Language cookie | Minimal, not readable by scripts, only accepted values | `lang` cookie: `HttpOnly; Secure; SameSite=Lax`, values `fi`/`en` only, others ignored | i18n tests | ✅ |

### Known gaps and follow-up

- **#14** Before real use: Cloudflare Turnstile (bot check) and/or a per-IP Rate Limiting binding. Check free-plan availability.

### Incident 0.1.0: form did not work in the browser

`Referrer-Policy: no-referrer` made the browser send `Origin: null` from our own form, and the CSRF
check rejected every message (403). Tests did not catch it because they set the Origin header
themselves instead of simulating browser behaviour.
Fix in 0.1.1: `same-origin` policy and a `Sec-Fetch-Site` check. Regression tests added.
**Lesson:** the combined effect of security headers and CSRF checks is always tried in a real
browser on the Preview URL before merging.

## How the review is done

1. Go through the table against the change. New feature → new row if needed.
2. For every ✅ row with a test: confirm the test fails if the protection is removed
   (done in 0.1.0 for escaping and CSRF; in 0.2.0 for translation-key parity).
3. `npm audit --audit-level=moderate` → 0 findings.
4. **Try every form and feature on the Preview URL in a real browser** (automated tests do not see browser behaviour).
5. Update the date, version and statuses. Record the change in `CHANGELOG.md`.
