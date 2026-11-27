// Runs the DB suite only against the pinned Neon test database; it never drops or truncates it.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertSafeDatabase } from "./lib/db-guard.mjs";

assertSafeDatabase(process.env.TEST_DATABASE_URL, {
  action: "test:db",
  urlLabel: "TEST_DATABASE_URL",
  allowedHost: process.env.NEON_TEST_DATABASE_HOST,
  expectedDatabase: "neondb_test",
});

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const vitest = path.join(root, "node_modules", "vitest", "vitest.mjs");
const result = spawnSync(process.execPath, [vitest, "run"], {
  stdio: "inherit",
  env: { ...process.env, IMPORT_E2E_VERIFIED: "1" },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
