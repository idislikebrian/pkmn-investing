# Neon Development database isolation

Status: exact proposal prepared; no Neon or Vercel settings have been changed.

## Read-only audit

Neon project `pkmn-investing` (`square-leaf-11266363`, Launch, PostgreSQL 17, `aws-us-east-1`)
currently has four branches:

| Branch | ID | Parent / source | State | Data footprint | Suitability |
|---|---|---|---|---:|---|
| `main` | `br-wild-sunset-bb8gck3h` | Root, parent data | Ready, primary/default, unprotected | 31.67 MB | Production; never use for dev/test |
| `pkmn-preview` | `br-old-star-bb2o0rfs` | `main`, parent data at 2026-11-13T21:05:56Z | Ready, unprotected | 31.38 MB | Keep for Preview as intended; not empty and not dev/test |
| `pkmn-better-auth-it` | `br-cold-morning-bbagojq9` | `main`, parent data at 2026-11-13T21:05:56Z | Ready, unprotected | 31.74 MB | Not empty; do not use for integration tests without an approved reset |
| `pre-cob812-prod` | `br-withered-voice-bb29ju1c` | `main`, parent data | Ready, unprotected | 31.38 MB | Restore point; do not use |

All branches have a `neondb` database. Neon metadata reports `init_source: parent-data` for the
two candidate branches; the repo's planning record identifies `main` as containing production
data. Neither candidate is safe as an empty dev/test database. I did not query table contents.
Vercel CLI confirms project `pkmn-investing` (`prj_QWA6ZsWugJpG8mxcO3GlCygcWZ8z`, team `works`):
`DATABASE_URL` is a hidden Secret in Development and Preview; Production also has its own hidden
`DATABASE_URL`. Secret values were not read. The planning record says Development points at `main`;
that mapping was not independently verified because the value is secret.

## Proposed isolated target

Create one **schema-only** child branch named `pkmn-dev` from `main`. Neon CLI supports schema-only
branches, which retain schema without table rows. The branch currently does not exist. Its creation
requires one read-write compute; the proposal caps it at 0.25 CU and 60-second idle suspension.
The project currently has four branches, so this would be its fifth. No branch is created until
the owner approves this usage and target.

Proposed command, which emits no connection credentials:

```bash
neon branches create \
  --project-id square-leaf-11266363 \
  --name pkmn-dev \
  --parent main \
  --schema-only \
  --cu 0.25 \
  --suspend-timeout 60 \
  --no-secrets \
  --output json
```

Use its existing `neondb` database for Development. Create a separate `neondb_test` database on
that branch for database tests:

```bash
neon databases create \
  --project-id square-leaf-11266363 \
  --branch pkmn-dev \
  --name neondb_test \
  --owner-name neondb_owner \
  --output json
```

Apply the repository baseline schema and migrations, then seed only the synthetic fixtures. The
setup script refuses a non-empty database that lacks the complete synthetic account set; it never
drops or truncates rows.

## Exact configuration changes after branch creation

Let `<PKMN_DEV_HOST>` be the non-secret hostname of the new branch's pooled endpoint. Keep the
connection strings secret; do not paste them into this document or shell history.

| System | Exact change | Scope |
|---|---|---|
| Vercel project `pkmn-investing` | Update existing Secret `DATABASE_URL` to the new branch's pooled connection string for database `neondb` | **Development only** |
| Vercel project `pkmn-investing` | Add Config `NEON_DEV_DATABASE_HOST=<PKMN_DEV_HOST>` | **Development only** |
| GitHub repository `idislikebrian/pkmn-investing` | Add Secret `NEON_TEST_DATABASE_URL` for the same branch's pooled connection string to database `neondb_test` | Database CI only |
| GitHub repository `idislikebrian/pkmn-investing` | Add repository variable `NEON_TEST_DATABASE_HOST=<PKMN_DEV_HOST>` | Database CI only |
| Local ignored `.env.test.local` | Set `TEST_DATABASE_URL` to `neondb_test` and `NEON_TEST_DATABASE_HOST=<PKMN_DEV_HOST>` | Local test only |

Keep Vercel Preview and Production values unchanged. Keep `pkmn-preview` in its Preview role.
Do not set `ALLOW_REMOTE_DB` in Development, Preview, CI, or local test environments. The guard
accepts Development only on the approved host and `neondb`, and tests only on that host and
`neondb_test`. The migration override remains limited to the explicitly invoked `db:migrate`
command.

## Existing test branch retirement

After `pkmn-dev` setup and integration tests pass, `pkmn-better-auth-it` may be retired if no other
workflow depends on it. It is not deleted or altered by this proposal. Confirm branch consumers,
retention needs, and the owner-approved delete window before removing it.

## Approval boundary

Approval is needed for the schema-only branch and its short-lived compute usage, and for the
Development-only Vercel Secret/Config edits plus GitHub CI Secret/variable. No Production or
Preview configuration, data, or deployment is part of these changes. After approval, record the
branch ID and `<PKMN_DEV_HOST>` in the release record before setting the values.
