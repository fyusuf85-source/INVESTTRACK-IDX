import { readFile, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(webRoot);
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) { const match = line.match(/^([A-Z0-9_]+)=(.*)$/); if (match && !process.env[match[1]]) process.env[match[1]] = match[2]; }
const pool = getDatabasePool();
try {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version VARCHAR(64) NOT NULL,
       applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
       PRIMARY KEY (version)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  );

  const versions = (await readdir(join(root, "database", "migrations")))
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => file.slice(0, -".sql".length));

  for (const version of versions) {
    const [[status]] = await pool.execute<Array<RowDataPacket & { count: number }>>("SELECT COUNT(*) AS count FROM schema_migrations WHERE version=?", [version]);
    if (Number(status.count) > 0) { console.log(version + " already applied"); continue; }
    const sql = (await readFile(join(root, "database", "migrations", version + ".sql"), "utf8")).replace(/^\s*--.*$/gm, "");
    for (const statement of sql.split(";").map((part) => part.trim()).filter(Boolean)) await pool.query(statement);
    await pool.execute("INSERT INTO schema_migrations (version) VALUES (?)", [version]);
    console.log(version + " applied");
  }
} finally { await pool.end(); }
