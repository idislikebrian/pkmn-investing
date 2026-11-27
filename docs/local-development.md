# Local development

Local work uses a Docker Postgres 17 database with synthetic data. It never needs a hosted
database or any production credential.

## First run

```bash
npm ci
cp .env.example .env.local      # then set BETTER_AUTH_SECRET to a random value
npm run db:local:up             # Postgres + Neon WebSocket proxy, loopback only
npm run db:local:reset          # schema, migrations and synthetic seed data
npm run dev
```

`db:local:reset` prints the synthetic accounts. Run it again to start over; it drops and
recreates only the two local databases (`pkmn_dev`, `pkmn_test`) and ignores `DATABASE_URL`.

If you change the port the app runs on, set `BETTER_AUTH_URL` to match.

## Checks

| Command | Needs the database |
|---|---|
| `npm test` | no (database tests are skipped) |
| `npm run test:db` | yes, runs every test |
| `npm run typecheck`, `npm run lint`, `npm run build` | no |

## Safeguards

- `npm run dev` and `npm run db:migrate` refuse a database that is not on this machine unless
  `ALLOW_REMOTE_DB=1` is set. Running `next dev` directly skips the check.
- `vercel env pull` writes the **Development** environment, whose `DATABASE_URL` points at the
  production Neon branch. Do not pull into `.env.local`.
- The proxy settings in `src/lib/neon-local.mjs` apply only to loopback connection strings.
