// Points the Neon serverless driver at the local WebSocket proxy (docker-compose.yml).
// It acts ONLY when the connection string targets this machine, so it is inert for every
// hosted database. Plain JavaScript so the app, tests and Node scripts can all share it.
import { neonConfig } from "@neondatabase/serverless";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** @param {string | undefined | null} connectionString */
export function isLoopbackDatabaseUrl(connectionString) {
  if (!connectionString) return false;
  try {
    const url = new URL(connectionString);
    // `?host=` would override the hostname in the connection string, so it never counts as local.
    if (url.searchParams.has("host") || url.searchParams.has("hostaddr")) return false;
    return LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * @param {string | undefined | null} connectionString
 * @returns {boolean} true when the local proxy settings were applied
 */
export function configureNeonForLocal(connectionString) {
  if (!isLoopbackDatabaseUrl(connectionString)) return false;
  neonConfig.wsProxy = () => "127.0.0.1:55433/v1?address=postgres:5432";
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineTLS = false;
  neonConfig.pipelineConnect = false;
  return true;
}
