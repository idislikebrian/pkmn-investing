// Rebuilds the LOCAL databases from db/schema.sql + db/migrations and seeds synthetic data.
// The targets are hard-coded to the Docker database: this script ignores DATABASE_URL and
// has no override, because it drops databases.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "@neondatabase/serverless";
import { configureNeonForLocal } from "../src/lib/neon-local.mjs";
import { seedSynthetic, SYNTHETIC_ACCOUNTS, SYNTHETIC_PASSWORD } from "./lib/seed-synthetic.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = "postgres://pkmn_dev:pkmn_dev@localhost:55432";

if (!configureNeonForLocal(`${base}/postgres`)) throw new Error("local database URL expected");

async function withPool(database, run) {
  const pool = new Pool({ connectionString: `${base}/${database}` });
  try {
    return await run(pool);
  } finally {
    await pool.end();
  }
}

/** The proxy can accept connections a moment after the container reports "running". */
async function waitForDatabase() {
  for (let attempt = 1; ; attempt++) {
    try {
      await withPool("postgres", (pool) => pool.query("SELECT 1"));
      return;
    } catch (error) {
      if (attempt >= 20) {
        throw new Error(`Local database unreachable. Run "npm run db:local:up" first. (${error.message ?? error.type})`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

await waitForDatabase();
const schema = await readFile(path.join(root, "db", "schema.sql"), "utf8");

for (const database of ["pkmn_dev", "pkmn_test"]) {
  await withPool("postgres", async (pool) => {
    await pool.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await pool.query(`CREATE DATABASE ${database}`);
  });
  await withPool(database, (pool) => pool.query(schema));
  const migrate = spawnSync(process.execPath, [path.join(root, "scripts", "migrate.mjs")], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: `${base}/${database}` },
  });
  if (migrate.status !== 0) throw new Error(`migrations failed for ${database}`);
  console.log(`ready  ${database}`);
}

await withPool("pkmn_dev", seedSynthetic);
console.log(`seeded pkmn_dev. Synthetic accounts (password "${SYNTHETIC_PASSWORD}"):`);
for (const account of SYNTHETIC_ACCOUNTS) console.log(`  ${account.email}  ${account.summary}`);
