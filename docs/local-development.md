# Local development

Development and tests use separate databases on the approved Neon schema-only branch `pkmn-dev`:
`neondb` for the app and `neondb_test` for integration tests. Both databases are owned by the
branch-local `pkmn_dev_app` role. The runtime guard pins the exact endpoint host and database name.
Production and Preview endpoints are rejected by default. Local EXP acceptance does not require
Vercel Development or GitHub CI configuration.

## First run

The `pkmn-dev` branch and its two empty databases are provisioned. This shared checkout has ignored
`.env.development.local` and `.env.test.local` files using only the branch-local `pkmn_dev_app`
credential. Do not replace them with an inherited `neondb_owner` connection string or pull Vercel
Development values into `.env.local`.

```bash
# Run these commands in macOS Terminal, outside the restricted agent sandbox, so Neon endpoint DNS resolves.
cd /Users/brian/Documents/00-cobalt/20260107--pkmn-card--investing-tool/code/app
npm ci
npm run db:setup:dev
npm run db:setup:test
npm run test:db
npm run db:seed:exp-review
```

`db:setup:dev` loads `.env.local` first and `.env.development.local` second, so this branch-local
URL overrides any old local value without editing `.env.local`. Setup applies the schema and
migrations, verifies the target tables are empty, and seeds synthetic accounts/cards. It refuses
an unexpected non-empty database. Both Neon databases are owned by `pkmn_dev_app`; the migration
and fixture setup do not need an inherited owner credential.

## EXP browser acceptance

```bash
# Terminal 1: local-only import gate for synthetic browser tests.
IMPORT_E2E_VERIFIED=1 npm run dev -- --port 3100

# Terminal 2: three signed-in browser runs and final desktop/mobile screenshot capture.
npm run test:e2e:exposure:3x
```

The browser script uses the branch-local app URL for its narrow Casey-fixture SQL check and writes
screenshots to `../../docs/evidence/2026-11-27-exp/screenshots`. It uses installed Google Chrome
through the repository's `playwright-core` dev dependency. No Docker daemon is used.

Setup is additive and never drops or truncates rows. A partly initialized or non-empty database
without the complete synthetic account set fails closed.

`npm run db:seed:exp-review` creates a separate persistent review account with synthetic holdings
only. It is guarded to `pkmn-dev/neondb`; its randomly generated password and local sign-in URL are
written to ignored `.exp-review-login.txt` with mode `0600` and are never printed by the command.

## Checks

| Command | Database behavior |
|---|---|
| `npm test` | Unit tests run; database integration tests skip without `TEST_DATABASE_URL` |
| `npm run db:setup:dev` | Guarded additive setup and synthetic seed on `neondb` |
| `npm run db:setup:test` | Guarded additive setup and synthetic seed on `neondb_test` |
| `npm run test:db` | All tests against the pinned Neon test host and `neondb_test` |
| `npm run test:e2e:exposure` | Authenticated EXP browser acceptance against synthetic `neondb` fixtures |
| `npm run test:e2e:exposure:3x` | Three consecutive EXP browser runs; stops on the first failure |
| `npm run typecheck`, `npm run lint`, `npm run build` | No database access |

## Safeguards

- `npm run dev` accepts only the approved Neon Development host and `neondb`. A Production host,
  any other Neon host, a localhost database, or a host override in the URL is refused.
- `npm run test:db` accepts only the pinned Neon test host and `neondb_test`; `ALLOW_REMOTE_DB=1`
  cannot bypass development or test guards.
- `ALLOW_REMOTE_DB=1` remains available only to the separately approved `db:migrate` production
  operation. Running `next dev` directly bypasses the npm predev guard and is not supported.
- Do not pull the current Vercel Development value into `.env.local` until the owner approves the
  Development repoint; it currently points to the production Neon branch.
- Keep `.env.local`, `.env.test.local`, connection strings, and CI secrets out of commits and logs.

## Separate hosted configuration

Vercel Development still needs its own Development-only `DATABASE_URL` and
`NEON_DEV_DATABASE_HOST` update. GitHub CI separately needs `NEON_TEST_DATABASE_URL` and
`NEON_TEST_DATABASE_HOST`. Neither is needed for the local commands above; Preview and Production
must remain unchanged.
