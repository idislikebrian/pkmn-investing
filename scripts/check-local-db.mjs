// Runs before `npm run dev`. Resolves DATABASE_URL the way Next.js does, then guards it.
import nextEnv from "@next/env";
import { assertSafeDatabase } from "./lib/db-guard.mjs";

nextEnv.loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

try {
  assertSafeDatabase(process.env.DATABASE_URL, {
    action: "npm run dev",
    allowedHost: process.env.NEON_DEV_DATABASE_HOST,
    expectedDatabase: "neondb",
  });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
