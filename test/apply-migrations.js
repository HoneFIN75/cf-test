import { applyD1Migrations, env } from "cloudflare:test";

// Ajetaan ennen jokaista testitiedostoa: sama skeema kuin tuotannossa.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
