// Applies the baseline schema/migrations and synthetic fixtures without deleting any data.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "@neondatabase/serverless";
import { assertSafeDatabase } from "./lib/db-guard.mjs";
import { seedSynthetic, SYNTHETIC_ACCOUNTS } from "./lib/seed-synthetic.mjs";

const test = process.argv.includes("--test");
const connectionString = test ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
const host = test ? process.env.NEON_TEST_DATABASE_HOST : process.env.NEON_DEV_DATABASE_HOST;
const database = test ? "neondb_test" : "neondb";
const action = test ? "db:setup:test" : "db:setup:dev";
assertSafeDatabase(connectionString, {
  action,
  urlLabel: test ? "TEST_DATABASE_URL" : "DATABASE_URL",
  allowedHost: host,
  expectedDatabase: database,
});

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pool = new Pool({ connectionString });
try {
  const schema = await readFile(path.join(root, "db", "schema.sql"), "utf8");
  await pool.query(schema);

  const migration = spawnSync(process.execPath, [path.join(root, "scripts", "migrate.mjs")], {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      NEON_DEV_DATABASE_HOST: host,
      NEON_MIGRATION_DATABASE_NAME: database,
      ALLOW_REMOTE_DB: "",
    },
  });
  if (migration.status !== 0) throw new Error(`Migrations failed for ${database}`);

  const counts = await pool.query(`
    SELECT (SELECT count(*)::int FROM users) AS owners,
           (SELECT count(*)::int FROM cards) AS cards,
           (SELECT count(*)::int FROM better_auth_user) AS auth_users
  `);
  const { owners, cards, auth_users: authUsers } = counts.rows[0];
  if (owners === 0 && cards === 0 && authUsers === 0) {
    await seedSynthetic(pool);
    console.log(`seeded ${database} with synthetic accounts and cards`);
  } else {
    const ids = SYNTHETIC_ACCOUNTS.map((account) => account.id);
    const existing = await pool.query("SELECT id FROM better_auth_user WHERE id = ANY($1)", [ids]);
    if (existing.rows.length !== ids.length) {
      throw new Error(`Refusing to seed non-empty ${database}; no rows were changed. Verify the approved empty Neon branch.`);
    }
    const fixtures = await pool.query("SELECT count(*)::int AS count FROM cards WHERE tcg_id LIKE 'syn-%'");
    if (fixtures.rows[0].count < 14) {
      throw new Error(`Synthetic fixtures in ${database} are incomplete; no rows were changed. Review the database before retrying.`);
    }
    console.log(`${database} already has the complete synthetic account set; no fixture changes made`);
  }
} catch {
  console.error(`Setup failed for isolated database ${database} on approved Neon host ${host}. Check local DNS/network access and database readiness; no destructive reset is performed.`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
