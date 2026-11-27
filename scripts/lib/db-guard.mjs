// Fail closed unless a remote URL matches the approved Neon endpoint and database.

/**
 * @param {string | undefined} connectionString
 * @param {{ action: string, urlLabel?: string, allowedHost?: string, expectedDatabase?: string, env?: Record<string, string | undefined> }} options
 */
export function assertSafeDatabase(connectionString, { action, urlLabel = "DATABASE_URL", allowedHost, expectedDatabase, env = process.env }) {
  if (!connectionString) {
    throw new Error(`${urlLabel} is not set, so "${action}" cannot run. See docs/local-development.md.`);
  }

  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`Refusing to run "${action}" because ${urlLabel} is invalid.`);
  }
  const host = url.hostname.toLowerCase();
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (url.searchParams.has("host") || url.searchParams.has("hostaddr")) {
    throw new Error(`Refusing to run "${action}" because ${urlLabel} overrides its host.`);
  }

  if (allowedHost && host === allowedHost.toLowerCase() && (!expectedDatabase || database === expectedDatabase)) return;
  // Production migrations remain an explicit, narrow escape hatch. It never permits dev or tests.
  if (action === "db:migrate" && env.ALLOW_REMOTE_DB === "1") return;

  // Only the hostname is printed; the connection string holds credentials.
  throw new Error(
    `Refusing to run "${action}" against the remote database host "${host}".\n` +
      `Expected the approved Neon host${allowedHost ? ` "${allowedHost}"` : ""}` +
      `${expectedDatabase ? ` and database "${expectedDatabase}"` : ""}.\n` +
      "ALLOW_REMOTE_DB=1 is accepted only by the separately approved db:migrate command.",
  );
}
