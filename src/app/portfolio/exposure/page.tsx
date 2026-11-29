import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Navigation } from "@/components/Navigation";
import { Pool } from "@/lib/db";
import {
  buildExposure,
  DIMENSION_LABELS,
  EXPOSURE_DIMENSIONS,
  exposureHref,
  formatShare,
  getExposureHoldings,
  gradingStatus,
  parseExposureParams,
  selectHoldings,
  topHoldings,
  UNKNOWN_LABEL,
  type ExposureHolding,
  type ExposureSelection,
} from "@/lib/exposure";
import { findOwnerUserId } from "@/lib/owner";
import { getSession } from "@/lib/session";
import shared from "../../dashboard/dashboard.module.css";
import styles from "./exposure.module.css";

export const metadata: Metadata = { title: "Exposure · Pokemon Card Investing Tool" };

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/New_York",
});
const count = (value: number) => value.toLocaleString("en-US");
const copiesText = (value: number) => `${count(value)} ${value === 1 ? "copy" : "copies"}`;
const cardsText = (value: number) => `${count(value)} unique ${value === 1 ? "card" : "cards"}`;

async function loadHoldings(betterAuthUserId: string): Promise<ExposureHolding[]> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    const ownerId = await findOwnerUserId(client, betterAuthUserId);
    return ownerId === null ? [] : await getExposureHoldings(client, ownerId);
  } finally {
    client.release();
    await pool.end();
  }
}

const selectionMatches = (selection: ExposureSelection, key: string | null) =>
  selection !== null && (selection.kind === "unknown" ? key === null : key === selection.value);

export default async function ExposurePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const holdings = await loadHoldings(session.user.id);
  const { dimension, selection } = parseExposureParams((await searchParams) ?? {});
  const label = DIMENSION_LABELS[dimension];
  const exposure = buildExposure(holdings, dimension);
  const { concentration } = exposure;
  const unknownCopies = exposure.totalCopies - exposure.classifiedCopies;
  const selected = selectHoldings(holdings, dimension, selection);
  const selectedName = selection?.kind === "bucket" ? selection.value : UNKNOWN_LABEL;
  const selectedCopies = selected.reduce((sum, holding) => sum + holding.quantity, 0);
  const lastUpdated = holdings.reduce<string | null>(
    (latest, holding) => (holding.updatedAt && (!latest || holding.updatedAt > latest) ? holding.updatedAt : latest),
    null,
  );

  return (
    <div className="page">
      <Navigation />
      <main className="main">
        <section className={shared.dashboard}>
          <header className={shared.header}>
            <p className={shared.eyebrow}>private collection / exposure</p>
            <h1 className={shared.heading}>where your copies sit.</h1>
            <p className={shared.subheading}>
              How your collection spreads across sets, rarities, variants and grading status. Counted in copies, not
              market value.
            </p>
          </header>

          {holdings.length === 0 ? (
            <div className={shared.empty}>
              <h2 className={styles.emptyHeading}>Nothing to analyze yet</h2>
              <p>
                <a href="/import">Import a Dex export</a> to see your exposure.
              </p>
            </div>
          ) : (
            <>
              <nav className={styles.dimensions} aria-label="Group exposure by">
                {EXPOSURE_DIMENSIONS.map((option) => (
                  <a
                    key={option}
                    className={styles.dimension}
                    href={exposureHref(option)}
                    aria-current={option === dimension ? "page" : undefined}
                  >
                    {DIMENSION_LABELS[option].one}
                  </a>
                ))}
              </nav>

              <dl className={styles.stats} aria-label="Concentration summary">
                <div className={shared.stat}>
                  <dt className={shared.statLabel}>Total copies</dt>
                  <dd className={`${shared.statValue} ${styles.value}`}>{count(exposure.totalCopies)}</dd>
                </div>
                <div className={shared.stat}>
                  <dt className={shared.statLabel}>Unique cards</dt>
                  <dd className={`${shared.statValue} ${styles.value}`}>{count(exposure.uniqueCards)}</dd>
                </div>
                <div className={shared.stat}>
                  <dt className={shared.statLabel}>Largest {label.one} share</dt>
                  <dd className={`${shared.statValue} ${styles.value}`}>
                    {concentration ? formatShare(concentration.largestShare) : "unavailable"}
                  </dd>
                  {concentration && (
                    <dd className={styles.statNote}>
                      {concentration.largestKeys.length === 1
                        ? concentration.largestKeys[0]
                        : `${concentration.largestKeys.length} tied: ${concentration.largestKeys.join(", ")}`}
                      {" · of classified copies"}
                    </dd>
                  )}
                </div>
                <div className={shared.stat}>
                  <dt className={shared.statLabel}>Top three {label.many} share</dt>
                  <dd className={`${shared.statValue} ${styles.value}`}>
                    {concentration ? formatShare(concentration.topThreeShare) : "unavailable"}
                  </dd>
                  {concentration && <dd className={styles.statNote}>of classified copies · {concentration.bucketCount} groups</dd>}
                </div>
                <div className={shared.stat}>
                  <dt className={shared.statLabel}>Effective {label.many}</dt>
                  <dd className={`${shared.statValue} ${styles.value}`}>
                    {concentration ? concentration.effectiveBuckets.toFixed(1) : "unavailable"}
                  </dd>
                  {concentration && <dd className={styles.statNote}>equal-sized groups · classified copies</dd>}
                </div>
              </dl>

              <p className={styles.coverage}>
                {count(exposure.classifiedCopies)} of {copiesText(exposure.totalCopies)} have a recorded {label.one}.
                {concentration
                  ? unknownCopies > 0
                    ? " Concentration figures use classified copies only; portfolio shares below use all copies, including Unknown."
                    : " Concentration figures use all copies because every copy is classified. Portfolio shares below use all copies."
                  : " Concentration is unavailable until at least one copy does."}
              </p>

              {dimension === "grading" && unknownCopies > 0 && (
                <p className={styles.notice}>
                  <strong>Unknown does not mean raw.</strong> Dex exports carry no condition or grading details, so a copy
                  stays Unknown until those are recorded.
                </p>
              )}

              <section className={shared.section} aria-labelledby="breakdown">
                <div className={shared.sectionHeading}>
                  <h2 id="breakdown">By {label.one}</h2>
                  <p>Choose a row to see its cards</p>
                </div>
                <div className={shared.tableWrap}>
                  <table className={`${shared.table} ${styles.breakdown}`} aria-labelledby="breakdown">
                    <thead>
                      <tr>
                        <th scope="col">{label.one}</th>
                        <th scope="col" className={shared.number}>Copies</th>
                        <th scope="col" className={shared.number}>Portfolio share</th>
                        <th scope="col" className={shared.number}>Unique</th>
                      </tr>
                    </thead>
                    <tbody>
                      {exposure.buckets.map((bucket) => {
                        const active = selectionMatches(selection, bucket.key);
                        const next: ExposureSelection =
                          bucket.key === null ? { kind: "unknown" } : { kind: "bucket", value: bucket.key };
                        return (
                          <tr key={bucket.key === null ? "unknown" : `bucket:${bucket.key}`} className={active ? styles.activeRow : undefined}>
                            <th scope="row" className={styles.bucketCell}>
                              <a
                                className={styles.bucketLink}
                                href={`${exposureHref(dimension, next)}#holdings`}
                                aria-current={active ? "true" : undefined}
                              >
                                {bucket.key ?? UNKNOWN_LABEL}
                              </a>
                              <span className={styles.bar} aria-hidden="true">
                                <span
                                  className={bucket.key === null ? styles.barUnknown : styles.barFill}
                                  style={{ width: `${bucket.share * 100}%` }}
                                />
                              </span>
                            </th>
                            <td className={shared.number}>{count(bucket.copies)}</td>
                            <td className={shared.number}>{formatShare(bucket.share)}</td>
                            <td className={shared.number}>{count(bucket.uniqueCards)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {dimension === "grading" && (
                  <p className={styles.footnote}>A card held both raw and graded counts once in each row.</p>
                )}
              </section>

              {selection && (
                <section id="holdings" tabIndex={-1} className={`${shared.section} ${styles.drilldown}`} aria-labelledby="holdings-heading">
                  <div className={shared.sectionHeading}>
                    <div>
                      <h2 id="holdings-heading">
                        <span className={styles.capitalize}>{label.one}</span>: {selectedName}
                      </h2>
                      <p>
                        {selected.length === 0
                          ? "No cards"
                          : `${copiesText(selectedCopies)} · ${cardsText(buildExposure(selected, dimension).uniqueCards)} · ${formatShare(selectedCopies / exposure.totalCopies)} of all copies`}
                      </p>
                    </div>
                    <a className={shared.sortLink} href={`${exposureHref(dimension)}#breakdown`}>clear selection</a>
                  </div>
                  {selected.length === 0 ? (
                    <p className={shared.empty}>No cards in your collection match this {label.one}.</p>
                  ) : (
                    <div className={shared.tableWrap} role="region" aria-label="Cards in the selected row" tabIndex={0}>
                      <table className={`${shared.table} ${styles.holdings}`}>
                        <thead>
                          <tr>
                            <th scope="col">Name</th>
                            <th scope="col" className={shared.number}>Copies</th>
                            <th scope="col">Set</th>
                            <th scope="col">Number</th>
                            <th scope="col">Variant</th>
                            <th scope="col">Rarity</th>
                            <th scope="col">Grading</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selected.map((holding) => (
                            <tr key={holding.id}>
                              <th scope="row" className={styles.rowName}>{holding.name}</th>
                              <td className={shared.number}>{count(holding.quantity)}</td>
                              <td>{holding.setName ?? "—"}</td>
                              <td>{holding.cardNumber ?? "—"}</td>
                              <td>{holding.variant ?? "—"}</td>
                              <td>{holding.rarity ?? "—"}</td>
                              <td>
                                {gradingStatus(holding) ?? UNKNOWN_LABEL}
                                {holding.gradingCompany ? ` · ${holding.gradingCompany}` : ""}
                                {holding.grade !== null ? ` ${holding.grade}` : ""}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              <section className={shared.section} aria-labelledby="most-held">
                <div className={shared.sectionHeading}>
                  <h2 id="most-held">Most-held cards</h2>
                  <p>share of all copies</p>
                </div>
                <ol className={styles.topCards}>
                  {topHoldings(holdings).map((card, index) => (
                    <li className={shared.topCard} key={card.key}>
                      <span className={shared.rank} aria-hidden="true">0{index + 1}</span>
                      <strong className={shared.cardName}>{card.name}</strong>
                      <span className={shared.cardMeta}>
                        {[card.setName ?? "Unknown set", card.cardNumber, card.variant].filter(Boolean).join(" · ")}
                      </span>
                      <span className={shared.cardValue}>
                        {copiesText(card.copies)} · {formatShare(card.share)}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>

              <p className={styles.footnote}>
                A unique card is one printing and variant, even when you hold it in more than one condition or grade.
                Includes every card imported so far; cards missing from a newer export are not removed.
                {lastUpdated ? ` Collection last updated ${dateTime.format(new Date(lastUpdated))} (New York).` : ""}
              </p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
