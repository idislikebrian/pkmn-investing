# Local development

Development and tests use separate databases on the approved Neon schema-only development branch:
`neondb` for the app and `neondb_test` for integration tests. The runtime guard pins the exact
Neon endpoint host and database name. Production and Preview endpoints are rejected by default.

## First run

The Neon branch, `neondb_test` database, and Vercel Development variables must be approved and
configured first. Do not create a branch from the production data snapshot. The branch should be
created with Neon’s schema-only option so it contains schema but no table rows.

```bash
npm ci
cp .env.example .env.local
# Set a local BETTER_AUTH_SECRET. For database access, prefer Vercel Development's scoped values:
vercel env run --environment development -- npm run db:setup:dev
vercel env run --environment development -- npm run dev
```

For local database integration tests, save the dedicated `neondb_test` connection string and its
host in ignored `.env.test.local` using `.env.test.example` as a key template, then run:

```bash
npm run db:setup:test
npm run test:db
```

Setup applies only additive `CREATE ... IF NOT EXISTS` schema and migrations. It never drops,
truncates, or resets rows. Synthetic accounts and cards are seeded only when all three app tables
are empty. A partly initialized or non-empty database without the complete synthetic account set
fails closed.

## Checks

| Command | Database behavior |
|---|---|
| `npm test` | Unit tests run; database integration tests skip without `TEST_DATABASE_URL` |
| `npm run db:setup:dev` | Guarded additive setup and synthetic seed on `neondb` |
| `npm run db:setup:test` | Guarded additive setup and synthetic seed on `neondb_test` |
| `npm run test:db` | All tests against the pinned Neon test host and `neondb_test` |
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
