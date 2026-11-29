# Neon Development database isolation

Status: schema-only `pkmn-dev` and `neondb_test` were created under owner approval. As of the
2026-11-29 release check, Vercel Development still has only its existing hidden `DATABASE_URL`
Secret and GitHub Actions has no repository secrets or variables; both hosted configurations remain
pending.

## Read-only audit

Neon project `pkmn-investing` (`square-leaf-11266363`, Launch, PostgreSQL 17, `aws-us-east-1`)
had four branches before this approved change; it now has five:

| Branch | ID | Parent / source | State | Data footprint | Suitability |
|---|---|---|---|---:|---|
| `main` | `br-wild-sunset-bb8gck3h` | Root, parent data | Ready, primary/default, unprotected | 31.67 MB | Production; never use for dev/test |
| `pkmn-preview` | `br-old-star-bb2o0rfs` | `main`, parent data at 2026-11-13T21:05:56Z | Ready, unprotected | 31.38 MB | Keep for Preview as intended; not empty and not dev/test |
| `pkmn-better-auth-it` | `br-cold-morning-bbagojq9` | `main`, parent data at 2026-11-13T21:05:56Z | Ready, unprotected | 31.74 MB | Not empty; do not use for integration tests without an approved reset |
| `pre-cob812-prod` | `br-withered-voice-bb29ju1c` | `main`, parent data | Ready, unprotected | 31.38 MB | Restore point; do not use |
| `pkmn-dev` | `br-little-poetry-bbp8rgek` | `main`, schema only (`parent-schema`) | Ready, unprotected | No table rows copied | Isolated Development/test target |

All branches have a `neondb` database. Neon metadata reports `init_source: parent-data` for the
two candidate branches; the repo's planning record identifies `main` as containing production
data. Neither candidate is safe as an empty dev/test database. The new `pkmn-dev` branch reports
`init_source: parent-schema`; its database rows have not yet been checked over SQL.
Vercel CLI confirms project `pkmn-investing` (`prj_QWA6ZsWugJpG8mxcO3GlCygcWZ8z`, team `works`):
`DATABASE_URL` is a hidden Secret in Development and Preview; Production also has its own hidden
`DATABASE_URL`. Secret values were not read. The planning record says Development points at `main`;
that mapping was not independently verified because the value is secret.

## Created isolated target

One **schema-only** child branch named `pkmn-dev` was created from `main` after owner approval.
Neon confirms `init_source: parent-schema`; table rows were not copied. It has one fixed 0.25-CU
read-write endpoint and a 300-second idle suspend interval (the plan rejected 60 seconds as too
short). The Launch plan includes 10 branches; this is the fifth. Compute is usage billed while
active, with no plan upgrade.

Branch creation command used (emits no connection credentials):

```bash
neon branches create \
  --project-id square-leaf-11266363 \
  --name pkmn-dev \
  --parent main \
  --schema-only \
  --cu 0.25 \
  --suspend-timeout 300 \
  --no-secrets \
  --output json
```

The inherited schema-only `neondb` object and the initially created empty test database were
removed only from `pkmn-dev`. They were recreated empty with owner `pkmn_dev_app`, a role created
on this branch: `neondb` (database ID `1895480`) and `neondb_test` (database ID `1895474`). This
gives local setup and tests database-owner permissions without using the inherited `neondb_owner`
credential. Local ignored env files use only `pkmn_dev_app`.

```bash
neon databases create \
  --project-id square-leaf-11266363 \
  --branch pkmn-dev \
  --name neondb_test \
  --owner-name pkmn_dev_app \
  --output json
```

Apply the repository baseline schema and migrations, then seed only the synthetic fixtures. The
setup script refuses a non-empty database that lacks the complete synthetic account set; it never
drops or truncates rows.

## Exact configuration changes after branch creation

The non-secret hostname of the new branch's pooled endpoint is
`ep-solitary-glitter-bbq1p6o8-pooler.c-15.us-east-1.aws.neon.tech`. Keep connection strings secret;
do not paste them into this document or shell history.

| System | Exact change | Scope |
|---|---|---|
| Vercel project `pkmn-investing` | Update existing Secret `DATABASE_URL` to the new branch's pooled connection string for database `neondb` | **Development only** |
| Vercel project `pkmn-investing` | Add Config `NEON_DEV_DATABASE_HOST=ep-solitary-glitter-bbq1p6o8-pooler.c-15.us-east-1.aws.neon.tech` | **Development only** |
| GitHub repository `idislikebrian/pkmn-investing` | Add Secret `NEON_TEST_DATABASE_URL` for the same branch's pooled connection string to database `neondb_test` | Database CI only |
| GitHub repository `idislikebrian/pkmn-investing` | Add repository variable `NEON_TEST_DATABASE_HOST=ep-solitary-glitter-bbq1p6o8-pooler.c-15.us-east-1.aws.neon.tech` | Database CI only |
| Local ignored `.env.test.local` | Set `TEST_DATABASE_URL` to `neondb_test` and `NEON_TEST_DATABASE_HOST=ep-solitary-glitter-bbq1p6o8-pooler.c-15.us-east-1.aws.neon.tech` | Local test only |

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

Owner approval for the schema-only branch and its compute usage was granted. The Development-only
Vercel Secret/Config edits are authorized but pending Vercel team access; GitHub CI Secret/variable
configuration remains pending. No Production or Preview configuration or deployment was changed.

The guarded `npm run db:setup:dev` attempt in the agent sandbox still fails because it cannot resolve
the Neon endpoint; it fails closed before changing data. The owner-reported three MacBook EXP runs
passed 26/26 each against synthetic `pkmn-dev/neondb` data, and the latest screenshots were captured
and reviewed on 2026-11-29. This does not verify the separate `neondb_test` integration suite.

GitHub Actions metadata contains no repository secrets or variables. Its database job therefore
still needs `NEON_TEST_DATABASE_URL` and `NEON_TEST_DATABASE_HOST`. Vercel Development lists only
`DATABASE_URL` as a hidden Secret; `NEON_DEV_DATABASE_HOST` is absent. The Secret value was not
read, so its current database target remains unverified. No Production or Preview setting was read
or changed.

The original hydration report is retained as unreproduced. Three subsequent MacBook runs passed the
Unknown-grading hydration regression and browser console checks. The harness now saves full console
diagnostics if the issue recurs; this is not represented as a confirmed root-cause fix.

The inherited credential concern is tracked separately as [COB-850](https://linear.app/cobaltcobalt/issue/COB-850/security-rotate-inherited-neon-owner-credential-exposed-during-pkmn-dev-setup). No credential rotation or Production change was made.
