import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Pool, RowDataPacket } from "mysql2/promise";

export type MigrationResult = {
  applied: string[];
  skipped: string[];
};

/**
 * Applies every `*.sql` migration in `migrationsDir` exactly once.
 *
 * The project intentionally keeps migrations statement-per-statement instead of
 * relying on the mysql CLI, so the same runner works in scripts, tests, and CI.
 */
export async function applyMigrations(
  pool: Pool,
  migrationsDir: string,
  onProgress?: (message: string) => void,
): Promise<MigrationResult> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version VARCHAR(64) NOT NULL,
       applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
       PRIMARY KEY (version)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  );

  const versions = (await readdir(migrationsDir))
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => file.slice(0, -".sql".length));

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const version of versions) {
    const [[status]] = await pool.execute<Array<RowDataPacket & { count: number }>>(
      "SELECT COUNT(*) AS count FROM schema_migrations WHERE version=?",
      [version],
    );
    if (Number(status.count) > 0) {
      skipped.push(version);
      onProgress?.(`${version} already applied`);
      continue;
    }

    const sql = (await readFile(join(migrationsDir, `${version}.sql`), "utf8")).replace(/^\s*--.*$/gm, "");
    const statements = sql.split(";").map((part) => part.trim()).filter(Boolean);
    try {
      for (const statement of statements) await pool.query(statement);
      await pool.execute("INSERT INTO schema_migrations (version) VALUES (?)", [version]);
    } catch (error) {
      throw new Error(
        `Migrasi ${version} gagal: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    applied.push(version);
    onProgress?.(`${version} applied`);
  }

  return { applied, skipped };
}
