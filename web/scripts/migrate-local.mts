import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const root = dirname(webRoot);
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) { const match = line.match(/^([A-Z0-9_]+)=(.*)$/); if (match && !process.env[match[1]]) process.env[match[1]] = match[2]; }
const pool = getDatabasePool();
try {
  const versions = ["0006_rights_basis", "0007_investment_workflows", "0008_transfer_and_corporate_ledger"];
  for (const version of versions) {
    const [[status]] = await pool.execute<Array<RowDataPacket & { count: number }>>("SELECT COUNT(*) AS count FROM schema_migrations WHERE version=?", [version]);
    if (Number(status.count) > 0) { console.log(version + " already applied"); continue; }
    const sql = (await readFile(join(root, "database", "migrations", version + ".sql"), "utf8")).replace(/^\s*--.*$/gm, "");
    for (const statement of sql.split(";").map((part) => part.trim()).filter(Boolean)) await pool.query(statement);
    await pool.execute("INSERT INTO schema_migrations (version) VALUES (?)", [version]);
    console.log(version + " applied");
  }
} finally { await pool.end(); }
