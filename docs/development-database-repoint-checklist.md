# Vercel Development database isolation

Status: preparation only. No Vercel environment variable or Neon branch was changed for this release candidate.

The local app now uses a loopback-only Docker Postgres database with synthetic data. `npm run dev` and `npm run db:migrate` refuse hosted databases unless `ALLOW_REMOTE_DB=1` is explicitly set. Do not use that override for routine development. Vercel Development has historically pointed at Neon `main`, which contains production data; treat its current target as unverified until an owner reviews it.

## Owner-approved follow-up

1. Choose or create a dedicated synthetic Neon branch for Development. Confirm it is not a child containing production data and record its parent and reset procedure. Keep Production and Preview untouched.
2. In Vercel Project Settings → Environment Variables, change only the Development `DATABASE_URL` to that branch's connection string. Keep the secret out of local files, commits, screenshots, and logs.
3. Verify the saved value's host/branch in the Vercel UI without copying the credential into a terminal transcript. Redeploy a Development deployment so it receives the new value.
4. Verify the Development deployment can connect and migrate only the synthetic branch; verify Production and Preview settings are unchanged. Record the branch ID, deployment ID, checks, and rollback value in the owner-controlled runbook.
5. If the change fails, restore the prior Development value through the Vercel UI and redeploy. Never use a production URL as the rollback target for local commands.

This follow-up requires separate owner approval because it changes hosted environment configuration and may provision a remote database. Do not run `vercel env pull` into `.env.local`: Development currently may expose the Production database URL. The local database reset command is destructive only to the hard-coded local Docker databases `pkmn_dev` and `pkmn_test`; it ignores `DATABASE_URL`.
