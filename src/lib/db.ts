import { Pool } from "@neondatabase/serverless";
import { configureNeonForLocal } from "./neon-local.mjs";

// Import `Pool` from here so local development reaches the local database.
configureNeonForLocal(process.env.DATABASE_URL);

export { Pool };
