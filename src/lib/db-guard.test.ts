import { describe, expect, it } from "vitest";
import { assertSafeDatabase } from "../../scripts/lib/db-guard.mjs";

const DEV_HOST = "ep-pkmn-dev-pooler.us-east-1.aws.neon.tech";
const DEV = `postgres://role:secret@${DEV_HOST}/neondb?sslmode=require`;
const TEST = `postgres://role:secret@${DEV_HOST}/neondb_test?sslmode=require`;
const PROD = "postgres://owner:s3cret@ep-production-pooler.us-east-1.aws.neon.tech/neondb";

describe("Neon branch database guard", () => {
  it("accepts only the pinned development host and expected database", () => {
    expect(() => assertSafeDatabase(DEV, {
      action: "npm run dev", allowedHost: DEV_HOST, expectedDatabase: "neondb", env: {},
    })).not.toThrow();
    expect(() => assertSafeDatabase(TEST, {
      action: "test:db", allowedHost: DEV_HOST, expectedDatabase: "neondb_test", env: {},
    })).not.toThrow();
  });

  it("rejects Production, a different database, localhost, and host overrides", () => {
    for (const [url, action, allowedHost, expectedDatabase] of [
      [PROD, "npm run dev", DEV_HOST, "neondb"],
      [DEV, "npm run dev", DEV_HOST, "neondb_test"],
      ["postgres://user:pass@localhost/neondb", "npm run dev", DEV_HOST, "neondb"],
      [`${DEV}&host=ep-production-pooler.us-east-1.aws.neon.tech`, "npm run dev", DEV_HOST, "neondb"],
      [`${DEV}&hostaddr=10.0.0.1`, "npm run dev", DEV_HOST, "neondb"],
    ] as const) {
      expect(() => assertSafeDatabase(url, { action, allowedHost, expectedDatabase, env: {} })).toThrow();
    }
  });

  it("does not let the production migration override unlock dev or test commands", () => {
    expect(() => assertSafeDatabase(PROD, {
      action: "npm run dev", allowedHost: DEV_HOST, expectedDatabase: "neondb", env: { ALLOW_REMOTE_DB: "1" },
    })).toThrow();
    expect(() => assertSafeDatabase(PROD, {
      action: "test:db", allowedHost: DEV_HOST, expectedDatabase: "neondb_test", env: { ALLOW_REMOTE_DB: "1" },
    })).toThrow();
    expect(() => assertSafeDatabase(PROD, { action: "db:migrate", env: { ALLOW_REMOTE_DB: "1" } })).not.toThrow();
  });

  it("requires a URL and never includes credentials in errors", () => {
    expect(() => assertSafeDatabase(undefined, { action: "test:db", env: {} })).toThrow(/DATABASE_URL is not set/);
    let message = "";
    try {
      assertSafeDatabase(PROD, { action: "npm run dev", allowedHost: DEV_HOST, expectedDatabase: "neondb", env: {} });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("ep-production-pooler.us-east-1.aws.neon.tech");
    expect(message).not.toContain("s3cret");
    expect(message).not.toContain("owner:");
  });
});
