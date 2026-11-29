import type { PoolClient } from "@neondatabase/serverless";

/**
 * Portfolio exposure (COB-842): how copies are spread across a collection.
 *
 * Everything is counted in copies. Prices are deliberately never selected: value weighting
 * is out of scope until price coverage and observation dates can be trusted.
 */

export const EXPOSURE_DIMENSIONS = ["set", "rarity", "variant", "grading"] as const;
export type ExposureDimension = (typeof EXPOSURE_DIMENSIONS)[number];

export const DIMENSION_LABELS: Record<ExposureDimension, { one: string; many: string }> = {
  set: { one: "set", many: "sets" },
  rarity: { one: "rarity", many: "rarities" },
  variant: { one: "variant", many: "variants" },
  grading: { one: "grading status", many: "grading statuses" },
};

export const UNKNOWN_LABEL = "Unknown";

export type ExposureHolding = {
  id: number;
  tcgId: string | null;
  name: string;
  setName: string | null;
  cardNumber: string | null;
  variant: string | null;
  rarity: string | null;
  quantity: number;
  condition: string | null;
  graded: boolean;
  gradingCompany: string | null;
  grade: number | null;
  updatedAt: string | null;
};

export type GradingStatus = "Graded" | "Raw";

export type ExposureBucket = {
  /** null is the Unknown bucket: the source data does not say. */
  key: string | null;
  copies: number;
  /** Fraction of ALL copies, Unknown included. */
  share: number;
  uniqueCards: number;
};

export type Concentration = {
  /** Buckets tied for the most copies, in name order. */
  largestKeys: string[];
  /** The next three are fractions of CLASSIFIED copies only. */
  largestShare: number;
  topThreeShare: number;
  /** 1 / sum of squared shares: the number of equally sized buckets with the same concentration. */
  effectiveBuckets: number;
  bucketCount: number;
};

export type Exposure = {
  totalCopies: number;
  uniqueCards: number;
  classifiedCopies: number;
  buckets: ExposureBucket[];
  /** null when no copy is classified. Unavailable is not zero. */
  concentration: Concentration | null;
};

export type TopHolding = {
  key: string;
  name: string;
  setName: string | null;
  cardNumber: string | null;
  variant: string | null;
  copies: number;
  share: number;
};

export type ExposureSelection = { kind: "bucket"; value: string } | { kind: "unknown" } | null;

function blankToNull(value: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * One printing and variant, however many rows hold it. Rows without a source id cannot be
 * matched safely, so each counts on its own. (Language is not part of the key yet: see COB-843.)
 */
export function cardKey(holding: ExposureHolding): string {
  const tcgId = blankToNull(holding.tcgId);
  return tcgId === null ? `row:${holding.id}` : JSON.stringify([tcgId, blankToNull(holding.variant)]);
}

/**
 * `graded = false` is only the column default, and the Dex import never sets it. A copy counts
 * as Raw only when someone also recorded a raw condition; otherwise its status is not known.
 */
export function gradingStatus(holding: ExposureHolding): GradingStatus | null {
  if (holding.graded || blankToNull(holding.gradingCompany) !== null || holding.grade !== null) return "Graded";
  return blankToNull(holding.condition) === null ? null : "Raw";
}

export function bucketKey(holding: ExposureHolding, dimension: ExposureDimension): string | null {
  switch (dimension) {
    case "set":
      return blankToNull(holding.setName);
    case "rarity":
      return blankToNull(holding.rarity);
    case "variant":
      return blankToNull(holding.variant);
    case "grading":
      return gradingStatus(holding);
  }
}

const sumCopies = (holdings: ExposureHolding[]) => holdings.reduce((sum, holding) => sum + holding.quantity, 0);
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
const compareText = (a: string, b: string) => a.localeCompare(b, "en");

export function buildExposure(holdings: ExposureHolding[], dimension: ExposureDimension): Exposure {
  const totalCopies = sumCopies(holdings);
  const grouped = new Map<string | null, { copies: number; cards: Set<string> }>();
  for (const holding of holdings) {
    const key = bucketKey(holding, dimension);
    const group = grouped.get(key) ?? { copies: 0, cards: new Set<string>() };
    group.copies += holding.quantity;
    group.cards.add(cardKey(holding));
    grouped.set(key, group);
  }

  const buckets = [...grouped]
    .map(([key, group]) => ({ key, copies: group.copies, share: ratio(group.copies, totalCopies), uniqueCards: group.cards.size }))
    .sort((a, b) => {
      // Unknown always sorts last, whatever its size.
      if (a.key === null) return 1;
      if (b.key === null) return -1;
      return b.copies - a.copies || compareText(a.key, b.key);
    });

  const known = buckets.filter((bucket): bucket is ExposureBucket & { key: string } => bucket.key !== null);
  const classifiedCopies = known.reduce((sum, bucket) => sum + bucket.copies, 0);

  return {
    totalCopies,
    uniqueCards: new Set(holdings.map(cardKey)).size,
    classifiedCopies,
    buckets,
    concentration:
      classifiedCopies > 0
        ? {
            largestKeys: known.filter((bucket) => bucket.copies === known[0].copies).map((bucket) => bucket.key),
            largestShare: known[0].copies / classifiedCopies,
            topThreeShare: known.slice(0, 3).reduce((sum, bucket) => sum + bucket.copies, 0) / classifiedCopies,
            effectiveBuckets: classifiedCopies ** 2 / known.reduce((sum, bucket) => sum + bucket.copies ** 2, 0),
            bucketCount: known.length,
          }
        : null,
  };
}

/** The cards with the most copies, combining rows of the same printing and variant. */
export function topHoldings(holdings: ExposureHolding[], limit = 5): TopHolding[] {
  const totalCopies = sumCopies(holdings);
  const grouped = new Map<string, Omit<TopHolding, "share">>();
  for (const holding of holdings) {
    const key = cardKey(holding);
    const existing = grouped.get(key);
    if (existing) {
      existing.copies += holding.quantity;
    } else {
      grouped.set(key, {
        key,
        name: holding.name,
        setName: blankToNull(holding.setName),
        cardNumber: blankToNull(holding.cardNumber),
        variant: blankToNull(holding.variant),
        copies: holding.quantity,
      });
    }
  }
  return [...grouped.values()]
    .sort((a, b) => b.copies - a.copies || compareText(a.name, b.name) || compareText(a.key, b.key))
    .slice(0, limit)
    .map((card) => ({ ...card, share: ratio(card.copies, totalCopies) }));
}

/** The rows behind one bucket, largest first. */
export function selectHoldings(holdings: ExposureHolding[], dimension: ExposureDimension, selection: ExposureSelection): ExposureHolding[] {
  if (!selection) return [];
  const wanted = selection.kind === "unknown" ? null : selection.value;
  return holdings
    .filter((holding) => bucketKey(holding, dimension) === wanted)
    .sort((a, b) => b.quantity - a.quantity || compareText(a.name, b.name) || a.id - b.id);
}

type SearchParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** URL → view state. Anything unrecognised falls back to the unfiltered view. */
export function parseExposureParams(params: SearchParams): { dimension: ExposureDimension; selection: ExposureSelection } {
  const by = first(params.by);
  const dimension = EXPOSURE_DIMENSIONS.find((candidate) => candidate === by);
  // A bucket belongs to its dimension, so an unrecognised dimension drops the selection too.
  if (by !== undefined && dimension === undefined) return { dimension: "set", selection: null };

  const bucket = first(params.bucket)?.trim() || undefined;
  const unknown = first(params.unknown) === "1";
  let selection: ExposureSelection = null;
  // Unknown has its own parameter so a real value spelled "Unknown" cannot collide with it.
  if (unknown && bucket === undefined) selection = { kind: "unknown" };
  else if (!unknown && bucket !== undefined) selection = { kind: "bucket", value: bucket };

  return { dimension: dimension ?? "set", selection };
}

/** View state → URL. The URL never identifies an owner; ownership comes from the session. */
export function exposureHref(dimension: ExposureDimension, selection: ExposureSelection = null): string {
  const params = new URLSearchParams({ by: dimension });
  if (selection?.kind === "bucket") params.set("bucket", selection.value);
  if (selection?.kind === "unknown") params.set("unknown", "1");
  return `/portfolio/exposure?${params}`;
}

/** One decimal place, without rounding a non-empty share to 0% or a partial one to 100%. */
export function formatShare(share: number): string {
  if (share <= 0) return "0%";
  if (share >= 1) return "100%";
  if (share < 0.001) return "<0.1%";
  if (share > 0.999) return ">99.9%";
  return `${(share * 100).toFixed(1)}%`;
}

type HoldingRow = {
  id: number;
  tcg_id: string | null;
  name: string;
  set_name: string | null;
  card_number: string | null;
  variant: string | null;
  rarity: string | null;
  quantity: number | string;
  condition: string | null;
  graded: boolean;
  grading_company: string | null;
  grade: number | string | null;
  updated_at: string | Date | null;
};

export async function getExposureHoldings(client: Pick<PoolClient, "query">, ownerId: number): Promise<ExposureHolding[]> {
  const result = await client.query<HoldingRow>(
    `SELECT id, tcg_id, name, set_name, card_number, variant, rarity, quantity,
            condition, graded, grading_company, grade, updated_at
       FROM cards
      WHERE user_id = $1
      ORDER BY id`,
    [ownerId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    tcgId: row.tcg_id,
    name: row.name,
    setName: row.set_name,
    cardNumber: row.card_number,
    variant: row.variant,
    rarity: row.rarity,
    quantity: Number(row.quantity),
    condition: row.condition,
    graded: row.graded,
    gradingCompany: row.grading_company,
    grade: row.grade === null ? null : Number(row.grade),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  }));
}
