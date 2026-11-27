// Database tests run only when TEST_DATABASE_URL is set. A local one goes through the proxy.
if (process.env.TEST_DATABASE_URL) {
  const { configureNeonForLocal } = await import("./src/lib/neon-local.mjs");
  configureNeonForLocal(process.env.TEST_DATABASE_URL);
}

export {};
