import { Pool, type PoolClient } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";
import { getDashboardData } from "./dashboard";
import { getOwnerUserId } from "./owner";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeIfDatabase = databaseUrl ? describe : describe.skip;

/** A distinct signed-in identity with its own owner row, resolved the way a request resolves it. */
async function createAccount(client: PoolClient, id: string) {
  await client.query(`INSERT INTO better_auth_user (id, name, email) VALUES ($1, 'Isolation Test', $2)`, [id, `${id}@synthetic.local`]);
  return getOwnerUserId(client, id, `${id}@synthetic.local`);
}

function insertCard(client: PoolClient, ownerId: number, tcgId: string, name: string, quantity: number, price: number) {
  return client.query(
    `INSERT INTO cards (user_id, tcg_id, name, set_name, quantity, current_market_price)
     VALUES ($1, $2, $3, 'Synthetic Set', $4, $5)`,
    [ownerId, tcgId, name, quantity, price],
  );
}

describeIfDatabase("dashboard database scoping", () => {
  it("shows each of two accounts only its own cards and totals", async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const client = await pool.connect();
    const suffix = `cob794-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      await client.query("BEGIN");
      const first = await createAccount(client, `${suffix}-first`);
      const second = await createAccount(client, `${suffix}-second`);
      expect(first).not.toBe(second);

      // Both hold the same printing, so a missing owner filter cannot hide behind distinct ids.
      await insertCard(client, first, "syn-shared", "Shared Printing", 3, 12.5);
      await insertCard(client, first, "syn-first", "First Account Only", 1, 2);
      await insertCard(client, second, "syn-shared", "Shared Printing", 40, 12.5);
      await insertCard(client, second, "syn-second", "Second Account Only", 7, 100);

      const firstData = await getDashboardData(client, first);
      expect(firstData.cards.map((card) => card.name)).toEqual(["Shared Printing", "First Account Only"]);
      expect(firstData.totalQuantity).toBe(4);
      expect(firstData.totalValue).toBe(39.5);

      const secondData = await getDashboardData(client, second);
      expect(secondData.cards.map((card) => card.name)).toEqual(["Shared Printing", "Second Account Only"]);
      expect(secondData.totalQuantity).toBe(47);
      expect(secondData.totalValue).toBe(1200);
    } finally {
      await client.query("ROLLBACK");
      client.release();
      await pool.end();
    }
  });
});
