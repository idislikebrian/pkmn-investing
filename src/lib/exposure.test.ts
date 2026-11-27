import { describe, expect, it, vi } from "vitest";
import {
  buildExposure,
  cardKey,
  exposureHref,
  EXPOSURE_DIMENSIONS,
  formatShare,
  getExposureHoldings,
  gradingStatus,
  parseExposureParams,
  selectHoldings,
  topHoldings,
  type ExposureHolding,
} from "./exposure";

let nextId = 1;
function holding(overrides: Partial<ExposureHolding> = {}): ExposureHolding {
  const id = overrides.id ?? nextId++;
  return {
    id, tcgId: `syn-${id}`, name: `Card ${id}`, setName: "Emberfall", cardNumber: "1", variant: "Normal",
    rarity: "Common", quantity: 1, condition: null, graded: false, gradingCompany: null, grade: null,
    updatedAt: null, ...overrides,
  };
}

describe("gradingStatus", () => {
  it("treats the graded=false default as unknown, not raw", () => {
    expect(gradingStatus(holding())).toBeNull();
    expect(gradingStatus(holding({ condition: "   " }))).toBeNull();
  });

  it("is raw only with a recorded condition", () => {
    expect(gradingStatus(holding({ condition: "NM" }))).toBe("Raw");
  });

  it("is graded when any grading fact exists, even beside a condition", () => {
    expect(gradingStatus(holding({ graded: true }))).toBe("Graded");
    expect(gradingStatus(holding({ gradingCompany: "PSA", condition: "NM" }))).toBe("Graded");
    expect(gradingStatus(holding({ grade: 0 }))).toBe("Graded");
  });
});

describe("buildExposure", () => {
  it("returns an empty, unavailable result for no holdings", () => {
    for (const dimension of EXPOSURE_DIMENSIONS) {
      expect(buildExposure([], dimension)).toEqual({ totalCopies: 0, uniqueCards: 0, classifiedCopies: 0, buckets: [], concentration: null });
    }
  });

  it("computes copies, share, unique cards and concentration", () => {
    const result = buildExposure(
      [
        holding({ setName: "A", quantity: 5 }),
        holding({ setName: "A", quantity: 1 }),
        holding({ setName: "B", quantity: 3 }),
        holding({ setName: "C", quantity: 1 }),
        holding({ setName: "D", quantity: 2 }),
      ],
      "set",
    );
    expect(result.totalCopies).toBe(12);
    expect(result.uniqueCards).toBe(5);
    expect(result.buckets).toEqual([
      { key: "A", copies: 6, share: 0.5, uniqueCards: 2 },
      { key: "B", copies: 3, share: 0.25, uniqueCards: 1 },
      { key: "D", copies: 2, share: 2 / 12, uniqueCards: 1 },
      { key: "C", copies: 1, share: 1 / 12, uniqueCards: 1 },
    ]);
    expect(result.concentration).toEqual({
      largestKeys: ["A"], largestShare: 0.5, topThreeShare: 11 / 12,
      effectiveBuckets: 144 / (36 + 9 + 4 + 1), bucketCount: 4,
    });
  });

  it("keeps null and blank values in an Unknown bucket that sorts last and is excluded from concentration", () => {
    const result = buildExposure(
      [holding({ rarity: null, quantity: 6 }), holding({ rarity: "  ", quantity: 2 }), holding({ rarity: " Rare ", quantity: 1 }), holding({ rarity: "Rare", quantity: 1 })],
      "rarity",
    );
    expect(result.buckets.map((b) => [b.key, b.copies])).toEqual([["Rare", 2], [null, 8]]);
    expect(result.buckets[1].share).toBe(0.8);
    expect(result.classifiedCopies).toBe(2);
    // Of classified copies, not of all copies.
    expect(result.concentration?.largestShare).toBe(1);
    expect(result.concentration?.effectiveBuckets).toBe(1);
  });

  it("reports ties for the largest bucket in name order", () => {
    const result = buildExposure([holding({ setName: "Zeta", quantity: 2 }), holding({ setName: "Alpha", quantity: 2 })], "set");
    expect(result.concentration?.largestKeys).toEqual(["Alpha", "Zeta"]);
    expect(result.concentration?.effectiveBuckets).toBe(2);
  });

  it("reports Dex-only data as entirely unknown grading with no concentration", () => {
    const result = buildExposure([holding({ quantity: 3 }), holding({ quantity: 4 })], "grading");
    expect(result.buckets).toEqual([{ key: null, copies: 7, share: 1, uniqueCards: 2 }]);
    expect(result.concentration).toBeNull();
  });

  it("counts one printing once overall but once in each grading bucket it appears in", () => {
    const rows = [
      holding({ tcgId: "syn-x", condition: "NM" }),
      holding({ tcgId: "syn-x", graded: true, gradingCompany: "PSA", grade: 9 }),
    ];
    const result = buildExposure(rows, "grading");
    expect(result.uniqueCards).toBe(1);
    expect(result.buckets.map((b) => [b.key, b.uniqueCards])).toEqual([["Graded", 1], ["Raw", 1]]);
  });

  it("separates variants of one printing, and never merges rows that lack a source id", () => {
    expect(cardKey(holding({ tcgId: "syn-x", variant: "Holo" }))).not.toBe(cardKey(holding({ tcgId: "syn-x", variant: "Normal" })));
    expect(buildExposure([holding({ tcgId: null }), holding({ tcgId: " " })], "set").uniqueCards).toBe(2);
  });

  it("makes every dimension's buckets add up to the total", () => {
    const rows = [
      holding({ setName: null, rarity: "Rare", variant: null, quantity: 4 }),
      holding({ condition: "LP", quantity: 2 }),
      holding({ graded: true, rarity: null, quantity: 1 }),
    ];
    for (const dimension of EXPOSURE_DIMENSIONS) {
      const result = buildExposure(rows, dimension);
      expect(result.buckets.reduce((sum, b) => sum + b.copies, 0)).toBe(7);
      for (const bucket of result.buckets) {
        const selection = bucket.key === null ? ({ kind: "unknown" } as const) : ({ kind: "bucket", value: bucket.key } as const);
        expect(selectHoldings(rows, dimension, selection).reduce((sum, h) => sum + h.quantity, 0)).toBe(bucket.copies);
      }
    }
  });
});

describe("topHoldings", () => {
  it("combines rows of one card, orders deterministically and limits the list", () => {
    const rows = [
      holding({ tcgId: "syn-a", name: "Abe", quantity: 2 }),
      holding({ tcgId: "syn-b", name: "Bo", quantity: 3 }),
      holding({ tcgId: "syn-a", name: "Abe", quantity: 2, condition: "NM" }),
      holding({ tcgId: "syn-c", name: "Cy", quantity: 3 }),
    ];
    expect(topHoldings(rows, 2).map((c) => [c.name, c.copies, c.share])).toEqual([["Abe", 4, 0.4], ["Bo", 3, 0.3]]);
    expect(topHoldings([])).toEqual([]);
  });
});

describe("URL state", () => {
  it("defaults to set with no selection", () => {
    expect(parseExposureParams({})).toEqual({ dimension: "set", selection: null });
  });

  it("drops the selection when the dimension is invalid", () => {
    expect(parseExposureParams({ by: "price", bucket: "x" })).toEqual({ dimension: "set", selection: null });
  });

  it("separates the Unknown bucket from a value spelled Unknown", () => {
    expect(parseExposureParams({ by: "rarity", unknown: "1" }).selection).toEqual({ kind: "unknown" });
    expect(parseExposureParams({ by: "rarity", bucket: "Unknown" }).selection).toEqual({ kind: "bucket", value: "Unknown" });
  });

  it("ignores empty, contradictory and repeated parameters safely", () => {
    expect(parseExposureParams({ bucket: "  " }).selection).toBeNull();
    expect(parseExposureParams({ bucket: "A", unknown: "1" }).selection).toBeNull();
    expect(parseExposureParams({ unknown: "true" }).selection).toBeNull();
    expect(parseExposureParams({ by: ["variant", "set"], bucket: ["Holo", "Normal"] })).toEqual({ dimension: "variant", selection: { kind: "bucket", value: "Holo" } });
  });

  it("round-trips values with reserved characters", () => {
    for (const value of ["Sword & Shield", "100% #1 ?=/+", "Brine ☆"]) {
      const href = exposureHref("set", { kind: "bucket", value });
      const url = new URL(href, "http://localhost");
      expect(parseExposureParams(Object.fromEntries(url.searchParams))).toEqual({ dimension: "set", selection: { kind: "bucket", value } });
      expect(url.hash).toBe("");
    }
    expect(exposureHref("grading", { kind: "unknown" })).toBe("/portfolio/exposure?by=grading&unknown=1");
  });
});

describe("formatShare", () => {
  it("never rounds a partial share to 0% or 100%", () => {
    expect([0, 0.0001, 19 / 39, 0.9999, 1].map(formatShare)).toEqual(["0%", "<0.1%", "48.7%", ">99.9%", "100%"]);
  });
});

describe("getExposureHoldings", () => {
  it("scopes by owner, reads no price column and normalizes numeric strings", async () => {
    const query = vi.fn(async () => ({
      rows: [{ id: 1, tcg_id: "t", name: "n", set_name: null, card_number: null, variant: null, rarity: null, quantity: "2", condition: null, graded: true, grading_company: "PSA", grade: "9.5", updated_at: new Date("2026-11-27T00:00:00Z") }],
    }));
    const [row] = await getExposureHoldings({ query } as never, 42);
    const [sql, params] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("WHERE user_id = $1");
    expect(sql).not.toMatch(/price/i);
    expect(params).toEqual([42]);
    expect(row).toMatchObject({ quantity: 2, grade: 9.5, updatedAt: "2026-11-27T00:00:00.000Z" });
  });
});
