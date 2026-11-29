# DES architecture proposal (COB-843)

Status: proposal for review. This document makes no schema or data changes. Build each migration and cutover step only after its own review and approval.

## Goals and boundaries

Separate the identity of a Pokémon card printing from a user's copies, condition, grade, acquisition history, and private import details. Give each instrument a stable address that does not depend on Dex or another provider. Preserve existing Dex imports and the current `cards` table while the new model is proven.

COB-848 (repeat imports can duplicate rows after row-specific fields change) and COB-849 (claiming a legacy row can fail after a dashboard visit creates an empty owner row) are related findings, not implicit DES or EXP scope. COB-848 needs an import identity/regression issue and must be fixed before lot editing. COB-849 needs a separate account-claim issue. This proposal accounts for both without changing either defect.

## Domain model

| Entity | Visibility | Proposed contents |
|---|---|---|
| `card_sets` | Shared, verified facts only | UUID, name, optional series, verification state |
| `instruments` | Shared identity; provisional rows holder-only | UUID, set, number, name, language, edition, variant, status, optional merge target |
| `instrument_identifiers` | Shared identifiers; only confirmed mappings are usable | source, external ID, normalized variant/locale key, match status |
| `holdings` | Private to one owner | owner, nullable instrument link, source quantity, binder and private notes |
| `acquisition_lots` | Private to one owner | owner, holding, quantity allocation, condition, grading company and grade, unit cost, currency, fees, acquired date |

An **instrument** means a particular printing: set, collector number, language, edition, and variant together. Variant distinguishes print treatments such as Normal, Holo, and Reverse Holo. Language and edition remain nullable until evidence exists; do not derive either from Dex's `locale` field (`International` is not a language code). Condition and grade describe an acquired lot, not the shared instrument. A lot can be raw with a recorded condition, graded with company and grade, or Unknown where evidence is missing. Never infer Raw from a default `graded = false`.

Use database-generated UUIDs as stable public addresses. Do not derive them from provider IDs, names, or the existing user-scoped `cards.id`. Never reuse an ID. A merged instrument retains its ID and points to `merged_into`; resolvers follow the redirect with cycle protection. A slug may be added for display but is not an identity key.

## Matching and Dex compatibility

The Dex importer continues to parse its current CSV and preserve rows even when no canonical match exists. It writes owner-scoped holdings and links an instrument only when server-side matching has enough evidence. The first candidate key is `(source, tcg_id, normalized variant, normalized source locale)`; it is a candidate, not proof of canonical identity. Locale stays source metadata until a language mapping is verified.

Set, card number, name, variant, language, and edition are distinct matching dimensions. Repeated names are expected. Identical numbers in different sets are different instruments. Provider IDs and suffixes such as `_A` are retained as source identifiers rather than interpreted as canonical identity. A disagreement in set, number, name, variant, language, or edition makes the mapping ambiguous and leaves the holding unlinked pending review. External catalogue matching creates candidates only; price data may use confirmed identifiers only.

On import, validate submitted IDs and quantities on the server and resolve the signed-in owner's row. Never accept a client-supplied owner or canonical instrument link. Re-import updates the source quantity for the same holding identity; it does not recreate the holding because a user changed a condition or grade. When source quantity falls below lots allocated to it, report a conflict and preserve every lot. Do not delete rows merely because an updated export omits them.

This explicitly addresses COB-848: the current mutable-row upsert key is insufficient after per-row facts change. Before lots or editing ship, add an import identity regression test for same-file re-import after a condition/grade change, repeated names, locale, binder, variant, and source ID. Define whether one export row maps to one holding or whether rows intentionally aggregate. Do not quietly change the importer as part of EXP.

## Privacy and authorization

All ownership reads resolve the account from the authenticated session. Enforce ownership in SQL for holdings and through a composite foreign key from `(user_id, holding_id)` on each lot to `(user_id, id)` on the holding. Shared descriptive tables contain no owner ID, holder count, activity timestamp, or private import fields.

An unverified/provisional instrument is visible only to users who hold it. Its resolver returns the instrument plus only the viewer's own holdings, or the same not-found response used for an unknown ID. A non-holder must not be able to enumerate its existence, fields, or activity. Shared descriptions become visible only after an operator marks them verified. Test the holder and non-holder paths, including a valid UUID supplied by another account.

## Additive migration and backfill

1. After local and CI isolation are established, run an approved read-only preflight against the target environment: applied migrations, null source IDs, duplicate identity candidates, conflicting metadata, and rows with condition or grade. Review counts and examples without exporting private data.
2. Add a numbered additive migration (`003`): create the new tables, indexes, checks, and ownership constraints; add nullable `cards.instrument_id` with a foreign key. Do not rename, drop, or reinterpret existing columns. Existing code must run against the migrated schema.
3. Add a dry-run-by-default, repeatable backfill. Candidate UUIDs are stable across reruns via a persisted mapping, not generated anew each run. Link only unambiguous records; list ambiguous and missing matches for review. Never change quantity, owner, condition, grade, price, snapshots, or import timestamps. A second run must make no additional changes.
4. Exercise the migration and backfill on synthetic Dex data, including repeat imports, duplicate names, same number in distinct sets, suffix IDs, multiple languages, variants, and ambiguous metadata. Verify rerun idempotence and per-owner row/copy totals.
5. Link future importer results inside the import transaction after server-side validation. Keep legacy writes and reads until parity is demonstrated. Before moving to holdings/lots, add dual writes and compare per-user totals; cut reads over independently.
6. Keep the old `cards` columns and behavior available through the compatibility period. Remove or repurpose them only in a later, separately reviewed migration with a fresh restore point and a tested rollback plan. Prefer forward repair over restoring a database branch after user writes begin.

The initial migration does not move live data and does not backfill from production. A copied production branch contains both users' private data and requires explicit approval, access controls, and deletion planning; synthetic data is the default.

## Rollout and compatibility

The app can continue serving `/dashboard`, `/import`, and EXP from `cards` during the additive phase. Existing imported rows remain visible and retain their current source details. `/cards/[uuid]` and `/sets/[uuid]` can be added after verified resolution and holder-only authorization are proven. Do not expose completion percentages for a partial catalogue. Reserve Market and Grading routes until their data and functions exist. EXP remains a portfolio-level function and does not depend on DES; canonical card links can be added later without changing EXP aggregation.

The current `cards.id`, `tcg_id`, `pricecharting_id`, and `tcgplayer_id` remain compatibility fields until their consumers are migrated. Private Dex price snapshots stay private. Shared market prices need a separate instrument-keyed model with source, grade tier, currency, and observation time; imported prices with unknown observation semantics are not suitable for value-weighted exposure.

## Separate account-claim defect (COB-849)

Do not make the DES migration responsible for account recovery. The existing lazy dashboard owner-row creation can race with or prevent claiming a legacy row. Handle COB-849 in a separate issue: define claim eligibility and transaction/locking behavior, reproduce with a signed-in account and an unclaimed legacy row, then test both claim success and duplicate/ambiguous claims. DES migration and backfill must preserve owner IDs and must not bind legacy rows to an account based on email alone.

## Acceptance gates

- Existing application code works immediately after the additive migration.
- Dry-run output is reviewable without disclosing private user data; reruns are idempotent.
- Ambiguous identities remain unlinked; no quantity, owner, grade, condition, or price changes during backfill.
- Two-account tests prove private holdings/lots cannot cross owners, while verified shared descriptions can be reused.
- Provisional instrument lookups return not-found to non-holders and expose no other holder's facts.
- Dex parser compatibility and COB-848 repeat-import regression pass before lot editing.
- COB-849 has its own reviewed fix and test; this proposal does not claim to resolve it.
- Every production preflight, migration, backfill, cutover, and destructive cleanup is separately approved.
