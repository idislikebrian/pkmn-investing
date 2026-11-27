import { neonConfig } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";
import { assertSafeDatabase } from "../../scripts/lib/db-guard.mjs";
import { configureNeonForLocal, isLoopbackDatabaseUrl } from "./neon-local.mjs";

const REMOTE = "postgres://owner:s3cret@ep-example-pooler.us-east-1.aws.neon.tech/neondb";
const LOCAL = "postgres://pkmn_dev:pkmn_dev@localhost:55432/pkmn_dev";

describe("local database detection", () => {
  it("accepts only loopback hosts", () => {
    expect(isLoopbackDatabaseUrl(LOCAL)).toBe(true);
    expect(isLoopbackDatabaseUrl("postgresql://u:p@127.0.0.1/db")).toBe(true);
    for (const url of [REMOTE, "postgres://u:p@localhost.example.com/db", "postgres://localhost@db.example.com/db", "not a url", "", undefined]) {
      expect(isLoopbackDatabaseUrl(url)).toBe(false);
    }
  });

  it("rejects a loopback URL whose host is overridden by a query parameter", () => {
    expect(isLoopbackDatabaseUrl(`${LOCAL}?host=db.example.com`)).toBe(false);
    expect(isLoopbackDatabaseUrl(`${LOCAL}?hostaddr=10.0.0.1`)).toBe(false);
  });

  // The setup file may configure the shared driver for TEST_DATABASE_URL, so compare, don't assume defaults.
  it("leaves the driver untouched for a hosted database", () => {
    const before = [neonConfig.wsProxy, neonConfig.useSecureWebSocket, neonConfig.pipelineConnect];
    expect(configureNeonForLocal(REMOTE)).toBe(false);
    expect([neonConfig.wsProxy, neonConfig.useSecureWebSocket, neonConfig.pipelineConnect]).toEqual(before);
  });
});

describe("development database guard", () => {
  it("allows the local database", () => {
    expect(() => assertSafeDatabase(LOCAL, { action: "test", env: {} })).not.toThrow();
  });

  it("refuses a hosted database without printing credentials", () => {
    let message = "";
    try {
      assertSafeDatabase(REMOTE, { action: "db:migrate", env: {} });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("ep-example-pooler.us-east-1.aws.neon.tech");
    expect(message).not.toContain("s3cret");
    expect(message).not.toContain("owner:");
  });

  it("requires an explicit flag for a hosted database, and a URL in every case", () => {
    expect(() => assertSafeDatabase(REMOTE, { action: "x", env: { ALLOW_REMOTE_DB: "1" } })).not.toThrow();
    expect(() => assertSafeDatabase(REMOTE, { action: "x", env: { ALLOW_REMOTE_DB: "true" } })).toThrow();
    expect(() => assertSafeDatabase(undefined, { action: "x", env: { ALLOW_REMOTE_DB: "1" } })).toThrow(/not set/);
  });
});
