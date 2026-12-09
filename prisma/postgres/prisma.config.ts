// Prisma config for the Postgres copy of the schema. Use with --config, e.g.
//   npx prisma migrate deploy --config prisma/postgres/prisma.config.ts
// The SQLite project config stays in prisma.config.ts. See docs/deploy.md.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "schema.prisma",
  migrations: {
    path: "migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
