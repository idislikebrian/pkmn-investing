// Creates one persistent, synthetic-only EXP review account on the guarded pkmn-dev database.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { Pool } from "@neondatabase/serverless";
import { assertSafeDatabase } from "./lib/db-guard.mjs";
import { EXP_REVIEW_HOLDINGS } from "./lib/seed-synthetic.mjs";

const HOST = "ep-solitary-glitter-bbq1p6o8-pooler.c-15.us-east-1.aws.neon.tech";
const DATABASE = "neondb";
const USER_ID = "synthetic-exp-review";
const EMAIL = "exp-review@synthetic.test";
const NAME = "EXP Review Synthetic";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const credentialsPath = path.join(root, ".exp-review-login.txt");

assertSafeDatabase(process.env.DATABASE_URL, {
  action: "db:seed:exp-review",
  urlLabel: "DATABASE_URL",
  allowedHost: HOST,
  expectedDatabase: DATABASE,
});

async function loadOrCreatePassword() {
  try {
    const text = await readFile(credentialsPath, "utf8");
    const record = JSON.parse(text);
    if (record.email !== EMAIL || typeof record.password !== "string" || record.password.length < 32) {
      throw new Error("The local EXP review credential file has an unexpected format; it was not changed.");
    }
    await chmod(credentialsPath, 0o600);
    return { password: record.password, created: false };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const password = randomBytes(32).toString("base64url");
  const content = `${JSON.stringify({ url: "http://localhost:3100/login", email: EMAIL, password }, null, 2)}\n`;
  try {
    await writeFile(credentialsPath, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") return loadOrCreatePassword();
    throw error;
  }
  await chmod(credentialsPath, 0o600);
  return { password, created: true };
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let client;
try {
  client = await pool.connect();
  await client.query("BEGIN");

  const identity = await client.query(
    `SELECT id, email FROM better_auth_user WHERE id = $1 OR email = $2`,
    [USER_ID, EMAIL],
  );
  if (identity.rows.some((row) => row.id !== USER_ID || row.email !== EMAIL)) {
    throw new Error("A conflicting identity already uses the reserved synthetic EXP review ID or email.");
  }

  const credentials = await loadOrCreatePassword();
  if (identity.rows.length === 0) {
    await client.query("INSERT INTO better_auth_user (id, name, email) VALUES ($1, $2, $3)", [USER_ID, NAME, EMAIL]);
  }
  const accountId = `${USER_ID}-credential`;
  const existingAccount = await client.query(
    `SELECT "userId", "accountId", "providerId" FROM better_auth_account WHERE id = $1`,
    [accountId],
  );
  if (existingAccount.rows.length > 1 || existingAccount.rows.some((row) =>
    row.userId !== USER_ID || row.accountId !== USER_ID || row.providerId !== "credential")) {
    throw new Error("A conflicting credential identity exists for the synthetic EXP review account.");
  }
  if (existingAccount.rows.length === 0) {
    const passwordHash = await hashPassword(credentials.password);
    await client.query(
      `INSERT INTO better_auth_account (id, "userId", "accountId", "providerId", password)
       VALUES ($1, $2, $2, 'credential', $3)`,
      [accountId, USER_ID, passwordHash],
    );
  } else if (credentials.created) {
    const passwordHash = await hashPassword(credentials.password);
    await client.query(`UPDATE better_auth_account SET password = $2, "updatedAt" = now() WHERE id = $1`, [accountId, passwordHash]);
  }

  let owner = await client.query("SELECT id FROM users WHERE better_auth_user_id = $1", [USER_ID]);
  if (owner.rows.length === 0) {
    owner = await client.query(
      "INSERT INTO users (better_auth_user_id, email) VALUES ($1, $2) RETURNING id",
      [USER_ID, EMAIL],
    );
  }
  if (owner.rows.length !== 1) throw new Error("The synthetic EXP review account has an ambiguous owner row.");

  const existingCards = await client.query("SELECT count(*)::int AS count FROM cards WHERE user_id = $1", [owner.rows[0].id]);
  const count = existingCards.rows[0].count;
  if (count === 0) {
    for (const holding of EXP_REVIEW_HOLDINGS) {
      await client.query(
        `INSERT INTO cards (user_id, tcg_id, name, set_name, card_number, variant, rarity, quantity,
                            condition, graded, grading_company, grade, current_market_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [owner.rows[0].id, ...holding],
      );
    }
  } else if (count !== EXP_REVIEW_HOLDINGS.length) {
    throw new Error("The synthetic EXP review account has a partial card fixture; no holdings were changed.");
  }

  const verify = await client.query(
    `SELECT count(*)::int AS rows, coalesce(sum(quantity), 0)::int AS copies,
            count(*) FILTER (WHERE set_name IS NULL OR btrim(set_name) = '')::int AS unknown_sets
       FROM cards WHERE user_id = $1`,
    [owner.rows[0].id],
  );
  const actual = verify.rows[0];
  if (actual.rows !== EXP_REVIEW_HOLDINGS.length || actual.copies !== 25 || actual.unknown_sets !== 1) {
    throw new Error("The synthetic EXP review fixture did not match its expected rows, copies, and Unknown coverage.");
  }
  const fixtureRows = await client.query(
    "SELECT tcg_id, variant, quantity FROM cards WHERE user_id = $1",
    [owner.rows[0].id],
  );
  const sortFixtureRows = (rows) => rows
    .map((row) => [row.tcg_id, row.variant, Number(row.quantity)])
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const expectedRows = EXP_REVIEW_HOLDINGS.map((holding) => ({ tcg_id: holding[0], variant: holding[4], quantity: holding[6] }));
  assert.deepEqual(sortFixtureRows(fixtureRows.rows), sortFixtureRows(expectedRows));

  await client.query("COMMIT");
  const mode = (await stat(credentialsPath)).mode & 0o777;
  if (mode !== 0o600) throw new Error("The local credential file permissions are not private (0600).");
  console.log("Persistent synthetic EXP review account is ready in pkmn-dev/neondb.");
  console.log("Local sign-in instructions are in the ignored .exp-review-login.txt file (mode 0600).");
} catch (error) {
  if (client) await client.query("ROLLBACK").catch(() => {});
  console.error(error.message?.includes("DNS") || error.cause?.code === "ENOTFOUND"
    ? "Could not reach the approved pkmn-dev Neon host. No production database was used."
    : error.message?.trim() || "Could not provision the synthetic EXP review account; verify local Neon connectivity and database readiness.");
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
