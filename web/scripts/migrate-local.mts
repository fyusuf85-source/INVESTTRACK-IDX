import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getDatabasePool } from "@/lib/db";
import { applyMigrations } from "@/lib/db/migrations";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(webRoot);
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const pool = getDatabasePool();
try {
  await applyMigrations(pool, join(root, "database", "migrations"), (message) => console.log(message));
} finally {
  await pool.end();
}
