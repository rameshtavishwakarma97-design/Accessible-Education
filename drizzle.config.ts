import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

const dbUrl = process.env.DATABASE_URL;
const useNoVerifySsl =
  dbUrl.includes("sslmode=require") ||
  dbUrl.includes("sslmode=no-verify");

export default defineConfig({
  out: "./migrations",
  schema: "./shared/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: dbUrl,
    ...(useNoVerifySsl ? { ssl: { rejectUnauthorized: false } } : {}),
  },
});
