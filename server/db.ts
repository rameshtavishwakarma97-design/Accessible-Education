import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import pg from "pg";
import ws from "ws";
import * as schema from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set");
}

const dbUrl = process.env.DATABASE_URL;
const isNeon = dbUrl.includes("neon.tech");
const useNoVerifySsl =
  dbUrl.includes("sslmode=require") ||
  dbUrl.includes("sslmode=no-verify");

let dbInstance: any;

if (isNeon) {
  // Config specific to Neon's WebSocket-based connection
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: dbUrl });
  pool.on("error", (err: Error) => console.error("Neon database pool error:", err.message));
  dbInstance = drizzleNeon(pool, { schema });
  console.log("[DB] Using Neon Serverless driver over WebSockets");
} else {
  // Standard Postgres driver for Fly.io Managed Postgres or local PostgreSQL
  const pool = new pg.Pool({
    connectionString: dbUrl,
    ...(useNoVerifySsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  pool.on("error", (err: Error) => console.error("Standard database pool error:", err.message));
  dbInstance = drizzlePg(pool, { schema });
  console.log("[DB] Using standard Node-Postgres driver");
}

export const db = dbInstance;
