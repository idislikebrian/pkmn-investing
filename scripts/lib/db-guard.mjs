// Stops development commands from silently acting on a hosted (possibly production) database.
import { isLoopbackDatabaseUrl } from "../../src/lib/neon-local.mjs";

/**
 * @param {string | undefined} connectionString
 * @param {{ action: string, env?: Record<string, string | undefined> }} options
 */
export function assertSafeDatabase(connectionString, { action, env = process.env }) {
  if (!connectionString) {
    throw new Error(`DATABASE_URL is not set, so "${action}" cannot run. See docs/local-development.md.`);
  }
  if (isLoopbackDatabaseUrl(connectionString)) return;
  if (env.ALLOW_REMOTE_DB === "1") return;

  let host = "unparseable";
  try {
    host = new URL(connectionString).hostname;
  } catch {}
  // Only the hostname is printed; the connection string holds credentials.
  throw new Error(
    `Refusing to run "${action}" against the remote database host "${host}".\n` +
      "Local work uses the Docker database (docs/local-development.md).\n" +
      "Set ALLOW_REMOTE_DB=1 only for an approved operation against a hosted database.",
  );
}
