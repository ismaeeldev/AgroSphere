// prisma7.config.ts
//
// Prisma 7 removed `url`/`directUrl` from schema.prisma's datasource block —
// connection strings for the CLI (generate/migrate/db push) now live here.
//
// This file's datasource.url is DIRECT_URL (the unpooled Neon connection), not
// DATABASE_URL (pooled) — Neon's own guidance is that DDL/migration commands
// should bypass the PgBouncer-based pooler, which is tuned for short-lived app
// queries, not schema changes. The RUNTIME app client (lib/prisma.ts) is a
// separate concern and uses the pooled DATABASE_URL via @prisma/adapter-neon.
import "dotenv/config";
import { config as loadDotenv } from "dotenv";
import { defineConfig } from "prisma/config";

// The default `dotenv/config` import above loads .env — this project's real
// credentials live in .env.local (Module 1.2's convention), so load that
// explicitly, overriding anything .env may have set.
loadDotenv({ path: ".env.local", override: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DIRECT_URL,
  },
});
