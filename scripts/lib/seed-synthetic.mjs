// Entirely synthetic accounts and cards for local development. Never real collection data.
import { hashPassword } from "better-auth/crypto";

export const SYNTHETIC_PASSWORD = "synthetic-dev-password";

// [tcg_id, name, set_name, card_number, variant, rarity, quantity, condition, graded, company, grade, price]
const ALEX = [
  ["syn-ember-001", "Cinderpup", "Emberfall", "001/090", "Normal", "Common", 6, null, false, null, null, 0.25],
  ["syn-ember-001", "Cinderpup", "Emberfall", "001/090", "Reverse Holo", "Common", 2, null, false, null, null, 1.1],
  ["syn-ember-014", "Pyrelisk", "Emberfall", "014/090", "Holo", "Rare Holo", 1, "NM", false, null, null, 18],
  ["syn-ember-014", "Pyrelisk", "Emberfall", "014/090", "Holo", "Rare Holo", 1, null, true, "PSA", 9, 64],
  ["syn-ember-033", "Ashen Warden of the Smouldering Northern Caldera", "Emberfall", "033/090", "Holo", "Rare Holo", 3, "LP", false, null, null, 7.5],
  ["syn-tide-005", "Gloomtoad", "Tidewater", "005/060", "Normal", "Uncommon", 4, null, false, null, null, null],
  ["syn-tide-021", "Brine Sprite ☆", "Tidewater", "021/060", "Holo", "Rare Holo", 1, null, false, null, null, 12],
  ["syn-tide-044", "Reefling", "Tidewater", "044/060", "Normal", "Common", 3, null, false, null, null, 0.4],
  ["syn-glass-P07", "Prism Moth", "Glasshouse Promos", "P07", "Holo", "Promo", 2, null, false, null, null, 5],
  ["syn-glass-P11", "Lantern Eel", "Glasshouse Promos", "P11", null, "Promo", 1, null, false, null, null, null],
  ["syn-loose-001", "Unfiled Wisp", null, null, "Normal", null, 1, null, false, null, null, null],
];

// Reused only for the separately provisioned, synthetic EXP review account.
export const EXP_REVIEW_HOLDINGS = ALEX;

const BLAIR = [
  // Same printing as one of Alex's rows, with a different quantity: isolation must keep them apart.
  ["syn-ember-001", "Cinderpup", "Emberfall", "001/090", "Normal", "Common", 40, null, false, null, null, 0.25],
  ["syn-moon-002", "Blair Only Harbormaw", "Moonlit Harbor", "002/050", "Holo", "Secret Rare", 5, null, false, null, null, 33],
  ["syn-moon-009", "Blair Only Tidelamp", "Moonlit Harbor", "009/050", "Normal", "Common", 7, "NM", false, null, null, 0.5],
];

export const SYNTHETIC_ACCOUNTS = [
  { id: "synthetic-alex", name: "Alex Synthetic", email: "alex@synthetic.test", cards: ALEX, summary: "mixed collection with raw, graded and unknown copies" },
  { id: "synthetic-blair", name: "Blair Synthetic", email: "blair@synthetic.test", cards: BLAIR, summary: "second collection that overlaps Alex by one printing" },
  { id: "synthetic-casey", name: "Casey Synthetic", email: "casey@synthetic.test", cards: null, summary: "new account with no collection row" },
];

/** @param {{ query: (sql: string, params?: unknown[]) => Promise<any> }} db */
export async function seedSynthetic(db) {
  const password = await hashPassword(SYNTHETIC_PASSWORD);
  // An unclaimed legacy owner row, as production had before the claim step.
  await db.query("INSERT INTO users (privy_id, email) VALUES ('synthetic-legacy', 'legacy@synthetic.test')");

  for (const account of SYNTHETIC_ACCOUNTS) {
    await db.query('INSERT INTO better_auth_user (id, name, email) VALUES ($1, $2, $3)', [account.id, account.name, account.email]);
    await db.query(
      `INSERT INTO better_auth_account (id, "userId", "accountId", "providerId", password)
       VALUES ($1, $2, $2, 'credential', $3)`,
      [`${account.id}-credential`, account.id, password],
    );
    if (!account.cards) continue;
    const owner = await db.query("INSERT INTO users (better_auth_user_id, email) VALUES ($1, $2) RETURNING id", [account.id, account.email]);
    for (const card of account.cards) {
      await db.query(
        `INSERT INTO cards (user_id, tcg_id, name, set_name, card_number, variant, rarity, quantity,
                            condition, graded, grading_company, grade, current_market_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [owner.rows[0].id, ...card],
      );
    }
  }
}
