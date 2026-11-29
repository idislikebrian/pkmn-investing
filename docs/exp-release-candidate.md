# COB-842 EXP release candidate

Status: **stability gate accepted; release candidate ready for review.** No push, merge, or
deployment has occurred. The original hydration incident remains **unreproduced**, not a confirmed
root-cause fix.

## Acceptance evidence

The owner reported three consecutive MacBook browser runs on 2026-11-29, each with 26/26 checks
passing (78/78 total). The targeted `?by=grading&unknown=1` hydration check and strict browser
console checks passed in all three runs. This is owner-reported execution evidence; the sandbox
could not rerun the Neon-backed suite because it could not resolve the approved Neon host.

The latest screenshot set was captured 2026-11-29 between 13:19 and 13:20. The desktop and mobile
screenshots were reviewed after the final navigation changes: all six header links remain visible,
and the desktop header clears the EXP heading.

- [Desktop set exposure](../../../docs/evidence/2026-11-27-exp/screenshots/01-desktop-set.png)
- [Desktop drill-down](../../../docs/evidence/2026-11-27-exp/screenshots/02-desktop-set-drilldown.png)
- [Desktop grading](../../../docs/evidence/2026-11-27-exp/screenshots/03-desktop-grading.png)
- [Mobile 375px set exposure](../../../docs/evidence/2026-11-27-exp/screenshots/04-mobile-375-set.png)
- [Mobile 320px Unknown grading](../../../docs/evidence/2026-11-27-exp/screenshots/05-mobile-320-grading-unknown.png)
- [Tablet 768px rarity](../../../docs/evidence/2026-11-27-exp/screenshots/06-tablet-768-rarity.png)
- [Keyboard focus](../../../docs/evidence/2026-11-27-exp/screenshots/07-desktop-keyboard-focus.png)
- [Imported Unknown grading](../../../docs/evidence/2026-11-27-exp/screenshots/08-desktop-imported-grading-unknown.png)
- [Empty collection](../../../docs/evidence/2026-11-27-exp/screenshots/09-mobile-375-empty.png)
- [Mobile drill-down](../../../docs/evidence/2026-11-27-exp/screenshots/10-mobile-375-after-choosing-row.png)
- [Existing dashboard](../../../docs/evidence/2026-11-27-exp/screenshots/11-desktop-existing-dashboard.png)

The acceptance data preserves the denominator distinction: Alex has 24 classified set copies out
of 25 total; Emberfall is 13/24 = 54.2% of classified copies but 13/25 = 52.0% of the portfolio.
The other 11 runs reported the same concentration, Unknown coverage, two-account isolation,
signup/import, accessibility, and responsive results.

The first intermittent hydration report did not include a complete React component stack. Three
subsequent runs passed without that error. The harness now records full console arguments,
locations, and page-error stacks to `e2e-console-diagnostics.json` if it recurs. No product change
is represented as a hydration root-cause fix.

## Build and code checks

- `npm test`: 48 passed; 7 database integration tests skipped in this sandbox.
- `npm run typecheck`: passed.
- `npm run lint`: 0 errors, 8 warnings.
- `npm run build -- --webpack`: passed.
- Three MacBook browser runs: 78/78 passed, as reported by the owner.

## Database and CI readiness

The successful MacBook browser runs exercised the isolated `pkmn-dev/neondb` synthetic dataset.
The agent sandbox's guarded `npm run db:setup:dev` still fails at Neon DNS resolution; it makes no
destructive changes. The `neondb_test` integration suite therefore remains unverified here.

GitHub Actions currently has **no repository Actions secrets and no repository Actions variables**.
The database workflow requires `NEON_TEST_DATABASE_URL` and `NEON_TEST_DATABASE_HOST`, so its
database job is not yet ready. Vercel Development currently lists only the hidden `DATABASE_URL`
Secret; `NEON_DEV_DATABASE_HOST` is absent. The secret value was not read and its target remains
unverified. Preview and Production settings were not inspected or changed for this release check.

## Checkpoint commits

The accepted EXP implementation (`07a2982`), DES proposal (`049113c`), Docker removal and Neon
guard (`adf18eb`), branch record (`fe2af47`), and subsequent acceptance tooling remain in history.
The latest checkpoint is `708980f`. The hydration stability gate is accepted based on the three
clean owner-reported runs, with the original incident retained as unreproduced.

## Remaining owner actions

1. Run the guarded test-database setup and integration suite from native macOS Terminal if the
   `neondb_test` CI database job is required before opening the PR.
2. Configure the two GitHub CI names above from branch-local `.env.test.local` only.
3. Repoint Vercel **Development only** to `pkmn-dev/neondb` and add the host Config variable. Do not
   change Preview or Production.
4. Push the release branch and open the review PR when approved. Keep deployment and merge separate.
5. Coordinate the separate credential-rotation issue COB-850; no rotation was performed here.
