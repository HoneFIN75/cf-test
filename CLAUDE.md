# Instructions for the AI assistant (cf-test)

**Talk to the user in Finnish. Everything written into the system is English**: code, comments,
identifiers, database schema, commit messages, branch names, PRs and documentation.
Do not invent or assume: check the Cloudflare docs (docs tool) and the code.

## Rules
- Never push to `main`. Create a branch, push, and ask the user to open a PR.
- Every change gets a test that fails without the change and passes with it.
- Before pushing, run `npm test` and `npm audit --audit-level=moderate`. Both must be clean.
- In the same change, update `CHANGELOG.md` (*Unreleased*), and `README.md` / `SECURITY.md` when relevant.
- Database schema: new file `migrations/000N_description.sql`. Never edit applied migrations.
  A migration must also work while the old code version is still running (add; do not drop/rename in the same release).
- User input: validate on the server, SQL only via `prepare().bind()`, HTML only via `escapeHtml()`.
- UI text only via `t(locale, key)` with keys in **both** `locales/fi.json` and `locales/en.json`.
  Finnish is the default UI language. User-entered data is never translated.
- No secrets in code or `wrangler.jsonc`. Secrets: `wrangler secret put` (and separately for previews).
- New dependency only for a stated reason; record the reason in the PR. Install scripts are allowed
  (`allowScripts`) only for known packages.
- Do not delete Cloudflare resources (Worker, D1) without the user's explicit permission.
- Renaming the CI job changes the required status check: tell the user to update the `main-suojaus` ruleset.

## Useful
- Production: https://cf-test.rikman.workers.dev, database `testi-db`
- Previews: database `testi-db-preview` (`wrangler.preview-migrations.jsonc`), protected by Cloudflare Access
- Adding/updating dependencies: use npm 11 (`npx npm@11 i …`). npm 10 `npm install` fails on this
  dependency tree; `npm ci` works with both.
