import { Pool, type PoolClient } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";
import { getDashboardData } from "./dashboard";
import { buildExposure, getExposureHoldings, selectHoldings } from "./exposure";
import { findOwnerUserId, getOwnerUserId } from "./owner";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeIfDatabase = databaseUrl ? describe : describe.skip;

async function withRollback(run: (client: PoolClient, suffix: string) => Promise<void>) {
  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await run(client, `cob842-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
}

async function createAccount(client: PoolClient, id: string) {
  await client.query(`INSERT INTO better_auth_user (id, name, email) VALUES ($1, 'Exposure Test', $2)`, [id, `${id}@synthetic.local`]);
  return getOwnerUserId(client, id, `${id}@synthetic.local`);
}

describeIfDatabase("exposure database contract", () => {
  it("keeps two accounts apart, including a printing they both hold", () =>
    withRollback(async (client, suffix) => {
      const first = await createAccount(client, `${suffix}-first`);
      const second = await createAccount(client, `${suffix}-second`);
      await client.query(
        `INSERT INTO cards (user_id, tcg_id, name, set_name, quantity) VALUES
           ($1, 'syn-shared', 'Shared', 'Common Ground', 2), ($1, 'syn-a', 'First Only', 'First Set', 1),
           ($2, 'syn-shared', 'Shared', 'Common Ground', 9), ($2, 'syn-b', 'Second Only', 'Second Set', 4)`,
        [first, second],
      );

      const a = await getExposureHoldings(client, (await findOwnerUserId(client, `${suffix}-first`))!);
      const b = await getExposureHoldings(client, (await findOwnerUserId(client, `${suffix}-second`))!);

      expect(buildExposure(a, "set").buckets.map((x) => [x.key, x.copies])).toEqual([["Common Ground", 2], ["First Set", 1]]);
      expect(buildExposure(b, "set").buckets.map((x) => [x.key, x.copies])).toEqual([["Common Ground", 9], ["Second Set", 4]]);
      // A URL naming the other account's set selects nothing.
      expect(selectHoldings(a, "set", { kind: "bucket", value: "Second Set" })).toEqual([]);
      expect(selectHoldings(b, "set", { kind: "bucket", value: "First Set" })).toEqual([]);
      expect(buildExposure(a, "set").totalCopies).toBe((await getDashboardData(client, first)).totalQuantity);
      expect(buildExposure(b, "set").totalCopies).toBe((await getDashboardData(client, second)).totalQuantity);
    }));

  it("reads real column defaults as unknown grading", () =>
    withRollback(async (client, suffix) => {
      const owner = await createAccount(client, suffix);
      await client.query(`INSERT INTO cards (user_id, name, quantity) VALUES ($1, 'Defaults', 3)`, [owner]);
      const holdings = await getExposureHoldings(client, owner);
      expect(holdings[0].graded).toBe(false);
      expect(buildExposure(holdings, "grading").buckets).toEqual([{ key: null, copies: 3, share: 1, uniqueCards: 1 }]);
    }));

  it("looks up an owner without creating one", () =>
    withRollback(async (client, suffix) => {
      const before = await client.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM users");
      expect(await findOwnerUserId(client, `${suffix}-nobody`)).toBeNull();
      const after = await client.query<{ count: number }>("SELECT COUNT(*)::int AS count FROM users");
      expect(after.rows[0].count).toBe(before.rows[0].count);
    }));
});
